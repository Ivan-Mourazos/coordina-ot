import sql from "mssql";
import { getPool } from "./db";
import { cacheConDisco, type ConDisco } from "./cache-disco";
import { familiaDeTexto } from "./rps";
import { hoyISO } from "../types";
import { sumarDias } from "../fechas";
import { partirOfId } from "../bonos";
import { PEDIDOS } from "../mock";
import type { MovimientoRegistrado, Periodo } from "../metricas";
import { COORDINA_EN_USO, type IncidenciaMetricas, type PaseRps } from "../metricas-personales";
import { SECCIONES, recursosDeTrabajoSql, recursosSql, type SeccionId } from "../secciones";

/** La familia de producto de una OF, como en el resto de Métricas. Exportado
 *  para las NC (ver nc-db.ts): la misma regla, no una copia. */
export interface FilaFamilia { orden: string; descripcion: string | null; grupo: string | null; subfamilia: string | null; cliente: string | null }
export const familiaDe = (f: FilaFamilia) => familiaDeTexto(f.descripcion, f.grupo, { subfamilia: f.subfamilia, cliente: f.cliente });
export const catalogo = `
  LEFT JOIN dbo.STKArticle a ON a.IDArticle = mo.IDArticle
  LEFT JOIN dbo.GENProductFamily pf ON pf.IDProductFamily = a.IDProductFamily
  LEFT JOIN dbo.GENProductSubFamily sf ON sf.IDProductSubFamily = a.IDProductSubFamily
  OUTER APPLY (SELECT TOP 1 cli.Description AS cliente, o.CodOrder AS pedido
    FROM dbo.FACOrderLineSL l
    JOIN dbo.FACOrderSL o ON o.IDOrder = l.IDOrder AND o.CodCompany = '001'
    LEFT JOIN dbo.FACCustomer cli ON cli.IDCustomer = o.IDCustomer
    WHERE l.IDManufacturingOrder = mo.IDManufacturingOrder
    ORDER BY o.CodOrder) venta`;
export const columnas = `mo.CodManufacturingOrder AS orden, mo.Description AS descripcion,
  pf.CodProductFamily AS grupo, sf.CodProductSubFamily AS subfamilia, venta.cliente`;

/** Los minutos de un bono (`CPRImputationMO i`): `ExecutionTime`, en minutos en
 *  las dos unidades (TimeUnit 1 y 2 coinciden de media con el reloj, comprobado
 *  el 17/12/2026): es lo que da el Excel de Ángel (Alberto, 07/01/2026: 192
 *  min). Pero algunos bonos lo traen en SEGUNDOS (uno de «47 h» que eran 47
 *  min, 15/05/2026): si pasa del doble de lo que marca el reloj
 *  (StartHour/EndHour, en segundos), manda el reloj. */
const RELOJ = "(i.EndHour - i.StartHour) / 60.0";
export const MINUTOS = `CASE WHEN i.EndHour > i.StartHour AND i.ExecutionTime > 2 * ${RELOJ} + 1 THEN ${RELOJ} ELSE i.ExecutionTime END`;

const SEIS_HORAS = 6 * 3_600_000;
type OpcionesRps = Pick<ConDisco, "esperarRps" | "forzarRps">;

// La familia es de la OF y se comparte entre sus fases y entre periodos.
const familiasPorOrden = new Map<string, { familia: string; hasta: number }>();
const familiasEnCurso = new Map<string, Promise<void>>();

