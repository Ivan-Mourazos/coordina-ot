import sql, { type ConnectionPool, type Request } from "mssql";
import { getPool } from "./db";
import { ctesFinalizacionSecciones } from "./historial-finalizacion-sql";
import { esDeNoche } from "../horario-laboral";
import { guardarInstantanea, leerInstantanea, rutaInstantanea } from "./historial-instantanea";
import { familiaDeTexto } from "./rps";
import { COD_RPS_POR_OPERARIO } from "./operarios";
import { SECCIONES, type SeccionId } from "../secciones";
import { normalizaBusqueda, type BaseHistorial, type IndiceHistorial, type InfoPedidoHistorial } from "../historial-indice";

// ─── El Historial en memoria ─────────────────────────────────────────────────
// Cada página del Historial recalculaba en RPS la lista entera de pedidos
// terminados —153 451 pedidos, toda la historia— antes de paginar: 3,8 s por
// petición, también en la página 2, y cada filtro sumaba lo suyo (por persona,
// 7 s; buscando, 4-5 s). Medido el 11/09/2026.
//
// Aquí esa lista se construye UNA vez y se refresca por detrás, igual que el
// tablero (ver getTableroRPS en rps.ts). Se guarda solo lo que hace falta para
// filtrar, buscar y ordenar; lo de las 40 filas que se ven (personas, tiempos)
// se sigue pidiendo a RPS por página, que cuesta menos de medio segundo.
//
// MEMORIA, medida con la primera versión: 197 MB de lista y 792 MB de pico al
// refrescar con la vieja viva (sin contar Next). En producción el proceso quedó
// en 589 MB con un límite de PM2 de 1 GB. Por eso:
//  · las filas de RPS se leen de una en una (streaming) en vez de cargar las
//    427 000 de golpe;
//  · por pedido se guarda un texto y no listas de textos, y los nombres de
//    cliente y de familia, que se repiten miles de veces, se comparten;
//  · se refresca cada 30 min y no cada 10, y de noche (22:00 a 6:00) solo si
//    alguien la pide: eran 16 pasadas diarias por RPS para nadie.

const VIDA_MS = 30 * 60_000;

// Hasta cuándo vale la lista guardada en disco al arrancar. Con el servidor en
// marcha tiene media hora como mucho, u ocho y media al acabar la noche; más de
// esto significa que estuvo parado, y servirla diría lo de entonces como si
// fuera de ahora.
const INSTANTANEA_MAX_MS = 9 * 3_600_000;

// Tope propio para las consultas que llenan la lista. Van por detrás, sin nadie
// esperando, y cada una lee RPS entero: el 27/10/2026 tardaban 27-49 s y la
// lista entera 152 s. Con el tope general de 60 s, en cuanto RPS iba un poco
// más cargado (desde el 26/10 también sirve OLANET) una se pasaba, la lista no
// se llenaba nunca y el Historial y el buscador caían a la consulta lenta, que
// no llega antes de que corte el proxy.
const PETICION_LARGA = { requestTimeout: 300_000 };

/** `pool.request(conf)` existe en mssql (connection-pool.js) aunque sus tipos
 *  no lo declaren. */
function peticionLarga(pool: ConnectionPool): Request {
  return (pool.request as (conf: typeof PETICION_LARGA) => Request).call(pool, PETICION_LARGA);
}

// La lista vive en `globalThis` y no en variables del módulo: el arranque
// (instrumentation.ts) y la ruta del Historial se empaquetan por separado, y
// con variables de módulo cada uno tenía SU lista. Medido: se construía dos
// veces a la vez (35 s y 32 s), con el doble de consultas a RPS y de memoria.
declare global {
  var __coordinaHistorialIndice: IndiceHistorial | undefined;
  var __coordinaHistorialEnVuelo: Promise<IndiceHistorial> | undefined;
}

interface FilaBase {
  pedido: string | null;
  fecha_pedido: Date | null;
  n_of: number | null;
  pendiente_total: number | null;
  fecha_entrega: Date | null;
  pendiente_entrega: number | null;
  trabajo_abierto: number | null;
  fecha_entregado: Date | null;
}

/** Las columnas de cada sección (ver ctesFinalizacionSecciones). */
type FilaSecciones = Record<`tiene_${SeccionId}` | `pendiente_${SeccionId}`, number | null>
  & Record<`finalizada_${SeccionId}`, Date | null>;

