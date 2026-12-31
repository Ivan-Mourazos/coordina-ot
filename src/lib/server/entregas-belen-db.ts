import sql from "mssql";
import type { PedidoEntregaBelen } from "../entregas-belen";
import { PEDIDOS } from "../mock";
import { getPool } from "./db";
import { ES_RPS, iso, texto, TIPO_AVISO } from "./rps-belen-comun";

// ─── Pedidos por fecha solicitada: una fila por OF ───────────────────────────
// Solo lectura, contra RPS. Cada OF cuya línea de pedido sigue pendiente de
// entregar (PendingDelivery = 1: ni albaranada ni cumplimentada), de Arzúa y de
// las delegaciones (Santiago y Bergondo); la pantalla elige cuál ver. Como el
// Excel de Belén (11/11/2026): prioridad, pedido, OF, cliente, artículo, forma
// de entrega, rotulación y fecha solicitada. Solo las OF con alguna tarea sin
// acabar (Belén, 11/11/2026: «los ya finalizados no deben salir; si tienen
// alguna tarea sin finalizar, sí»): ni al 100 % en RPS ni finalizada en
// OLANET. Medido contra RPS el 11/11/2026: 524 OF de 306 pedidos en 0,1 s
// (sin ese filtro eran 760).
//
// Ni las OF FINALIZADAS ni las DETENIDAS en RPS (Belén, 14/11/2026). Por
// CodSituation (6 y 7), como el Historial: el id es de la empresa. Medido el
// 14/11/2026: de 518 OF caían 40 finalizadas y 67 detenidas; las 13 de
// prioridad 0 estaban todas entre ellas.
//
// Las visitas (tareas con aviso TP o COT colgado, p. ej. «SOLICITA … VISITA DE
// OSCAR CON OT») no cuentan como tarea por acabar: la ficha tampoco las trata
// como tareas. Belén, 03/12/2026: AR.26.05423 y AR.26.05289 salían con todo
// el taller acabado solo por su COT abierto (seis OF así ese día).
//
// El punto de bultos, como en la ficha: unidades de la OF y las subidas.

// Recoge en nave (Belén, 09/12/2026, AR.26.05874): el albarán se hace a veces
// antes de acabar la OF y pone toda la cantidad, así que RPS da la línea por
// entregada (PendingDelivery = 0) aunque siga en la nave. Ahí la entrega es la
// salida de almacén («Salidas a Ventas», la del WF de entrega; David,
// 03/12/2026), como en la lista «Pedidos recoge/instala en nave». Esas líneas
// se buscan aparte y solo entran si no ha salido toda la cantidad.
// Medido contra RPS el 09/12/2026: meterlo con un OR en la consulta de arriba
// pasaba de 0,1 s a 33 s (los movimientos no tienen índice por línea); en tres
// pasos, 0,2 s las candidatas (albarán de los últimos 90 días, como «Sin
// recoger») y 0,3-1 s sus movimientos. Ese día eran 5 líneas y caía 1.
const columnas = (subidas: string) => `
  SELECT ped.CodOrder AS codigo, mo.CodManufacturingOrder AS [of], cli.Description AS cliente,
         mo.Priority AS prioridad, lin.Quantity AS cantidad, art.CodArticle AS articulo,
         CAST(art.Description AS varchar(300)) AS articuloDescripcion,
         fe.DescripcionFormaEntregaPedido AS formaEntrega, lc.TextoRotulacion AS rotulacion,
         lin.ReceptionDemandDate AS fSol, mo.Quantity AS cantidadOF,
         ${subidas} AS subidas`;
const COLUMNAS = columnas(`(SELECT SUM(Quantity) FROM dbo.CPRImputationEntryProduct
           WHERE CodCompany = '001' AND IDManufacturingOrder = mo.IDManufacturingOrder)`);