export async function leerFamiliasMetricas(movs: readonly MovimientoRegistrado[]): Promise<Map<string, string>> {
  const porId = new Map<string, string>();
  if (process.env.DATASOURCE !== "rps") {
    for (const p of PEDIDOS) for (const of of p.ofs) porId.set(of.id, of.familia);
    return porId;
  }
  const ids = new Map(movs.map((m) => [m.ofId, partirOfId(m.ofId)?.of]).filter((e): e is [string, string] => !!e[1]));
  const nuevas: string[] = [];
  const caducadas: string[] = [];
  const pendientes = new Set<Promise<void>>();
  const ahora = Date.now();
  for (const orden of new Set(ids.values())) {
    const guardada = familiasPorOrden.get(orden);
    if (guardada && guardada.hasta > ahora) continue;
    const enCurso = familiasEnCurso.get(orden);
    if (enCurso) {
      if (!guardada) pendientes.add(enCurso);
    } else {
      (guardada ? caducadas : nuevas).push(orden);
    }
  }
  if (nuevas.length) pendientes.add(pedirFamilias(nuevas));
  if (caducadas.length) {
    void pedirFamilias(caducadas).catch((e: Error) => {
      console.warn("[metricas] no se pudieron actualizar las familias:", e.message);
    });
  }
  if (pendientes.size) await Promise.all(pendientes);
  for (const [id, orden] of ids) {
    const guardada = familiasPorOrden.get(orden);
    if (guardada?.familia) porId.set(id, guardada.familia);
  }
  return porId;
}

function pedirFamilias(ordenes: string[]): Promise<void> {
  const consulta = cargarFamilias(ordenes).finally(() => {
    for (const orden of ordenes) familiasEnCurso.delete(orden);
  });
  for (const orden of ordenes) familiasEnCurso.set(orden, consulta);
  return consulta;
}

async function cargarFamilias(ordenes: string[]): Promise<void> {
  const pool = await getPool();
  // Por debajo del límite de parámetros de SQL Server, incluso con «Todo».
  for (let i = 0; i < ordenes.length; i += 500) {
    const req = pool.request();
    const lote = ordenes.slice(i, i + 500);
    const marcas = lote.map((orden, j) => { req.input(`of${j}`, sql.VarChar(50), orden); return `@of${j}`; });
    const r = await req.query<FilaFamilia>(`SELECT ${columnas}
      FROM dbo.CPRManufacturingOrder mo ${catalogo}
      WHERE mo.CodCompany = '001' AND mo.CodManufacturingOrder IN (${marcas.join(",")})`);
    const familias = new Map(r.recordset.map((f) => [f.orden.trim(), familiaDe(f)]));
    const hasta = Date.now() + SEIS_HORAS;
    for (const orden of lote) {
      const familia = familias.get(orden);
      if (familia) familiasPorOrden.set(orden, { familia, hasta });
      else familiasPorOrden.delete(orden);
    }
  }
}

/** Autor de la orden según el último bono no improductivo de la sección.
 *  Busca en las tablas de bonos por OF. Aplicar la vista agregada de fichajes
 *  por cada OF elevó el tiempo de consulta de 4 s a 5 min (25/11/2026). */
export const ultimoBono = (idOrden: string, seccion: SeccionId) => `
  OUTER APPLY (SELECT TOP 1 RTRIM(e2.CodEmployee) AS autor
    FROM dbo.CPRMOTask t2
    JOIN dbo.CPRMOResourceMachine rm ON rm.IDMOTask = t2.IDMOTask AND rm.CodMOResourceMachine IN (${recursosSql(SECCIONES[seccion])})
    JOIN dbo.CPRImputationMO i2 ON i2.IDMOTask = t2.IDMOTask AND i2.CodCompany = '001' AND i2.Unproductive = 0 AND i2.ResourceType = 1
    JOIN dbo.GENEmployee e2 ON e2.IDEmployee = i2.IDEmployeeMachineTool
    WHERE t2.IDManufacturingOrder = ${idOrden}
    ORDER BY i2.ImputationDate DESC, i2.EndHour DESC) ult`;

/** Cierre por tarea, con prioridad OLANET, fin real y último fichaje.
 *  Para incidencias, se acota a sus OF y se busca el cierre en todo el histórico. */
