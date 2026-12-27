// Prueba de interfaz de las dos campanas de notas (lo leído, por cuenta).
//
//   pnpm build && NAVEGADOR=/ruta/al/binario node scripts/verificar-campanas-ui.mjs
//
// (En local; en el servidor no se compila a mano, ver DEPLOY.md.)
//
// Levanta SU PROPIO servidor en 127.0.0.1 con datos mock, base temporal nueva,
// login activo y un secreto inventado, y entra por la pantalla del PIN. No toca
// ninguna otra instancia ni admite otra dirección. Necesita un build hecho y un
// navegador Chromium. Al acabar para lo que abrió y deja informe.json y capturas
// en la carpeta temporal que imprime.
//
// Cada «equipo» es un navegador aparte, con su perfil, y no se interceptan
// peticiones. Helium 0.23 no sirve: deja peticiones sin respuesta al azar, con
// intercepción y sin ella (27/12/2026). Vale el Chromium de Playwright («Google
// Chrome for Testing» o chrome-headless-shell). Antes de nada se sondea el
// navegador, para no confundir un atasco suyo con un fallo de la campana. Lo que depende de un paso fallido sale como OMITIDO,
// no como fallo, y cada fallo guarda qué peticiones seguían sin respuesta y
// cuánto tarda el servidor preguntado por fuera del navegador.
//
// Sale con 0 solo si todo pasa; 1 si algo falla u omite; 2 si no puede empezar.
//
//   NAVEGADOR=…                  si no encuentra uno instalado
//   PUERTO=5199                  el del servidor de prueba
//   VISIBLE=1                    para verlo trabajar
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUERTO = Number(process.env.PUERTO ?? 5199);
const BASE = `http://127.0.0.1:${PUERTO}`;
const DIST = process.env.NEXT_DIST_DIR ?? ".next";
const PIN = "4826"; // ficticio: la base nace vacía y se borra al acabar
const RUTA = "/api/notas-recientes";
const CORTE = "prueba-corte-de-red";
const NAVEGADOR =
  process.env.NAVEGADOR ??
  ["Google Chrome", "Chromium", "Brave Browser", "Microsoft Edge"]
    .map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`)
    .find((p) => existsSync(p));

const parar = (motivo) => { console.error(`No se puede probar: ${motivo}`); process.exit(2); };
// Next cargaría estos ficheros por su cuenta, y pueden llevar datos de empresa.
for (const f of [".env", ".env.local", ".env.production", ".env.production.local"])
  if (existsSync(path.join(RAIZ, f))) parar(`hay un ${f} en el repositorio y esta prueba va sin él.`);
if (!existsSync(path.join(RAIZ, DIST, "BUILD_ID"))) parar(`falta el build en ${DIST} (NEXT_DIST_DIR).`);
const construido = statSync(path.join(RAIZ, DIST, "BUILD_ID")).mtimeMs;
const posterior = readdirSync(path.join(RAIZ, "src"), { recursive: true, withFileTypes: true }).find(
  (f) => f.isFile() && !f.parentPath.includes("__tests__") && statSync(path.join(f.parentPath, f.name)).mtimeMs > construido,
);
if (posterior) parar(`el build es anterior a ${path.join(posterior.parentPath, posterior.name)}: hay que repetirlo.`);
if (!NAVEGADOR) parar("no encuentro un navegador Chromium; indícalo con NAVEGADOR=…");
await new Promise((ok) => {
  const s = createServer();
  s.once("error", (e) => parar(`el puerto ${PUERTO} no se puede abrir (${e.code}).`));
  s.listen(PUERTO, "127.0.0.1", () => s.close(ok));
});

const dir = mkdtempSync(path.join(tmpdir(), "coordina-campanas-"));
const datos = path.join(dir, "datos");
mkdirSync(datos);
const registro = openSync(path.join(dir, "servidor.log"), "w");
const servidor = spawn(
  process.execPath,
  [path.join(RAIZ, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(PUERTO)],
  {
    cwd: RAIZ,
    stdio: ["ignore", registro, registro],
    // Entorno desde cero, sin heredar el de la terminal.
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR,
      NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", NEXT_DIST_DIR: DIST,
      DATASOURCE: "mock", FICHAJE_OLANET: "sombra", COORDINA_LOGIN: "activo",
      COORDINA_SESION_SECRET: randomBytes(32).toString("hex"),
      COORDINA_DB_PATH: path.join(datos, "prueba.db"),
    },
  },
);

const resultados = [];
/** Los navegadores abiertos: { nombre, navegador, p }. */
const abiertos = [];

/** Qué pasaba en cada equipo y en el servidor en el momento del fallo. */
async function diagnostico() {
  const t = Date.now();
  const servidorMs = await fetch(`${BASE}/api/personas`, { signal: AbortSignal.timeout(5000) })
    .then((r) => `${r.status} en ${Date.now() - t} ms`, (e) => `no contesta: ${e.message}`);
  return {
    servidor: servidorMs,
    equipos: abiertos.map(({ nombre, p }) => ({
      nombre, url: p.url(), errores: p.errores.slice(-5),
      sinRespuesta: [...p.enVuelo].map(([r, desde]) => `${r.method()} ${r.url().replace(BASE, "")} (${Date.now() - desde} ms)`),
    })),
  };
}
/** Un paso. `necesita`: los que tienen que haber ido bien para que este diga
 *  algo; si no, se omite en vez de contar como otro fallo. */
async function paso(id, nombre, necesita, f) {
  const causa = necesita.find((n) => resultados.find((r) => r.id === n)?.estado !== "ok");
  if (causa) {
    resultados.push({ id, nombre, estado: "omitido", causa });
    console.log(`– ${nombre} (omitido: depende de «${causa}»)`);
    return;
  }
  const t = Date.now();
  try {
    const detalle = await f();
    resultados.push({ id, nombre, estado: "ok", ms: Date.now() - t, ...(detalle ? { detalle } : {}) });
    console.log(`✓ ${nombre}${detalle ? ` — ${detalle}` : ""}`);
  } catch (e) {
    const evidencia = await diagnostico();
    resultados.push({ id, nombre, estado: "fallo", ms: Date.now() - t, error: e.message, evidencia });
    console.log(`✗ ${nombre}\n    ${e.message}\n    ${JSON.stringify(evidencia)}`);
    for (const a of abiertos) await a.p.screenshot({ path: path.join(dir, `fallo-${id}-${a.nombre}.png`) }).catch(() => {});
  }
}
const comprobar = (cond, mensaje) => { if (!cond) throw new Error(mensaje); };
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function hasta(f, mensaje, ms = 10_000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await f()) return;
    await espera(150);
  }
  throw new Error(mensaje);
}

// ── Pantalla ─────────────────────────────────────────────────────────────────

/** Pulsa el botón cuyo texto contiene (o es) `texto`, con un clic de verdad. */
async function pulsar(p, texto, { exacto = false, dentro = "body" } = {}) {
  await p.bringToFront();
  const h = await p.waitForFunction(
    (t, ex, d) => [...document.querySelectorAll(`${d} button`)].find((b) => {
      const s = b.textContent.trim();
      return b.checkVisibility() && !b.disabled && (ex ? s === t : s.includes(t));
    }),
    { timeout: 10_000, polling: 150 }, texto, exacto, dentro,
  );
  await h.asElement().click();
}
const teclear = async (p, pin) => { for (const d of pin) await pulsar(p, d, { exacto: true }); };

/** Un «equipo»: un navegador aparte, con su perfil vacío. */
async function equipo(nombre, previo = {}) {
  const navegador = await puppeteer.launch({
    executablePath: NAVEGADOR,
    // chrome-headless-shell es un binario aparte y solo entiende su modo.
    headless: /headless[-_]shell/.test(path.basename(NAVEGADOR)) ? "shell" : !process.env.VISIBLE,
    userDataDir: path.join(datos, `perfil-${nombre}`),
    args: ["--no-first-run", "--no-default-browser-check"],
  });
  const p = (await navegador.pages())[0] ?? (await navegador.newPage());
  Object.assign(p, { sesiones: [], guardados: 0, errores: [], enVuelo: new Map() });
  abiertos.push({ nombre, navegador, p });
  p.on("request", (r) => p.enVuelo.set(r, Date.now()));
  p.on("requestfinished", (r) => p.enVuelo.delete(r));
  p.on("requestfailed", (r) => {
    p.enVuelo.delete(r);
    p.errores.push(`${r.method()} ${r.url().replace(BASE, "")}: ${r.failure()?.errorText}`);
  });
  p.on("pageerror", (e) => p.errores.push(String(e?.message ?? e)));
  p.on("response", (r) => {
    if (r.request().method() !== "POST") return;
    const ruta = new URL(r.url()).pathname;
    if (ruta === "/api/sesion") p.sesiones.push(r.status());
    if (ruta === RUTA && r.ok()) p.guardados++;
  });
  await p.setViewport({ width: 1440, height: 900 });
  // El corte de red se finge en la página: solo falla el envío de lo leído, y
  // solo mientras esté puesta la marca. Todo lo demás es la app tal cual.
  await p.evaluateOnNewDocument((ruta, marca) => {
    const real = window.fetch;
    window.fetch = (url, init) =>
      init?.method === "POST" && String(url) === ruta && localStorage.getItem(marca)
        ? Promise.reject(new TypeError("corte de red de la prueba"))
        : real(url, init);
  }, RUTA, CORTE);
  await p.goto(`${BASE}/entrar`, { waitUntil: "domcontentloaded" });
  await p.evaluate((o) => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, JSON.stringify(v)); }, previo);
  return p;
}
const cortar = (p, si) =>
  p.evaluate((k, v) => (v ? localStorage.setItem(k, "1") : localStorage.removeItem(k)), CORTE, si);
async function cerrar(nombre) {
  const i = abiertos.findIndex((a) => a.nombre === nombre);
  if (i >= 0) await abiertos.splice(i, 1)[0].navegador.close().catch(() => {});
}
const CAMPANA = 'button[aria-label^="Notificaciones"]';
async function entrar(p, nombre, { alta = false } = {}) {
  await pulsar(p, nombre);
  await teclear(p, PIN);
  if (alta) {
    await p.waitForFunction(() => document.body.textContent.includes("Repítelo para confirmar"), { timeout: 5000, polling: 150 });
    await espera(500);
    comprobar(p.sesiones.length === 0, "los cuatro primeros números ya enviaron una petición");
    await teclear(p, PIN);
    await pulsar(p, "Sí, soy yo", { exacto: true });
  }
  await p.waitForSelector(CAMPANA, { visible: true, timeout: 20_000 });
  comprobar(p.sesiones.length === 1 && p.sesiones[0] === 200, `respuestas de sesión: ${p.sesiones}`);
}
/** Los avisos que se ven con la campana abierta. */
async function avisos(p) {
  await p.bringToFront();
  const abierta = await p.$eval(CAMPANA, (b) => document.getElementById(b.getAttribute("popovertarget")).matches(":popover-open"));
  if (!abierta) await p.click(CAMPANA);
  return p.$eval(CAMPANA, (b) => {
    const panel = document.getElementById(b.getAttribute("popovertarget"));
    return [...panel.querySelectorAll("li")].map((li) => li.textContent.trim());
  });
}
async function esperar(p, texto, sale, ms) {
  const esta = async () => (await avisos(p)).some((a) => a.includes(texto));
  await hasta(async () => (await esta()) === sale, `«${texto}» ${sale ? "no sale" : "sigue saliendo"} en la campana`, ms);
  if (sale) return;
  // Que falte puede ser que aún no haya cargado: se mira otra vez.
  await espera(1200);
  comprobar(!(await esta()), `«${texto}» ha vuelto a la campana`);
}
/** Vuelve a cargar y espera a que la campana tenga respuesta del servidor. */
async function recargar(p) {
  const llega = p.waitForResponse((r) => r.request().method() === "GET" && new URL(r.url()).pathname === RUTA, { timeout: 20_000 });
  await p.goto(BASE, { waitUntil: "domcontentloaded" });
  await llega;
  await p.waitForSelector(CAMPANA, { visible: true });
  await espera(700); // React pinta y, si toca, sube lo heredado
}
async function leer(p, texto, { sinRed = false } = {}) {
  const antes = p.guardados;
  await avisos(p);
  await pulsar(p, texto, { dentro: "[popover]" });
  if (!sinRed) await hasta(() => p.guardados > antes, "abrir el aviso no lo guardó en la cuenta");
  else await espera(500);
}

// ── Notas de prueba, escritas por un compañero a través de la API ────────────

let galleta;
async function api(metodo, ruta, cuerpo) {
  const r = await fetch(BASE + ruta, {
    method: metodo,
    headers: { "Content-Type": "application/json", ...(galleta ? { cookie: galleta } : {}) },
    body: JSON.stringify(cuerpo),
  });
  if (!r.ok) throw new Error(`${metodo} ${ruta}: ${r.status} ${await r.text()}`);
  return r;
}
const YO = "@[persona:alberto]";
const PROD = "@[seccion:produccion]";
/** Los códigos AR.99 no están en el tablero: así abrir la nota no toca los
 *  demás avisos de un pedido y se puede ver que siguen ahí. */
const escribir = async (texto, pedido = "AR.99.00001") =>
  (await (await api("POST", "/api/notas", { pedido, texto })).json()).nota.id;
const editar = (id, texto) => api("PATCH", "/api/notas", { id, texto });

let codigo = 1;
let pc, mac, otros, belen, belen2;
try {
  await hasta(async () => {
    if (servidor.exitCode !== null) throw new Error(`el servidor no arranca: mira ${dir}/servidor.log`);
    return fetch(`${BASE}/api/personas`).then((r) => r.ok, () => false);
  }, "el servidor no contesta", 40_000);
  const { personas } = await (await fetch(`${BASE}/api/personas`)).json();
  comprobar(personas.every((x) => x.sinPin), "la base no es nueva: hay personas con PIN");
  const nombre = (id) => personas.find((x) => x.id === id).nombreCompleto;
  const alta = await api("POST", "/api/sesion", { id: "carron", pin: PIN, pinRepetido: PIN });
  galleta = alta.headers.get("set-cookie").split(";")[0];

  await paso("navegador", "El navegador contesta a 60 peticiones seguidas (sondeo, sin entrar)", [], async () => {
    const p = await equipo("sonda");
    const version = await p.browser().version();
    // Mitad lecturas y mitad envíos vacíos a la sesión, que se rechazan (401).
    const colgadas = await p.evaluate(async () => {
      let mal = 0;
      for (let vuelta = 0; vuelta < 10; vuelta++)
        await Promise.all([0, 1, 2, 3, 4, 5].map((i) =>
          fetch(i % 2 ? "/api/personas" : "/api/sesion", {
            ...(i % 2 ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }),
            cache: "no-store", signal: AbortSignal.timeout(3000),
          }).then((x) => x.text()).catch(() => { mal++; })));
      return mal;
    });
    comprobar(colgadas === 0, `${version}: ${colgadas} de 60 sin respuesta en 3 s; es el navegador, no la campana`);
    await cerrar("sonda");
    return version;
  });

  const uno = await escribir(`UNO ${YO}`);
  await escribir(`DOS ${YO} @[persona:tamara]`, "AR.99.00002");
  await escribir(`TRES ${YO}`, "AR.26.05501");
  const vieja = await escribir(`VIEJA ${YO}`, "AR.99.00003");

  await paso("pin-nuevo", "PIN nuevo: cuatro números no envían nada; se repite, se confirma y se entra", ["navegador"], async () => {
    pc = await equipo("pc");
    await entrar(pc, nombre("alberto"), { alta: true });
  });
  await paso("pin-puesto", "PIN ya puesto: con cuatro números se entra", ["pin-nuevo"], async () => { mac = await equipo("mac"); await entrar(mac, nombre("alberto")); });

  const soloOtros = async (p) => (await avisos(p)).filter((a) => !/UNO|DOS|TRES|VIEJA/.test(a)).sort().join("\n");
  await paso("reciben", "Tablero: los dos equipos reciben las notas", ["pin-nuevo", "pin-puesto"], async () => {
    for (const p of [pc, mac]) for (const t of ["UNO", "DOS", "TRES", "VIEJA"]) await esperar(p, t, true);
    await espera(1500); // el tablero de su sección llega en una segunda vuelta
    otros = await soloOtros(mac);
    comprobar(otros.length > 0, "los datos mock no traen otros avisos con los que comparar");
    return `${otros.split("\n").length} avisos de otros tipos a la vista`;
  });
  await paso("leida", "Tablero: leída en el PC, se va del Mac sola (sin recargar)", ["reciben"], async () => {
    await leer(pc, "UNO");
    await esperar(mac, "UNO", false, 40_000);
    await esperar(mac, "DOS", true);
  });
  await paso("otros-avisos", "Tablero: los avisos de otros tipos siguen igual en los dos", ["leida"], async () => {
    await recargar(pc);
    await hasta(async () => (await soloOtros(pc)) === otros, "han cambiado en el PC");
    await hasta(async () => (await soloOtros(mac)) === otros, "han cambiado en el Mac");
  });
  await paso("leida-tablero", "Tablero: abrir la nota de un pedido del tablero también la guarda", ["reciben"], async () => {
    await recargar(pc);
    await leer(pc, "TRES");
    await recargar(mac);
    await esperar(mac, "TRES", false);
  });
  await paso("editar-texto", "Edición: corregir el texto no avisa", ["leida"], async () => {
    await editar(uno, `UNO corregida ${YO}`);
    await recargar(pc);
    await esperar(pc, "DOS", true);
    await esperar(pc, "UNO", false);
  });
  await paso("editar-mencion", "Edición: otra mención vuelve a avisar en los dos, y se puede leer", ["leida"], async () => {
    await editar(uno, `UNO corregida ${YO} ${YO}`);
    await recargar(pc);
    await recargar(mac);
    await esperar(pc, "UNO", true);
    await esperar(mac, "UNO", true);
    await leer(mac, "UNO");
    await recargar(pc);
    await esperar(pc, "UNO", false);
  });
  await paso("fallo-red", "Fallo al guardar: apagada aquí tras recargar, se reintenta y llega al Mac", ["reciben"], async () => {
    // Se parte de cero: el paso anterior pudo dejar una ficha abierta.
    await recargar(pc);
    await cortar(pc, true);
    await leer(pc, "DOS", { sinRed: true });
    await recargar(pc);
    await esperar(pc, "DOS", false);
    await recargar(mac);
    await esperar(mac, "DOS", true);
    await cortar(pc, false);
    await recargar(pc);
    await hasta(() => pc.evaluate(() => localStorage.getItem("coordina-notas-vistas-pendientes:alberto") === null), "quedan notas por subir");
    await recargar(mac);
    await esperar(mac, "DOS", false);
  });
  await paso("otra-persona", "Otra persona sigue viendo su nota", ["fallo-red"], async () => {
    const tamara = await equipo("tamara");
    await entrar(tamara, nombre("tamara"), { alta: true });
    await esperar(tamara, "DOS", true);
    await cerrar("tamara");
  });
  await paso("traslado-tablero", "Traslado del tablero: sube solo la nota marcada en un navegador antiguo", ["reciben"], async () => {
    await escribir(`CUATRO ${YO}`, "AR.99.00004");
    const clave = "coordina-avisos-descartados:alberto";
    const antiguo = await equipo("antiguo", { [clave]: [`ot:notaNueva:nota:${vieja}`] });
    await entrar(antiguo, nombre("alberto"));
    await esperar(antiguo, "CUATRO", true);
    await esperar(antiguo, "VIEJA", false);
    await hasta(() => antiguo.evaluate((k) => !(localStorage.getItem(k) ?? "").includes("notaNueva"), clave), "la copia vieja no se retiró");
    await recargar(mac);
    await esperar(mac, "CUATRO", true);
    await esperar(mac, "VIEJA", false);
  });

  // ── Producción ──
  const p1 = await escribir(`PRIMERA ${PROD}`, "AR.99.00011");
  await escribir(`SEGUNDA ${PROD}`, "AR.99.00012");
  await escribir(`TERCERA ${PROD}`, "AR.99.00013");
  await paso("traslado-produccion", "Producción: del navegador antiguo sube la abierta; la fecha «desde» no calla las demás", ["navegador"], async () => {
    const clave = "coordina.belen.avisos-notas:belen-alamancos";
    belen = await equipo("belen", { [clave]: { desde: new Date().toISOString(), vistas: [p1] } });
    await entrar(belen, nombre("belen-alamancos"), { alta: true });
    await esperar(belen, "SEGUNDA", true);
    await esperar(belen, "TERCERA", true);
    await esperar(belen, "PRIMERA", false);
    await hasta(() => belen.evaluate((k) => localStorage.getItem(k) === null, clave), "la marca vieja no se retiró");
  });
  await paso("produccion-nuevo", "Producción: un equipo estrenado enseña lo pendiente y no lo leído", ["traslado-produccion"], async () => {
    belen2 = await equipo("belen2");
    await entrar(belen2, nombre("belen-alamancos"));
    await esperar(belen2, "SEGUNDA", true);
    await esperar(belen2, "PRIMERA", false);
  });
  await paso("produccion-leida", "Producción: leída en un equipo, se va del otro", ["produccion-nuevo"], async () => {
    await recargar(belen);
    await leer(belen, "SEGUNDA");
    await recargar(belen2);
    await esperar(belen2, "TERCERA", true);
    await esperar(belen2, "SEGUNDA", false);
  });
  await paso("marcar-todo", "Producción: «Marcar todo como visto» vale en los dos y una nota nueva sí avisa", ["produccion-nuevo"], async () => {
    await recargar(belen2);
    const antes = belen2.guardados;
    await avisos(belen2);
    await pulsar(belen2, "Marcar todo como visto", { exacto: true });
    await hasta(() => belen2.guardados > antes, "no se guardó");
    await escribir(`CUARTA ${PROD}`, "AR.99.00014");
    await recargar(belen);
    await esperar(belen, "CUARTA", true);
    await esperar(belen, "TERCERA", false);
  });
  for (const a of abiertos) await a.p.screenshot({ path: path.join(dir, `final-${a.nombre}.png`) }).catch(() => {});
  codigo = resultados.every((r) => r.estado === "ok") ? 0 : 1;
} catch (e) {
  console.error(`Se ha cortado: ${e.message}`);
  resultados.push({ id: "ejecucion", nombre: "ejecución", estado: "fallo", error: e.message });
} finally {
  while (abiertos.length) await cerrar(abiertos[0].nombre);
  if (servidor.exitCode === null) {
    const fin = new Promise((ok) => servidor.once("exit", ok));
    servidor.kill("SIGTERM");
    await Promise.race([fin, espera(5000)]);
  }
  rmSync(datos, { recursive: true, force: true }); // base y perfil de esta prueba
  const cuantos = (e) => resultados.filter((r) => r.estado === e).length;
  const resumen = { bien: cuantos("ok"), fallos: cuantos("fallo"), omitidos: cuantos("omitido"), total: resultados.length };
  writeFileSync(path.join(dir, "informe.json"), JSON.stringify({ build: DIST, navegador: NAVEGADOR, resumen, resultados }, null, 2));
  console.log(`\n${resumen.bien} de ${resumen.total} bien, ${resumen.fallos} fallos, ${resumen.omitidos} omitidos por depender de un fallo.\nInforme y capturas: ${dir}`);
}
process.exit(codigo);