interface FilaTexto {
  pedido: string | null;
  cliente: string | null;
  negocio: string | null;
  ciudad: string | null;
  orden: string | null;
  descripcion: string | null;
  linea: string | null;
  subfamilia: string | null;
}

const ms = (d: Date | null) => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : null);

/** Recorre el resultado fila a fila, sin juntarlo entero en memoria. Con
 *  varias sentencias (las tablas temporales del cierre), llegan las filas del
 *  SELECT y `done` salta al acabar el lote. */
function porFilas<T>(req: Request, consulta: string, alLlegar: (fila: T) => void): Promise<void> {
  return new Promise((ok, mal) => {
    let acabado = false;
    const fin = (e?: unknown) => {
      if (acabado) return;
      acabado = true;
      if (e) mal(e);
      else ok();
    };
    req.stream = true;
    req.on("row", (fila: T) => {
      if (acabado) return;
      try {
        alLlegar(fila);
      } catch (e) {
        fin(e);
        req.cancel();
      }
    });
    req.on("error", (e: unknown) => fin(e));
    req.on("done", () => fin());
    const p = req.query(consulta) as unknown;
    if (p instanceof Promise) p.catch(() => {});
  });
}

/** Una sola copia de cada texto repetido (clientes, familias): con 153 000
 *  pedidos, "MAHOU, S.A." o "TOLDO" salen miles de veces. */
function compartidor() {
  const vistos = new Map<string, string>();
  return (s: string): string => {
    const ya = vistos.get(s);
    if (ya !== undefined) return ya;
    vistos.set(s, s);
    return s;
  };
}

/** Las listas de todas las secciones, en UNA consulta. Antes era una por
 *  sección y casi todo el trabajo se repetía. */
async function basesDe(secciones: readonly SeccionId[]): Promise<Record<SeccionId, BaseHistorial[]>> {
  const pool = await getPool();
  const req = peticionLarga(pool);
  // Sin pendientes: la lista vale para cualquiera. Lo que sigue vivo en
  // CoordinaOT se quita al consultar, con el tablero de ese momento.
  req.input("pendientes", "<pedidos></pedidos>");
  const base = {} as Record<SeccionId, BaseHistorial[]>;
  for (const s of secciones) base[s] = [];
  await porFilas<FilaBase & FilaSecciones>(req, `${ctesFinalizacionSecciones(secciones)}
    SELECT pedido, fecha_pedido, n_of, pendiente_total, fecha_entrega, pendiente_entrega, trabajo_abierto, fecha_entregado,
           ${secciones.map((s) => `tiene_${s}, pendiente_${s}, finalizada_${s}`).join(", ")} FROM PedFin;
    DROP TABLE #CoordinaHistorialPendientes;
    DROP TABLE #CoordinaHistorialFinalizados;`, (f) => {
    const pedido = (f.pedido ?? "").trim();
    if (!pedido) return;
    for (const s of secciones) {
      base[s].push({
        pedido,
        fechaPedido: ms(f.fecha_pedido),
        nOf: f.n_of ?? 0,
        tieneSeccion: f[`tiene_${s}`] === 1,
        pendienteSeccion: f[`pendiente_${s}`] === 1,
        pendienteTotal: f.pendiente_total === 1,
        fechaEntrega: ms(f.fecha_entrega),
        pendienteEntrega: f.pendiente_entrega === 1,
        trabajoAbierto: f.trabajo_abierto === 1,
        fechaEntregado: ms(f.fecha_entregado),
        finalizada: ms(f[`finalizada_${s}`]),
      });
    }
  });
  return base;
}