export function cierresRps(seccion: SeccionId, soloIncidencias = false): string {
  return `
    ${soloIncidencias ? `OrdenesInc AS (
      SELECT DISTINCT mo.IDManufacturingOrder, mo.CodManufacturingOrder
      FROM Inc
      JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = Inc.IDManufacturingOrder AND mo.CodCompany = '001'
    ),` : ""}
      Recursos AS (
        SELECT DISTINCT IDMOTask FROM dbo.CPRMOResourceMachine WHERE CodMOResourceMachine IN (${recursosSql(SECCIONES[seccion])})
      ), FinFase AS (
        SELECT orden, fase, MAX(fecha_cambio) AS fin FROM dbo.tgm_estadosof_olanet WHERE idestadoof = 3
        ${soloIncidencias ? "AND orden IN (SELECT CodManufacturingOrder FROM OrdenesInc)" : ""}
        GROUP BY orden, fase
      ), Tareas AS (
        SELECT t.IDMOTask, t.IDManufacturingOrder,
               COALESCE(f.fin, CASE WHEN t.RealEndDate > '2000-01-01' THEN t.RealEndDate END) AS cierre
        FROM dbo.CPRMOTask t
        JOIN Recursos r ON r.IDMOTask = t.IDMOTask
        JOIN dbo.CPRManufacturingOrder m ON m.IDManufacturingOrder = t.IDManufacturingOrder AND m.CodCompany = '001'
        LEFT JOIN FinFase f ON f.orden = m.CodManufacturingOrder AND f.fase = t.CodMOTask
        ${soloIncidencias ? "JOIN OrdenesInc oi ON oi.IDManufacturingOrder = t.IDManufacturingOrder" : ""}
        WHERE COALESCE(t.Description, '') NOT LIKE 'PLANTEAR EN TALLER%'
      ), Fichado AS (
        -- Antes de OLANET (mayo de 2026) la tarea de OT casi nunca se cerraba:
        -- de enero a abril, dos de cada tres OF no tenían cierre y no contaban
        -- (114 OF en enero frente a ~340 hechas). Sin cierre, vale el último
        -- fichaje en la tarea: de mayo a noviembre coincide con el cierre de
        -- OLANET mes a mes (545/549, 506/517, 528/525…), medido el 11/12/2026.
        -- En los pases basta buscar desde @desde: un último fichaje anterior
        -- no puede meter la OF en el periodo. Para incidencias hace falta la fecha.
        SELECT i.IDMOTask, MAX(i.ImputationDate) AS ultimo
        FROM dbo.CPRImputationMO i JOIN Tareas ta ON ta.IDMOTask = i.IDMOTask AND ta.cierre IS NULL
        WHERE i.CodCompany = '001' AND i.Unproductive = 0 AND i.ResourceType = 1
          ${soloIncidencias ? "" : "AND i.ImputationDate >= @desde"}
        GROUP BY i.IDMOTask
      ), Cierres AS (
        SELECT ta.IDManufacturingOrder, MAX(COALESCE(ta.cierre, fi.ultimo)) AS fin
        FROM Tareas ta LEFT JOIN Fichado fi ON fi.IDMOTask = ta.IDMOTask
        GROUP BY ta.IDManufacturingOrder
      )`;
}

/** Ventana de fichajes. El periodo se filtra después, por la fecha del pase. */
export function ventanaIncidencias(periodo: Periodo, suelo?: string): Periodo {
  const inicio = sumarDias(periodo.desde, -31);
  const fin = sumarDias(periodo.hasta, 62);
  const hoy = hoyISO();
  return { desde: suelo && suelo > inicio ? suelo : inicio, hasta: fin && fin < hoy ? fin : hoy };
}

type FilaRps = FilaFamilia & { fecha: Date; autor: string | null };
const deFila = (f: FilaRps) => ({ fecha: f.fecha.toISOString().slice(0, 10), orden: f.orden.trim(), familia: familiaDe(f), autor: f.autor?.trim() || null });

interface ReglaIncidencias {
  tipos: string;
  desde?: string;
  soloConTareaPropia?: boolean;
  cache: ReturnType<typeof cacheConDisco<IncidenciaMetricas[]>>;
}

