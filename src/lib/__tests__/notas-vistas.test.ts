import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearMotorNotas, guardarDescartes, idNotaDeDescarte, type Almacen } from "../notas-vistas";

// Lo leído, por cuenta: cada «equipo» es el motor de la campana con su propio
// almacenamiento, contra la ruta de verdad y una base temporal. Sin mocks de
// por medio, que es donde se escondería un fallo entre las dos partes.

let dir: string;
let db: typeof import("../server/notas-db");
let estado: typeof import("../server/estado-db");
let ruta: typeof import("../../app/api/notas-recientes/route");
let sesion: typeof import("../server/sesion");

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "coordina-vistas-"));
  process.env.COORDINA_DB_PATH = path.join(dir, "test.db");
  process.env.COORDINA_LOGIN = "activo";
  process.env.COORDINA_SESION_SECRET = "secreto-de-prueba-que-no-vale-para-nada-mas";
  estado = await import("../server/estado-db");
  db = await import("../server/notas-db");
  sesion = await import("../server/sesion");
  ruta = await import("../../app/api/notas-recientes/route");
});

afterAll(() => {
  delete process.env.COORDINA_LOGIN;
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  estado.getDb().exec("DELETE FROM nota_audiencia; DELETE FROM nota_mencion; DELETE FROM nota_pedido; DELETE FROM aviso_visto;");
});

const YO = "ivan";
const BELEN = "belen-alamancos";
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const nota = (texto: string, min: number, pedido = "AR.1") => db.crearNota(pedido, "carron", texto, hace(min));
const pedirComo = (id: string, init?: RequestInit) =>
  new Request("http://local/api/notas-recientes", {
    ...init,
    headers: { ...(init?.headers as Record<string, string>), cookie: `${sesion.COOKIE}=${sesion.firmarSesion(id)}` },
  });