const JOINS = `
  JOIN dbo.FACOrderSL ped ON ped.IDOrder = lin.IDOrder
  JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = lin.IDManufacturingOrder
  LEFT JOIN dbo.STKArticle art ON art.IDArticle = mo.IDArticle
  LEFT JOIN dbo.FACCustomer cli ON cli.IDCustomer = ped.IDCustomer
  LEFT JOIN dbo._FACOrderLineSL_Custom lc ON lc.IDOrderLine = lin.IDOrderLine
  LEFT JOIN dbo._FormaEntregaPedido fe ON fe.IDFormaEntregaPedido = lc.IDFormaEntrega
  LEFT JOIN dbo.CPRManufacturingOrderSituation sit ON sit.IDManufacturingOrderSituation = mo.IDMOSituation`;

const SITUACION_Y_SERIE = `ISNULL(sit.CodSituation, '') NOT IN ('6', '7')
    AND (ped.CodOrder LIKE 'AR.%' OR ped.CodOrder LIKE 'SA.%' OR ped.CodOrder LIKE 'BE.%')`;

/** La tarea `t` tiene un aviso TP o COT colgado: es una visita. */
const ES_VISITA = `
          SELECT 1 FROM dbo._CPRMOTask_Custom cu
          JOIN dbo.MANMaintenanceWarning w ON w.IDMaintenanceWarning = cu.IDMaintenanceWarning
          WHERE cu.IDMOTask = t.IDMOTask AND w.IDMaintenanceWarningType IN (${Object.keys(TIPO_AVISO).map((k) => `'${k}'`).join(", ")})`;

const sinAcabar = (tareaExtra = "") => `
    AND ${SITUACION_Y_SERIE}
    AND EXISTS (
      SELECT 1 FROM dbo.CPRMOTask t
      WHERE t.IDManufacturingOrder = mo.IDManufacturingOrder AND t.PercentProgress < 100${tareaExtra}
        AND ISNULL((SELECT TOP (1) e.idestadoof FROM dbo.tgm_estadosof_olanet e
                    WHERE e.orden = mo.CodManufacturingOrder AND e.fase = t.CodMOTask
                    ORDER BY e.fecha_cambio DESC), 0) <> 3
        AND NOT EXISTS (${ES_VISITA}))`;
const SIN_ACABAR = sinAcabar();

// Por pasos y no con SIN_ACABAR en una sola consulta: primero las líneas
// pendientes, luego sus tareas abiertas, y solo de esas se mira si son visita y
// qué dice OLANET. Mismas filas; medido el 31/12/2026 (ver el commit). La
// condición es la MISMA que SIN_ACABAR: si cambia una, cambia la otra.
const TEMPORALES = ["lineas", "tareas", "vivas", "subidas"]
  .map((t) => `IF OBJECT_ID('tempdb..#${t}') IS NOT NULL DROP TABLE #${t};`)
  .join("\n  ");
const SQL = `
  SET NOCOUNT ON;
  ${TEMPORALES}
  SELECT lin.IDOrderLine, lin.IDManufacturingOrder, mo.CodManufacturingOrder
  INTO #lineas
  FROM dbo.FACOrderLineSL lin
  JOIN dbo.FACOrderSL ped ON ped.IDOrder = lin.IDOrder
  JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = lin.IDManufacturingOrder
  LEFT JOIN dbo.CPRManufacturingOrderSituation sit ON sit.IDManufacturingOrderSituation = mo.IDMOSituation
  WHERE lin.CodCompany = '001' AND ped.CodCompany = '001' AND lin.PendingDelivery = 1
    AND ${SITUACION_Y_SERIE};
  SELECT t.IDMOTask, t.IDManufacturingOrder, l.CodManufacturingOrder AS orden, t.CodMOTask AS fase
  INTO #tareas
  FROM (SELECT DISTINCT IDManufacturingOrder, CodManufacturingOrder FROM #lineas) l
  JOIN dbo.CPRMOTask t ON t.IDManufacturingOrder = l.IDManufacturingOrder
  WHERE t.PercentProgress < 100;
  SELECT DISTINCT t.IDManufacturingOrder
  INTO #vivas
  FROM #tareas t
  WHERE ISNULL((SELECT TOP (1) e.idestadoof FROM dbo.tgm_estadosof_olanet e
                WHERE e.orden = t.orden AND e.fase = t.fase
                ORDER BY e.fecha_cambio DESC), 0) <> 3
    AND NOT EXISTS (${ES_VISITA});
  SELECT IDManufacturingOrder, SUM(Quantity) AS cantidad
  INTO #subidas
  FROM dbo.CPRImputationEntryProduct
  WHERE CodCompany = '001' AND IDManufacturingOrder IN (SELECT IDManufacturingOrder FROM #vivas)
  GROUP BY IDManufacturingOrder;
  ${columnas("sub.cantidad")}
  FROM #lineas l
  JOIN #vivas viva ON viva.IDManufacturingOrder = l.IDManufacturingOrder
  JOIN dbo.FACOrderLineSL lin ON lin.IDOrderLine = l.IDOrderLine${JOINS}
  LEFT JOIN #subidas sub ON sub.IDManufacturingOrder = mo.IDManufacturingOrder;
  ${TEMPORALES}`;