/** Qué improductivo de RPS es una incidencia de cada sección.
 *
 *  · OT: «… ERROR EN PLANTEAMIENTO», sea de corte, confección o soldadura
 *    (Iván, 21/10/2026).
 *  · Diseño: no hay un «error de diseño» en RPS; los que eligió Iván el
 *    26/10/2026 son los de rotulación y el del archivo de impresión. Y solo en
 *    OF con tarea de Diseño: un error de rotulación en una OF que Diseño no
 *    tocó es del taller. Desde el 08/09/2026, que es cuando Diseño empezó a
 *    pasar pedidos en Coordina: antes no hay OF pasadas sobre las que sacar el
 *    %, y salía inflado.
 *
 *  Impresión no tiene: no lleva línea. */
// «-3» en las cachés: cada fila lleva además pedido, tipo, minutos y nota.
const INCIDENCIAS: Partial<Record<SeccionId, ReglaIncidencias>> = {
  ot: {
    tipos: "unpr.Description LIKE '%ERROR EN PLANTEAMIENTO%'",
    cache: cacheConDisco<IncidenciaMetricas[]>("metricas-incidencias-ot-3", SEIS_HORAS),
  },
  diseno: {
    tipos: `unpr.Description IN ('ROTULACION-OTROS ERRORES ROTULACION', 'ROTULACION-ERROR AL DOCUMENTAR PEDIDO',
      'ROTULACION-ERROR EN CORTE DE MASCARA O VINILO', 'IMPRESION DIGITAL-ERROR EN ARCHIVO')`,
    desde: "2026-09-08",
    soloConTareaPropia: true,
    cache: cacheConDisco<IncidenciaMetricas[]>("metricas-incidencias-diseno-3", SEIS_HORAS),
  },
};

/** Las incidencias de la sección (ver `INCIDENCIAS`). De TODO el equipo: a
 *  quién toca cada una lo decide `calcularDetalleMetricas`, que sabe quién la
 *  entregó en Coordina. Una fila por OF, día de fichaje y tipo, con el cierre
 *  RPS para fechar el pase si no hay entrega en Coordina.
 *
 *  El apunte no lleva motivo escrito: `CPRImputationMO.Description` está vacío
 *  en todos los de 2026, y OLANET tampoco lo guarda (22/12/2026). Solo trae el
 *  tipo y el tiempo. A veces Producción lo cuenta en las notas de la OF
 *  (`Notes`; 7 de 104 OF en 2026, y no todas hablan del fallo). */
export async function leerIncidenciasMetricas(
  periodo: Periodo,
  seccion: SeccionId,
  opciones?: OpcionesRps,
): Promise<IncidenciaMetricas[] | null> {
  const regla = INCIDENCIAS[seccion];
  if (process.env.DATASOURCE !== "rps" || !regla) return null;
  const { desde, hasta } = ventanaIncidencias(periodo, regla.desde);
  if (desde > hasta) return [];
  // Cada sección tiene su fichero. Lo de ayer vale mientras se pide lo de hoy.
  return regla.cache(`${periodo.desde}|${periodo.hasta}`, () => consultarIncidencias(desde, hasta, seccion, regla), {
    clave: periodo.desde,
    maxEdadMs: 24 * 3_600_000,
    ...opciones,
  });
}