function almacen(inicial: Record<string, unknown> = {}) {
  const m = new Map(Object.entries(inicial).map(([k, v]) => [k, JSON.stringify(v)]));
  const a: Almacen = {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
  return Object.assign(a, { datos: m });
}

function equipo(persona: string, disco: Almacen | null = almacen(), sesionDe = persona) {
  const red = { fallaGuardar: false, posts: 0 };
  const motor = crearMotorNotas(persona, {
    almacen: () => disco,
    pedir: async (_url, init) => {
      if (init?.method !== "POST") return ruta.GET(pedirComo(sesionDe));
      red.posts++;
      if (red.fallaGuardar) throw new TypeError("sin red");
      return ruta.POST(pedirComo(sesionDe, { method: "POST", body: init.body, headers: init.headers }));
    },
  });
  return { motor, red, ids: () => motor.leer().notas.map((n) => n.id).sort((a, b) => a - b) };
}

test("lo leído en un equipo no suena en el otro, y lo no leído sí", async () => {
  const a = nota("mira @[persona:ivan]", 60);
  const b = nota("y esto @[seccion:ot]", 50);
  const pc = equipo(YO);
  const mac = equipo(YO);
  await pc.motor.consultar();
  await mac.motor.consultar();
  expect(mac.ids()).toEqual([a.id, b.id]);
  await pc.motor.marcar([a.id]);
  expect(pc.ids()).toEqual([b.id]);
  await mac.motor.consultar(); // la vuelta de los 30 s
  expect(mac.ids()).toEqual([b.id]);
  // Un equipo estrenado: ni resucita la leída ni calla la que falta.
  const nuevo = equipo(YO);
  await nuevo.motor.consultar();
  expect(nuevo.ids()).toEqual([b.id]);
});

test("lo que lee una persona no se le apaga a otra", async () => {
  const n = nota("@[persona:ivan] @[seccion:produccion]", 60);
  const ivan = equipo(YO);
  const belen = equipo(BELEN);
  await ivan.motor.consultar();
  await ivan.motor.marcar([n.id]);
  await belen.motor.consultar();
  expect(ivan.ids()).toEqual([]);
  expect(belen.ids()).toEqual([n.id]);
});

// ─── Ediciones ───────────────────────────────────────────────────────────────

async function trasLeerYEditar(antes: string, ...ediciones: string[]) {
  const n = nota(antes, 60);
  const pc = equipo(YO);
  const mac = equipo(YO);
  await pc.motor.consultar();
  await pc.motor.marcar([n.id]);
  await mac.motor.consultar();
  expect(mac.ids()).toEqual([]);
  ediciones.forEach((t, i) => db.editarNota(n.id, "carron", t, hace(30 - i)));
  await pc.motor.consultar();
  await mac.motor.consultar();
  expect(pc.ids()).toEqual(mac.ids());
  return { suena: pc.ids().length === 1, n, pc, mac };
}

test("corregir el texto con la misma mención no avisa", async () => {
  expect((await trasLeerYEditar("ojo @[persona:ivan] cota", "ojo @[persona:ivan] la cota")).suena).toBe(false);
});

test("añadir otra mención tuya vuelve a avisar, y se puede leer otra vez", async () => {
  const { suena, n, pc, mac } = await trasLeerYEditar("ojo @[persona:ivan]", "ojo @[persona:ivan] ¿lo ves? @[persona:ivan]");
  expect(suena).toBe(true);
  await mac.motor.marcar([n.id]);
  await pc.motor.consultar();
  expect([pc.ids(), mac.ids()]).toEqual([[], []]);
});

test("nombrarte a ti en una nota leída por tu sección vuelve a avisar", async () => {
  expect((await trasLeerYEditar("ojo @[seccion:ot]", "ojo @[seccion:ot] @[persona:ivan]")).suena).toBe(true);
});

test("otra mención a tu sección también avisa", async () => {
  expect((await trasLeerYEditar("ojo @[seccion:ot]", "ojo @[seccion:ot] y @[seccion:ot]")).suena).toBe(true);
});

test("quitar tu mención y volver a ponerla en otra edición avisa", async () => {
  expect((await trasLeerYEditar("ojo @[persona:ivan]", "ojo", "ojo @[persona:ivan]")).suena).toBe(true);
});

test("mencionar otra vez a un compañero no te avisa a ti", async () => {
  const { suena } = await trasLeerYEditar("@[persona:ivan] @[persona:jaime]", "@[persona:ivan] @[persona:jaime] @[persona:jaime]");
  expect(suena).toBe(false);
});

test("quitar la mención personal no resucita la de la sección, ya leída", async () => {
  const { n, pc } = await trasLeerYEditar("ojo @[seccion:ot]", "ojo @[seccion:ot] @[persona:ivan]");
  await pc.motor.marcar([n.id]);
  db.editarNota(n.id, "carron", "ojo @[seccion:ot]", hace(5));
  const otro = equipo(YO);
  await otro.motor.consultar();
  expect(otro.ids()).toEqual([]);
});

test("si te vuelven a mencionar sin que la pantalla lo sepa, leer la versión vieja no calla la nueva", async () => {
  const n = nota("ojo @[persona:ivan]", 60);
  const pc = equipo(YO);
  await pc.motor.consultar();
  db.editarNota(n.id, "carron", "ojo @[persona:ivan] @[persona:ivan]", hace(1));
  await pc.motor.marcar([n.id]);
  await pc.motor.consultar();
  expect(pc.ids()).toEqual([n.id]);
});

// ─── Traslado de lo que ya estaba leído ──────────────────────────────────────

test("tablero: sube solo las notas marcadas y deja los demás descartes", async () => {
  const [a, b, c] = [nota("1 @[persona:ivan]", 90), nota("2 @[persona:ivan]", 80), nota("3 @[persona:ivan]", 70)];
  const clave = `coordina-avisos-descartados:${YO}`;
  const disco = almacen({ [clave]: [`ot:notaNueva:nota:${a.id}`, "ot:9:devuelta:x", `ot:9:notaNueva:nota:${b.id}`] });
  // El tablero guarda lo suyo antes de que se suba: no puede pisar las notas.
  guardarDescartes(disco, YO, ["ot:9:devuelta:x"]);
  const pc = equipo(YO, disco);
  await pc.motor.consultar();
  expect(pc.ids()).toEqual([c.id]);
  expect(JSON.parse(disco.datos.get(clave)!)).toEqual(["ot:9:devuelta:x"]);
  const mac = equipo(YO);
  await mac.motor.consultar();
  expect(mac.ids()).toEqual([c.id]);
});

test("Producción: suben las abiertas una a una; la fecha «desde» no da nada por leído", async () => {
  const [a, b] = [nota("1 @[seccion:produccion]", 90), nota("2 @[seccion:produccion]", 80)];
  const clave = `coordina.belen.avisos-notas:${BELEN}`;
  const disco = almacen({ [clave]: { desde: hace(0), vistas: [b.id] } });
  const pc = equipo(BELEN, disco);
  await pc.motor.consultar();
  expect(pc.ids()).toEqual([a.id]);
  expect(disco.datos.has(clave)).toBe(false);
});

test("«marcar todo» guarda solo lo que hay en la campana", async () => {
  const a = nota("1 @[seccion:produccion]", 90);
  const pc = equipo(BELEN);
  await pc.motor.consultar();
  const b = nota("2 @[seccion:produccion]", 80); // llega sin que la pantalla la tenga
  await pc.motor.marcar(pc.ids());
  await pc.motor.consultar();
  expect(pc.ids()).toEqual([b.id]);
  expect(a.id).not.toBe(b.id);
});

test("una heredada con una mención posterior vuelve a sonar una vez", async () => {
  const n = nota("@[seccion:ot]", 90);
  db.editarNota(n.id, "carron", "@[seccion:ot] @[persona:ivan]", hace(30));
  const pc = equipo(YO, almacen({ [`coordina-avisos-descartados:${YO}`]: [`ot:notaNueva:nota:${n.id}`] }));
  await pc.motor.consultar();
  expect(pc.ids()).toEqual([n.id]);
  await pc.motor.marcar([n.id]);
  await pc.motor.consultar();
  expect(pc.ids()).toEqual([]);
});

test("reconoce los descartes de nota y no confunde los otros", () => {
  expect(idNotaDeDescarte("ot:notaNueva:nota:7")).toBe(7);
  expect(idNotaDeDescarte("123:notaNueva:nota:7")).toBe(7);
  expect(idNotaDeDescarte("ot:123:ofNueva:7")).toBeNull();
  expect(idNotaDeDescarte("ot:123:parteNuevo:scan:7")).toBeNull();
});

// ─── Fallos al guardar ───────────────────────────────────────────────────────

test("si falla el guardado sigue apagada aquí, sobrevive a recargar y se reintenta", async () => {
  const n = nota("@[persona:ivan]", 60);
  const disco = almacen();
  const pc = equipo(YO, disco);
  await pc.motor.consultar();
  pc.red.fallaGuardar = true;
  await pc.motor.marcar([n.id]);
  await pc.motor.consultar();
  expect(pc.ids()).toEqual([]);
  expect(pc.red.posts).toBe(2);
  const mac = equipo(YO);
  await mac.motor.consultar();
  expect(mac.ids()).toEqual([n.id]); // el servidor aún no lo sabe

  const recargada = equipo(YO, disco);
  await recargada.motor.consultar(); // ya con red
  expect(recargada.ids()).toEqual([]);
  expect(disco.datos.size).toBe(0);
  await mac.motor.consultar();
  expect(mac.ids()).toEqual([]);
});

test("un envío colgado se da por fallido y no bloquea los siguientes", async () => {
  const n = nota("@[persona:ivan]", 60);
  let colgado = true;
  const motor = crearMotorNotas(YO, {
    almacen: () => null,
    esperaMs: 20,
    pedir: (_u, init) => {
      if (init?.method !== "POST") return Promise.resolve(ruta.GET(pedirComo(YO)));
      if (!colgado) return ruta.POST(pedirComo(YO, { method: "POST", body: init.body }));
      return new Promise((_ok, no) => init.signal!.addEventListener("abort", () => no(init.signal!.reason)));
    },
  });
  await motor.consultar();
  await motor.marcar([n.id]);
  expect(guardadas()).toEqual([]);
  colgado = false;
  await motor.consultar();
  expect(guardadas()).toHaveLength(1);
});

test("si falla el traslado no se borra la copia de este navegador", async () => {
  const n = nota("@[persona:ivan]", 60);
  const clave = `coordina-avisos-descartados:${YO}`;
  const disco = almacen({ [clave]: [`ot:notaNueva:nota:${n.id}`] });
  const pc = equipo(YO, disco);
  pc.red.fallaGuardar = true;
  await pc.motor.consultar();
  expect(pc.ids()).toEqual([]);
  expect(disco.datos.has(clave)).toBe(true);
  pc.red.fallaGuardar = false;
  await pc.motor.consultar();
  expect(disco.datos.has(clave)).toBe(false);
});

test("sin almacenamiento también reintenta mientras la pestaña siga abierta", async () => {
  const n = nota("@[persona:ivan]", 60);
  const pc = equipo(YO, null);
  await pc.motor.consultar();
  pc.red.fallaGuardar = true;
  await pc.motor.marcar([n.id]);
  pc.red.fallaGuardar = false;
  await pc.motor.consultar();
  const mac = equipo(YO);
  await mac.motor.consultar();
  expect(mac.ids()).toEqual([]);
});

test("una respuesta que salió antes de guardar no resucita la nota", async () => {
  const n = nota("@[persona:ivan]", 60);
  let soltar = () => {};
  let retener = false;
  const motor = crearMotorNotas(YO, {
    almacen: () => null,
    pedir: async (_u, init) => {
      if (init?.method === "POST") return ruta.POST(pedirComo(YO, { method: "POST", body: init.body }));
      const r = ruta.GET(pedirComo(YO));
      if (retener) await new Promise<void>((ok) => { soltar = ok; });
      return r;
    },
  });
  await motor.consultar();
  retener = true;
  const lenta = motor.consultar();
  await motor.marcar([n.id]);
  soltar();
  await lenta;
  expect(motor.leer().notas).toEqual([]);
});

// ─── La ruta ─────────────────────────────────────────────────────────────────

const mandar = (sesionDe: string, body: unknown) =>
  ruta.POST(pedirComo(sesionDe, { method: "POST", body: JSON.stringify(body) }));
const guardadas = () => estado.getDb().prepare("SELECT operario_id, clave FROM aviso_visto").all();

test("sin sesión no se guarda nada", async () => {
  const r = await ruta.POST(new Request("http://local/api/notas-recientes", { method: "POST", body: "{}" }));
  expect(r.status).toBe(401);
});

test("una pestaña de otra persona no marca en la cuenta de la sesión", async () => {
  const n = nota("@[persona:ivan] @[persona:belen-alamancos]", 60);
  const r = await mandar(BELEN, { operarioId: YO, vistas: [{ id: n.id, avisoAt: n.creadoAt }] });
  expect(r.status).toBe(409);
  expect(guardadas()).toEqual([]);
});

test("ignora notas que no van con esa persona y recorta fechas futuras", async () => {
  const ajena = nota("@[persona:jaime]", 60);
  const mia = nota("@[persona:ivan]", 60);
  const futuro = "2099-01-01T00:00:00.000Z";
  const r = await mandar(YO, {
    operarioId: YO,
    vistas: [{ id: ajena.id, avisoAt: ajena.creadoAt }, { id: mia.id, avisoAt: futuro }],
    heredadas: [ajena.id],
  });
  expect(r.status).toBe(200);
  expect(guardadas()).toEqual([{ operario_id: YO, clave: `nota:${mia.id}:${mia.creadoAt}` }]);
});

test("cuerpos mal formados: 400, nunca un 500", async () => {
  for (const body of [null, 3, { vistas: "x" }, { vistas: [{ id: 1, avisoAt: "ayer" }] }, { heredadas: ["1"] }])
    expect((await mandar(YO, body)).status).toBe(400);
});

test("los avisos de traspaso ya vistos conviven en la misma tabla", async () => {
  const n = nota("@[persona:ivan]", 60);
  estado.marcarAvisosVistos(YO, ["12:recibida:0000001"]);
  await mandar(YO, { operarioId: YO, vistas: [{ id: n.id, avisoAt: n.creadoAt }] });
  expect(estado.leerAvisosVistos(YO).has("12:recibida:0000001")).toBe(true);
  expect(guardadas()).toHaveLength(2);
});