/** Albaranes de los últimos 90 días, por línea (como «Sin recoger»). */
const CTE_ALBARANADAS = `
  WITH albaranadas AS (
    SELECT DISTINCT dl.IDOrderLine
    FROM dbo.FACDeliveryNoteSL d
    JOIN dbo.FACDeliveryNoteLineSL dl ON dl.IDDeliveryNote = d.IDDeliveryNote
    WHERE d.CodCompany = '001' AND d.DeliveryNoteDate >= DATEADD(day, -90, CONVERT(date, GETDATE())))`;

/** Forma de entrega «RECOGE EN NAVE» (`_FormaEntregaPedido`). */
const RECOGE_EN_NAVE = "001-04";

// DeliveredQuantity > 0: albaranada. Las cumplimentadas (cerradas sin
// albarán) tienen 0 y siguen fuera.
const SQL_RECOGE_ALBARANADAS = `${CTE_ALBARANADAS}
  ${COLUMNAS}, lin.IDOrderLine AS idLinea
  FROM albaranadas
  JOIN dbo.FACOrderLineSL lin ON lin.IDOrderLine = albaranadas.IDOrderLine${JOINS}
  WHERE lin.CodCompany = '001' AND ped.CodCompany = '001' AND lin.PendingDelivery = 0
    AND lin.DeliveredQuantity > 0 AND lc.IDFormaEntrega = '${RECOGE_EN_NAVE}'${SIN_ACABAR}`;

// Albarán antes de fabricar, con cualquier otra forma de entrega (Belén,
// 15/12/2026, AR.26.05771: albarán y salida de almacén el 10/12 con cortar,
// soldar y costura sin hacer). Aquí la salida no sirve: también se hizo. Manda
// la OF: si al taller le queda algo, la línea sigue en la lista. Solo Arzúa
// (eligió Belén): en Santiago y Bergondo nadie cierra la tarea de la
// delegación y saldrían las ya entregadas. «Materiales» no cuenta como trabajo
// pendiente: queda abierta en OF ya servidas. Medido el 15/12/2026: 13 OF
// (AR.26.05771 y las 12 de AR.26.05336), 0,9 s.
const SQL_ALBARANADAS_SIN_FABRICAR = `${CTE_ALBARANADAS}
  ${COLUMNAS}
  FROM albaranadas
  JOIN dbo.FACOrderLineSL lin ON lin.IDOrderLine = albaranadas.IDOrderLine${JOINS}
  WHERE lin.CodCompany = '001' AND ped.CodCompany = '001' AND lin.PendingDelivery = 0
    AND lin.DeliveredQuantity > 0 AND ISNULL(lc.IDFormaEntrega, '') <> '${RECOGE_EN_NAVE}'
    AND ped.CodOrder LIKE 'AR.%'${sinAcabar(`
        AND LTRIM(CAST(t.Description AS varchar(200))) NOT LIKE 'MATERIALES%'`)}`;