async function consultarIncidencias(
  desde: string, hasta: string, seccion: SeccionId, regla: ReglaIncidencias,
): Promise<IncidenciaMetricas[]> {
  const pool = await getPool();
  const req = pool.request().input("desde", sql.Date, desde).input("hasta", sql.Date, hasta);
  const r = await req.query<FilaRps & { cierre: Date | null; pedido: string | null; tipo: string; minutos: number | null; nota: string | null }>(`
    WITH Inc AS (
      -- ResourceType 1 = la persona: RPS apunta el mismo bono también a la
      -- máquina, y sin esto los minutos saldrían el doble.
      SELECT task.IDManufacturingOrder, CONVERT(date, i.ImputationDate) AS fecha, unpr.Description AS tipo,
             SUM(CASE WHEN i.ResourceType = 1 THEN ${MINUTOS} ELSE 0 END) AS minutos
      FROM dbo.CPRImputationMO i
      JOIN dbo.CPRMOTask task ON task.IDMOTask = i.IDMOTask
      JOIN dbo.CPRUnproductiveType unpr ON unpr.IDUnproductiveType = i.IDUnproductiveType
      WHERE i.CodCompany = '001' AND i.Unproductive = 1
        AND ${regla.tipos}
        AND i.ImputationDate >= @desde AND i.ImputationDate < DATEADD(day, 1, @hasta)
        ${regla.soloConTareaPropia ? `AND EXISTS (SELECT 1 FROM dbo.CPRMOTask t2
          JOIN dbo.CPRMOResourceMachine rm ON rm.IDMOTask = t2.IDMOTask
          WHERE t2.IDManufacturingOrder = task.IDManufacturingOrder
            AND rm.CodMOResourceMachine IN (${recursosDeTrabajoSql(SECCIONES[seccion])}))` : ""}
      GROUP BY task.IDManufacturingOrder, CONVERT(date, i.ImputationDate), unpr.Description
    ), ${cierresRps(seccion, true)}
    SELECT ${columnas}, venta.pedido, CONVERT(nvarchar(1000), mo.Notes) AS nota, inc.tipo, inc.minutos, inc.fecha, CONVERT(date, c.fin) AS cierre, ult.autor
    FROM Inc inc
    JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = inc.IDManufacturingOrder AND mo.CodCompany = '001'
    LEFT JOIN Cierres c ON c.IDManufacturingOrder = inc.IDManufacturingOrder
    ${catalogo}
    ${ultimoBono("mo.IDManufacturingOrder", seccion)}
  `);
  return r.recordset.map((f) => ({
    ...deFila(f),
    cierre: f.cierre?.toISOString().slice(0, 10) ?? null,
    pedido: f.pedido?.trim() || null,
    tipo: f.tipo.trim(),
    minutos: Number(f.minutos) || 0,
    nota: f.nota?.trim() || null,
  }));
}

// «-3»: las OF de RPS se atribuyen a quien fichó el último bono.
const pasesGuardados = cacheConDisco<PaseRps[]>("metricas-pases-rps-3", SEIS_HORAS);

/** Las OF que OT cerró en RPS antes de que todo pasara por Coordina (ver
 *  COORDINA_EN_USO): la base del % de incidencias para esos meses, para las
 *  que Coordina no conoce. Cerrada = la última de sus tareas de OT
 *  terminada en OLANET o con fin real en RPS, como en el Historial, y si no
 *  tiene ninguna de las dos, su último fichaje (ver `Fichado`). Son meses
 *  que ya no cambian, así que se guardan unas horas, y también en disco: la
 *  primera vez tras arrancar no se esperan (ver cache-disco.ts). */
export async function leerPasesRps(periodo: Periodo, seccion: SeccionId, opciones?: OpcionesRps): Promise<PaseRps[]> {
  if (process.env.DATASOURCE !== "rps" || seccion !== "ot") return [];
  const hasta = periodo.hasta && periodo.hasta < COORDINA_EN_USO ? periodo.hasta : sumarDias(COORDINA_EN_USO, -1);
  if (periodo.desde > hasta) return [];
  const clave = `${periodo.desde}|${hasta}`;
  return pasesGuardados(clave, () => consultarPases(periodo.desde, hasta, seccion), {
    clave,
    maxEdadMs: 24 * 3_600_000,
    ...opciones,
  });
}

async function consultarPases(desde: string, hasta: string, seccion: SeccionId): Promise<PaseRps[]> {
  const pool = await getPool();
  const req = pool.request().input("desde", sql.Date, desde).input("hasta", sql.Date, hasta);
  const r = await req.query<FilaRps>(`
    WITH ${cierresRps(seccion)}
    SELECT ${columnas}, CONVERT(date, c.fin) AS fecha, ult.autor
    FROM Cierres c
    JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = c.IDManufacturingOrder
    ${catalogo}
    ${ultimoBono("mo.IDManufacturingOrder", seccion)}
    WHERE c.fin >= @desde AND c.fin < DATEADD(day, 1, @hasta)
  `);
  return r.recordset.map(deFila);
}