async function textosDe(pedidos: ReadonlySet<string>): Promise<Map<string, InfoPedidoHistorial>> {
  const pool = await getPool();
  const comparte = compartidor();
  // Mientras llegan, por pedido: conjuntos para no repetir. Al acabar se
  // pliegan a un texto por pedido (ver InfoPedidoHistorial).
  const obra = new Map<string, { cliente: string | null; negocio: string | null; ciudadEntrega: string | null; familias: Set<string>; ordenes: Set<string>; textos: Set<string> }>();
  // Lo que busca el Historial (cliente, OF, descripciones de la OF y de la
  // línea de venta), lo que decide la familia (familiaDeTexto con cliente y
  // subfamilia) y la ciudad de entrega (o.CityDelivery, la MISMA columna que
  // lee `cabeceraADetalle` en historial-db.ts para el detalle del equipo).
  await porFilas<FilaTexto>(peticionLarga(pool), `
    SELECT o.CodOrder AS pedido, cli.Description AS cliente, d.Description AS negocio,
      o.CityDelivery AS ciudad,
      mo.CodManufacturingOrder AS orden, mo.Description AS descripcion, l.Description AS linea,
      sf.CodProductSubFamily AS subfamilia
    FROM dbo.FACOrderSL o
    LEFT JOIN dbo.FACCustomer cli ON cli.IDCustomer = o.IDCustomer
    LEFT JOIN dbo.FACCustomerDeliveryAddress d ON d.IDCustomerDeliveryAddress = o.IDCustomerDeliveryAddress
    JOIN dbo.FACOrderLineSL l ON l.IDOrder = o.IDOrder
    LEFT JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = l.IDManufacturingOrder AND mo.CodCompany = '001'
    LEFT JOIN dbo.STKArticle art ON art.IDArticle = l.IDArticle
    LEFT JOIN dbo.GENProductSubFamily sf ON sf.IDProductSubFamily = art.IDProductSubFamily
    WHERE o.CodCompany = '001'`, (f) => {
    const pedido = (f.pedido ?? "").trim();
    if (!pedidos.has(pedido)) return;
    let i = obra.get(pedido);
    if (!i) {
      const cliente = (f.cliente ?? "").trim();
      const negocio = (f.negocio ?? "").trim();
      const ciudad = (f.ciudad ?? "").trim();
      i = {
        cliente: cliente ? comparte(cliente) : null,
        negocio: negocio ? comparte(negocio) : null,
        ciudadEntrega: ciudad ? comparte(ciudad) : null,
        familias: new Set(),
        ordenes: new Set(),
        textos: new Set(cliente ? [comparte(normalizaBusqueda(cliente))] : []),
      };
      obra.set(pedido, i);
    }
    const orden = (f.orden ?? "").trim();
    if (orden) {
      i.ordenes.add(orden);
      i.familias.add(comparte(familiaDeTexto(f.descripcion, null, { cliente: f.cliente, subfamilia: f.subfamilia })));
    }
    for (const texto of [f.descripcion, f.linea]) {
      const t = normalizaBusqueda(texto ?? "").trim();
      if (t) i.textos.add(t);
    }
  });
  const info = new Map<string, InfoPedidoHistorial>();
  for (const [pedido, i] of obra) {
    info.set(pedido, {
      cliente: i.cliente,
      negocio: i.negocio,
      ciudadEntrega: i.ciudadEntrega,
      familias: [...i.familias],
      ordenes: [...i.ordenes].join(" "),
      textos: [...i.textos].join("\n"),
    });
  }
  return info;
}

async function personasDe(): Promise<Map<string, Set<string>>> {
  const pool = await getPool();
  const req = peticionLarga(pool);
  const comparte = compartidor();
  // Solo el equipo (los que se pueden elegir en el filtro): 58 000 relaciones
  // en vez de las 861 000 filas del minutaje completo.
  const codigos = Object.values(COD_RPS_POR_OPERARIO);
  const marcas = codigos.map((c, i) => {
    // Tipado VarChar: sin él viaja como nvarchar y SQL Server elige un plan
    // peor. Medido el 31/12/2026: de 5 s a 2 s.
    req.input(`e${i}`, sql.VarChar(10), c);
    return `@e${i}`;
  });
  const personas = new Map<string, Set<string>>();
  await porFilas<{ pedido: string | null; empleado: string | null }>(req, `
    SELECT DISTINCT o.CodOrder AS pedido, e.CodEmployee AS empleado
    FROM dbo.FACOrderSL o
    JOIN dbo.FACOrderLineSL l ON l.IDOrder = o.IDOrder
    JOIN dbo.CPRImputationMO i ON i.IDManufacturingOrder = l.IDManufacturingOrder AND i.ResourceType = 1
    JOIN dbo.GENEmployee e ON e.IDEmployee = i.IDEmployeeMachineTool
    WHERE o.CodCompany = '001' AND e.CodEmployee IN (${marcas.join(",")})`, (f) => {
    const pedido = (f.pedido ?? "").trim();
    const empleado = (f.empleado ?? "").trim();
    if (!pedido || !empleado) return;
    const s = personas.get(pedido) ?? new Set<string>();
    s.add(comparte(empleado));
    personas.set(pedido, s);
  });
  return personas;
}