/** Lo que ha salido del almacén por cada línea (`@l0`, `@l1`…). */
const sqlSalidas = (n: number) => `
  SELECT m.[IDEntity] AS idLinea, SUM(m.Quantity) AS salida
  FROM dbo.STKWarehouseMovement m
  JOIN dbo.STKMovementType mt ON mt.IDMovementType = m.IDMovementType AND mt.CodMovementType = '4'
  WHERE m.CodCompany = '001' AND m.MovementDate >= DATEADD(year, -1, CONVERT(date, GETDATE()))
    AND m.[IDEntity] IN (${Array.from({ length: n }, (_, i) => `@l${i}`).join(", ")})
  GROUP BY m.[IDEntity]`;

interface FilaRps {
  codigo: string;
  of: string;
  cliente: string | null;
  prioridad: number | null;
  cantidad: number | null;
  articulo: string | null;
  articuloDescripcion: string | null;
  formaEntrega: string | null;
  rotulacion: string | null;
  fSol: Date | null;
  cantidadOF: number | null;
  subidas: number | null;
}

/** «1 × CAMTELTOL»: unidades sin ceros de sobra y el código del artículo. */
export function articuloConCantidad(cantidad: number | null | undefined, codigo: string | null | undefined): string | null {
  const c = texto(codigo);
  if (!c) return null;
  const n = Number(cantidad);
  return Number.isFinite(n) && n > 0 ? `${n.toLocaleString("es-ES", { maximumFractionDigits: 2 })} × ${c}` : c;
}

export function aEntrega(f: FilaRps): PedidoEntregaBelen {
  return {
    codigo: f.codigo.trim(),
    of: f.of.trim(),
    cliente: texto(f.cliente),
    prioridad: f.prioridad ?? null,
    articulo: articuloConCantidad(f.cantidad, f.articulo),
    articuloDescripcion: texto(f.articuloDescripcion),
    formaEntrega: texto(f.formaEntrega),
    rotulacion: texto(f.rotulacion),
    fechaEntrega: iso(f.fSol),
    cantidad: Number(f.cantidadOF) || 0,
    subidas: Number(f.subidas) || 0,
  };
}

export async function leerEntregasBelen(): Promise<PedidoEntregaBelen[]> {
  if (!ES_RPS()) {
    // Sin RPS (desarrollo): una fila por OF de los pedidos de muestra.
    return PEDIDOS.filter((p) => /^(AR|SA|BE)\./.test(p.codigo)).flatMap((p) =>
      p.ofs.map((o) => ({
        codigo: p.codigo,
        of: o.codigo,
        cliente: p.cliente ?? null,
        prioridad: 2,
        articulo: null,
        articuloDescripcion: o.descripcion ?? null,
        formaEntrega: null,
        rotulacion: null,
        fechaEntrega: p.fechaEntrega || null,
        cantidad: 1,
        subidas: 0,
      })),
    );
  }
  const pool = await getPool();
  const [pendientes, recoge, sinFabricar] = await Promise.all([
    pool.request().query<FilaRps>(SQL),
    pool.request().query<FilaRps & { idLinea: string }>(SQL_RECOGE_ALBARANADAS),
    pool.request().query<FilaRps>(SQL_ALBARANADAS_SIN_FABRICAR),
  ]);
  return [...pendientes.recordset, ...(await sinRecoger(pool, recoge.recordset)), ...sinFabricar.recordset].map(aEntrega);
}

/** Las líneas de recoge en nave a las que aún les falta salir del almacén. */
async function sinRecoger<T extends FilaRps & { idLinea: string }>(pool: sql.ConnectionPool, filas: T[]): Promise<T[]> {
  if (!filas.length) return [];
  const req = pool.request();
  filas.forEach((f, i) => req.input(`l${i}`, sql.VarChar(40), f.idLinea));
  const r = await req.query<{ idLinea: string; salida: number | null }>(sqlSalidas(filas.length));
  const salida = new Map(r.recordset.map((m) => [m.idLinea, Number(m.salida) || 0]));
  return filas.filter((f) => (salida.get(f.idLinea) ?? 0) < (Number(f.cantidad) || 0));
}