/** Construye la lista entera (sin guardarla). Exportada para poder medir lo
 *  que cuesta en tiempo y memoria sin levantar el servidor. */
export async function construirIndice(): Promise<IndiceHistorial> {
  return construir();
}

async function construir(): Promise<IndiceHistorial> {
  const t0 = Date.now();
  // Una lista por sección, derivada de SECCIONES: la sección nueva entra sola.
  // Las consultas, SEGUIDAS y no en paralelo: son pesadas, van contra la base
  // de producción y por detrás, así que lo que se ganara no lo nota nadie.
  // Cuánto tarda cada consulta, para que el log diga CUÁL se ha ido de madre
  // el día que la lista tarde minutos y no solo que ha tardado.
  const pasos: string[] = [];
  const medir = async <T>(nombre: string, tarea: () => Promise<T>): Promise<T> => {
    const t = Date.now();
    const r = await tarea();
    pasos.push(`${nombre} ${Date.now() - t}`);
    return r;
  };
  const base = await medir("cierres", () => basesDe(Object.keys(SECCIONES) as SeccionId[]));
  const pedidos = new Set(Object.values(base).flat().map((b) => b.pedido));
  const info = await medir("textos", () => textosDe(pedidos));
  const personas = await medir("personas", () => personasDe());
  console.info(`[historial] lista en memoria lista en ${Date.now() - t0} ms: ${pedidos.size} pedidos (${pasos.join(", ")})`);
  return { at: Date.now(), base, info, personas };
}

function refrescar(): Promise<IndiceHistorial> {
  const yendo = globalThis.__coordinaHistorialEnVuelo;
  if (yendo) return yendo;
  return enVuelo(construirYGuardar());
}

/** Deja la lista puesta cuando llegue y, mientras, la da por «en camino»: quien
 *  la pida entretanto espera a esta y no lanza otra. */
function enVuelo(tarea: Promise<IndiceHistorial>): Promise<IndiceHistorial> {
  const nueva = tarea
    .then((lista) => (globalThis.__coordinaHistorialIndice = lista))
    .finally(() => {
      globalThis.__coordinaHistorialEnVuelo = undefined;
    });
  globalThis.__coordinaHistorialEnVuelo = nueva;
  return nueva;
}

async function construirYGuardar(): Promise<IndiceHistorial> {
  const lista = await construir();
  guardarEnDisco(lista);
  return lista;
}

/** Deja la lista en disco para el próximo arranque (ver
 *  historial-instantanea.ts). Por detrás y sin esperarla: si falla, la lista en
 *  memoria sigue valiendo y el próximo arranque la construye como siempre.
 *
 *  Solo el servidor de verdad, el que arrancó con `precalentarHistorial`: los
 *  tests y los scripts que construyen la lista no dejan ficheros. */
function guardarEnDisco(lista: IndiceHistorial): void {
  if (!globalThis.__coordinaHistorialPrecalentado) return;
  const t0 = Date.now();
  guardarInstantanea(lista, rutaInstantanea())
    .then(() => console.info(`[historial] lista guardada en disco en ${Date.now() - t0} ms`))
    .catch((e) => console.warn("[historial] no se pudo guardar la lista en disco:", (e as Error).message));
}

/** La lista si ya está hecha, aunque esté a punto de caducar. No construye
 *  nada: así quien la consulta sin pasar por la ruta (los tests de la
 *  consulta SQL) sigue por el camino de siempre. */
export function indiceSiListo(): IndiceHistorial | null {
  return indiceVigente(globalThis.__coordinaHistorialIndice);
}

/** La lista guardada, o null si no sirve: no la hay, o le falta alguna de las
 *  secciones de `SECCIONES`.
 *
 *  Lo segundo pasa al añadir una sección sin reiniciar (HMR en desarrollo, que
 *  conserva `globalThis`): la lista vieja se construyó con las secciones de
 *  antes y el Historial de la nueva reventaba con un 500 ("is not iterable").
 *  Una lista así se trata como si no existiera y se reconstruye; taparlo con
 *  un `?? []` donde se lee enseñaría un Historial vacío como si fuera bueno. */
export function indiceVigente(indice: IndiceHistorial | undefined | null): IndiceHistorial | null {
  if (!indice) return null;
  const completa = (Object.keys(SECCIONES) as SeccionId[]).every((s) => Array.isArray(indice.base?.[s]));
  return completa ? indice : null;
}

/** La lista, construyéndola si hace falta. Si ya existe se sirve al momento y,
 *  si ha caducado, se refresca por detrás. Si no existe se espera como mucho
 *  `esperaMaxMs`; pasado ese tiempo, o si falla, devuelve null y el Historial
 *  sigue con la consulta de siempre. */
export async function asegurarIndice(esperaMaxMs = 25_000): Promise<IndiceHistorial | null> {
  const indice = indiceVigente(globalThis.__coordinaHistorialIndice);
  if (indice) {
    if (Date.now() - indice.at >= VIDA_MS) refrescar().catch((e) => console.warn("[historial] refresco de la lista falló:", (e as Error).message));
    return indice;
  }
  const construyendo = refrescar();
  construyendo.catch(() => {});
  try {
    return await Promise.race([
      construyendo,
      new Promise<null>((ok) => setTimeout(() => ok(null), esperaMaxMs)),
    ]);
  } catch (e) {
    console.warn("[historial] no se pudo construir la lista:", (e as Error).message);
    return null;
  }
}

declare global {
  // Sobrevive a recargas de módulo (HMR en dev) para no apilar temporizadores.
  var __coordinaHistorialPrecalentado: ReturnType<typeof setInterval> | undefined;
}

/** Al arrancar el servidor: la lista guardada en disco si la hay, o la primera
 *  construcción ya; y un refresco periódico para que esté caliente aunque nadie
 *  mire el Historial. De noche ese refresco no se hace: quien entre a esas horas
 *  ve la última y la rehace por detrás (`asegurarIndice`), y a las 6:00 vuelve
 *  solo, en la primera vuelta del reloj.
 *
 *  Con la guardada, el reinicio no se nota: la lista está en un par de segundos
 *  en vez de en minutos. Y si aún no ha caducado (lo normal al actualizar la
 *  web: se guardó hace menos de media hora), NO se reconstruye al arrancar sino
 *  cuando le toca: justo después de reiniciar es cuando todos recargan el
 *  tablero, y esas consultas ya no compiten con las de la lista. */
export function precalentarHistorial(): void {
  if (globalThis.__coordinaHistorialPrecalentado) return;
  const refresca = () => {
    if (esDeNoche(Date.now())) return;
    refrescar().catch((e) => console.warn("[historial] refresco de la lista falló:", (e as Error).message));
  };
  const cadaMediaHora = () => {
    const t = setInterval(refresca, VIDA_MS);
    t.unref?.();
    globalThis.__coordinaHistorialPrecalentado = t;
  };
  cadaMediaHora();

  const t0 = Date.now();
  let delDisco = false;
  const primera = leerInstantanea(rutaInstantanea(), {
    secciones: Object.keys(SECCIONES) as SeccionId[],
    maxEdadMs: INSTANTANEA_MAX_MS,
  }).then((guardada) => {
    if (!guardada) return construirYGuardar();
    delDisco = true;
    const minutos = Math.round((Date.now() - guardada.at) / 60_000);
    console.info(`[historial] lista recuperada del disco en ${Date.now() - t0} ms: ${guardada.info.size} pedidos, de hace ${minutos} min`);
    return guardada;
  });
  enVuelo(primera)
    .then((lista) => {
      if (!delDisco || !globalThis.__coordinaHistorialPrecalentado) return;
      // El reloj del refresco se pone en hora con la lista recuperada y no
      // con el arranque: se rehace cuando ELLA cumple la media hora (ya, si
      // la cumplió con el servidor parado) y desde ahí cada media hora. Con el
      // reloj del arranque se construiría dos veces casi seguidas.
      clearInterval(globalThis.__coordinaHistorialPrecalentado);
      const leQueda = Math.max(0, lista.at + VIDA_MS - Date.now());
      const primero = setTimeout(() => { refresca(); cadaMediaHora(); }, leQueda);
      primero.unref?.();
      globalThis.__coordinaHistorialPrecalentado = primero;
    })
    .catch((e) => console.warn("[historial] no se pudo precalentar la lista:", (e as Error).message));
}
