import sql from "mssql";
import { ultimaComprometida } from "../comprometida";
import { hoyEnOficina } from "../consulta";
import { recursosDeLaWebSql, recursosSql, SECCIONES, type SeccionId } from "../secciones";
import { OPERARIOS } from "../mock";
import type { AccionRecorrido, FichajeRecorrido, HechosRecorrido, Instante } from "../recorrido-historial";
import { getPool } from "./db";
import { leerAccionesRecorrido, leerFichajesRecorrido } from "./estado-db";
import { instalacionPorOF, SQL_INSTALACION_OFS, type FilaInstalacionOF } from "./instalacion-db";

const PEDIDO = `
WITH Pedido AS (
  SELECT o.IDOrder, o.OrderDate
  FROM dbo.FACOrderSL o WITH (NOLOCK)
  WHERE o.CodCompany = '001' AND o.CodOrder = @pedido
)`;

const OFS = `${PEDIDO}, OfsPedido AS (
  SELECT DISTINCT mo.IDManufacturingOrder, mo.CodManufacturingOrder,
    mo.CreationTimestamp, mo.IDMOSituation
  FROM Pedido p
  JOIN dbo.FACOrderLineSL l WITH (NOLOCK) ON l.IDOrder = p.IDOrder
  JOIN dbo.CPRManufacturingOrder mo WITH (NOLOCK)
    ON mo.IDManufacturingOrder = l.IDManufacturingOrder AND mo.CodCompany = '001'
)`;

const SQL_CREADO = `${OFS}
SELECT p.OrderDate AS fechaPedido, mo.CodManufacturingOrder AS [of], mo.CreationTimestamp AS creada
FROM Pedido p LEFT JOIN OfsPedido mo ON 1 = 1`;

const sqlTareas = (seccion: SeccionId) => `${OFS}
SELECT mo.CodManufacturingOrder AS [of], t.CodMOTask AS tarea,
  CASE WHEN centro.propio = 1 AND COALESCE(t.Description, '') NOT LIKE 'PLANTEAR EN TALLER%'
    THEN 1 ELSE 0 END AS deSeccion,
  COALESCE(centro.oficina, 0) AS oficina,
  COALESCE(centro.tieneCentro, 0) AS tieneCentro,
  CASE WHEN centro.finaliza = 1 OR UPPER(COALESCE(t.Description, '')) LIKE '%FINALIZ%'
    THEN 1 ELSE 0 END AS esFin,
  CASE WHEN sit.CodSituation = '6' THEN 1 ELSE 0 END AS cerrada,
  COALESCE(e.fin, CASE WHEN t.RealEndDate >= '20000101' AND t.RealEndDate < @limite
    THEN t.RealEndDate END) AS fin
FROM OfsPedido mo
LEFT JOIN dbo.CPRMOTask t WITH (NOLOCK) ON t.IDManufacturingOrder = mo.IDManufacturingOrder
  AND (t.Canceled = 0 OR t.Canceled IS NULL)
LEFT JOIN dbo.CPRManufacturingOrderSituation sit WITH (NOLOCK)
  ON sit.IDManufacturingOrderSituation = mo.IDMOSituation
OUTER APPLY (
  SELECT MAX(1) AS tieneCentro,
    MAX(CASE WHEN rm.CodMOResourceMachine IN (${recursosSql(SECCIONES[seccion])}) THEN 1 ELSE 0 END) AS propio,
    MAX(CASE WHEN rm.CodMOResourceMachine IN (${recursosDeLaWebSql()}) THEN 1 ELSE 0 END) AS oficina,
    MAX(CASE WHEN UPPER(COALESCE(rm.Description, '')) LIKE '%FINALIZ%' THEN 1 ELSE 0 END) AS finaliza
  FROM dbo.CPRMOResourceMachine rm WITH (NOLOCK) WHERE rm.IDMOTask = t.IDMOTask
) centro
OUTER APPLY (
  SELECT MAX(f.fecha_cambio) AS fin
  FROM dbo.tgm_estadosof_olanet f WITH (NOLOCK)
  WHERE f.orden = mo.CodManufacturingOrder AND f.fase = t.CodMOTask AND f.idestadoof = 3
    AND f.fecha_cambio >= '20000101' AND f.fecha_cambio < @limite
) e`;

const SQL_ENTREGA = `${PEDIDO}
SELECT l.IDOrderLine AS linea, mo.CodManufacturingOrder AS [of], l.Quantity AS cantidad,
  l.PendingDelivery AS pendiente, a.id, a.codigo, a.fecha, a.cantidadAlbaran
FROM Pedido p
JOIN dbo.FACOrderLineSL l WITH (NOLOCK) ON l.IDOrder = p.IDOrder AND l.Quantity > 0
LEFT JOIN dbo.CPRManufacturingOrder mo WITH (NOLOCK)
  ON mo.IDManufacturingOrder = l.IDManufacturingOrder AND mo.CodCompany = '001'
OUTER APPLY (
  SELECT d.IDDeliveryNote AS id, d.CodDeliveryNote AS codigo, d.DeliveryNoteDate AS fecha,
    SUM(dl.Quantity) AS cantidadAlbaran
  FROM dbo.FACDeliveryNoteLineSL dl WITH (NOLOCK)
  JOIN dbo.FACDeliveryNoteSL d WITH (NOLOCK)
    ON d.IDDeliveryNote = dl.IDDeliveryNote AND d.CodCompany = '001'
  WHERE dl.IDOrderLine = l.IDOrderLine
  GROUP BY d.IDDeliveryNote, d.CodDeliveryNote, d.DeliveryNoteDate
) a
ORDER BY a.fecha, a.codigo, l.IDOrderLine`;

const SQL_INSTALACION = `${PEDIDO}, ofs AS (
  SELECT l.IDOrderLine AS cod, l.IDOrderLine AS idLin
  FROM Pedido p JOIN dbo.FACOrderLineSL l WITH (NOLOCK) ON l.IDOrder = p.IDOrder
), Ordenes AS (
  SELECT l.IDOrderLine, mo.CodManufacturingOrder AS orden
  FROM ofs o JOIN dbo.FACOrderLineSL l WITH (NOLOCK) ON l.IDOrderLine = o.idLin
  LEFT JOIN dbo.CPRManufacturingOrder mo WITH (NOLOCK)
    ON mo.IDManufacturingOrder = l.IDManufacturingOrder AND mo.CodCompany = '001'
)
SELECT i.*, ord.orden FROM (${SQL_INSTALACION_OFS}) i
JOIN Ordenes ord ON ord.IDOrderLine = i.cod`;

const SQL_COMPROMETIDA = `
SELECT p.EntityCodeValue AS pedido, f.DateValue AS fecha, f.CreationTimestamp AS grabada
FROM dbo.BPMDataFormField p WITH (NOLOCK)
JOIN dbo.BPMDataFormField f WITH (NOLOCK)
  ON f.IDDataFormTask = p.IDDataFormTask AND f.Caption = 'Fecha comprometida'
WHERE p.Caption = 'Pedido' AND p.EntityCodeValue = @pedido
  AND f.DateValue > '20000101' AND f.DateValue < @limite
  AND EXISTS (
    SELECT 1 FROM dbo.FACOrderSL o WITH (NOLOCK)
    WHERE o.CodOrder = @pedido AND o.CodCompany = '001'
  )`;

const SQL_SOLICITADA = `${PEDIDO}
SELECT MIN(l.ReceptionDemandDate) AS fecha
FROM Pedido p
JOIN dbo.FACOrderLineSL l WITH (NOLOCK) ON l.IDOrder = p.IDOrder
WHERE l.ReceptionDemandDate > '20000101' AND l.ReceptionDemandDate < @limite`;

interface TareaRps {
  of: string;
  tarea: string | null;
  deSeccion: number;
  oficina: number;
  tieneCentro: number;
  esFin: number;
  cerrada: number;
  fin: Date | null;
}

interface EntregaRps {
  linea: string;
  of: string | null;
  cantidad: number;
  pendiente: number | boolean | null;
  id: string | null;
  codigo: string | null;
  fecha: Date | null;
  cantidadAlbaran: number | null;
}

function desplazar(dia: string, dias: number) {
  return new Date(Date.parse(dia) + dias * 86_400_000).toISOString().slice(0, 10);
}

const DIA_OFICINA = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" });
const HORA_OFICINA = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const nombres = new Map(OPERARIOS.map((o) => [o.id, o.nombre]));

export async function leerRecorrido(pedido: string, seccion: SeccionId): Promise<HechosRecorrido> {
  const hoy = hoyEnOficina();
  if (process.env.DATASOURCE !== "rps") return recorridoMock(pedido, hoy);

  const limite = desplazar(hoy, 2);
  const sanear = (dia: string | null) => dia && dia >= "2000-01-01" && dia < limite ? dia : null;
  const fecha = (d: Date | null) => sanear(d && Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : null);
  const pool = await getPool().catch((e: unknown) => {
    console.error("[recorrido] no se pudo abrir la conexión a RPS:", e);
    return null;
  });
  const leer = async <T>(fase: string, consulta: string) => {
    if (!pool) return null;
    try {
      const r = await pool.request()
        .input("pedido", sql.VarChar(25), pedido)
        .input("limite", sql.Date, new Date(limite))
        .query<T>(consulta);
      return r.recordset;
    } catch (e) {
      console.error(`[recorrido] falló la lectura de ${fase}:`, e);
      return null;
    }
  };

  const [creacion, tareas, entregas, avisos, comprometidas, solicitadas] = await Promise.all([
    leer<{ of: string | null; creada: Date | null; fechaPedido: Date | null }>("creación", SQL_CREADO),
    leer<TareaRps>("fabricación y cierre de OT", sqlTareas(seccion)),
    leer<EntregaRps>("entrega", SQL_ENTREGA),
    leer<FilaInstalacionOF & { orden: string | null }>("instalación", SQL_INSTALACION),
    leer<{ pedido: string; fecha: Date; grabada: Date }>("meta comprometida", SQL_COMPROMETIDA),
    leer<{ fecha: Date | null }>("meta solicitada", SQL_SOLICITADA),
  ]);
  const fechaPedido = fecha(creacion?.[0]?.fechaPedido ?? null);
  const ofs = (creacion ?? []).flatMap((f) => f.of ? [{ of: f.of.trim(), creada: fecha(f.creada) }] : []);
  const creacionPorOF = new Map(ofs.map((o) => [o.of, o.creada]));
  const finCoherente = (t: TareaRps) => {
    const fin = fecha(t.fin);
    const creada = creacionPorOF.get(t.of.trim());
    return fin && (!creada || fin >= creada) ? fin : null;
  };
  const porOF = new Map<string, TareaRps[]>();
  const clavesTarea: string[] = [];
  const otrasTareas: string[] = [];
  const deSeccion: TareaRps[] = [];
  for (const t of tareas ?? []) {
    const of = t.of.trim();
    const grupo = porOF.get(of) ?? [];
    grupo.push(t);
    porOF.set(of, grupo);
    if (t.tarea) {
      const clave = `${of}:${t.tarea.trim()}`;
      if (t.deSeccion) {
        clavesTarea.push(clave);
        deSeccion.push(t);
      } else otrasTareas.push(clave);
    }
  }
  const fabricacion = [...porOF].map(([of, grupo]) => {
    const productivas = grupo.filter((t) => !t.oficina && t.tarea);
    const finalizacion = productivas.filter((t) => t.esFin);
    const conCentro = productivas.filter((t) => t.tieneCentro);
    const candidatas = finalizacion.length ? finalizacion : conCentro;
    const fechas = candidatas.map(finCoherente);
    const fin = (finalizacion.length || fechas.every(Boolean)) ? fechas.filter(Boolean).sort().at(-1) ?? null : null;
    return {
      of, fin, cerrada: grupo.some((t) => t.cerrada === 1),
      incoherente: candidatas.some((t, i) => fecha(t.fin) && !fechas[i]),
    };
  });
  const cierreOT = deSeccion.flatMap((t) => finCoherente(t) ?? []).sort().at(-1) ?? null;

  let acciones: AccionRecorrido[] = [];
  try {
    acciones = leerAccionesRecorrido(pedido, seccion, {
      tareas: clavesTarea, otrasTareas, ofs: [...new Set([...ofs.map((o) => o.of), ...porOF.keys()])],
    })
      .flatMap(({ ts, operarioId, ...a }) => {
        const instante = new Date(ts);
        const dia = sanear(ts.length === 10 ? ts : Number.isFinite(instante.getTime()) ? DIA_OFICINA.format(instante) : null);
        // La hora parte el día en tramos de planteo y de revisión.
        const hora = ts.length > 10 && Number.isFinite(instante.getTime()) ? HORA_OFICINA.format(instante) : undefined;
        return dia ? [{ ...a, fecha: dia, ...(hora ? { hora, ms: instante.getTime() } : {}), por: operarioId ? nombres.get(operarioId) ?? operarioId : null }] : [];
      });
  } catch (e) {
    console.error("[recorrido] falló la lectura de acciones:", e);
  }
  let fichajes: FichajeRecorrido[] = [];
  try {
    const ajenas = new Set(otrasTareas);
    const propias = [...new Set([...clavesTarea, ...acciones.flatMap((a) => a.tareas.map((t) => t.ofId))])].filter((t) => !ajenas.has(t));
    const instante = (ts: string): Instante | null => {
      const d = new Date(ts);
      return Number.isFinite(d.getTime()) ? { fecha: DIA_OFICINA.format(d), hora: HORA_OFICINA.format(d), ms: d.getTime() } : null;
    };
    fichajes = leerFichajesRecorrido(propias).flatMap(({ ofId, rol, inicio, fin }) => {
      const desde = instante(inicio);
      return desde ? [{ of: ofId.split(":")[0], rol, desde, hasta: fin ? instante(fin) : null }] : [];
    });
  } catch (e) {
    console.error("[recorrido] falló la lectura de fichajes:", e);
  }
  if (!acciones.length && [creacion, tareas, entregas, avisos, comprometidas, solicitadas].every((r) => r === null)) {
    throw new Error("No se pudo leer el recorrido en RPS ni recuperar acciones del pedido");
  }

  let entrega: HechosRecorrido["entrega"] = null;
  if (entregas) {
    const lineas = new Map<string, NonNullable<HechosRecorrido["entrega"]>["lineas"][number]>();
    const albaranes = new Map<string, NonNullable<HechosRecorrido["entrega"]>["albaranes"][number]>();
    for (const f of entregas) {
      const id = String(f.linea);
      lineas.set(id, { id, of: f.of?.trim() || null, cantidad: Number(f.cantidad), pendiente: f.pendiente !== false && f.pendiente !== 0 });
      if (f.id == null) continue;
      const idAlbaran = String(f.id);
      const a = albaranes.get(idAlbaran) ?? { id: idAlbaran, codigo: f.codigo?.trim() || idAlbaran, fecha: fecha(f.fecha), lineas: [] };
      a.lineas.push({ id, cantidad: Number(f.cantidadAlbaran ?? 0) });
      albaranes.set(idAlbaran, a);
    }
    entrega = { lineas: [...lineas.values()], albaranes: [...albaranes.values()] };
  }

  const avisosPorLinea = new Map<string, { of: string | null; filas: FilaInstalacionOF[] }>();
  for (const f of avisos ?? []) {
    const cod = String(f.cod).trim();
    const linea = avisosPorLinea.get(cod) ?? { of: f.orden?.trim() || null, filas: [] };
    linea.filas.push({ ...f, cod, creado: fecha(f.creado) ? f.creado : null, cerrado: fecha(f.cerrado) ? f.cerrado : null });
    avisosPorLinea.set(cod, linea);
  }
  // El resumen de Belén elige el último aviso creado. Para el recorrido
  // prima el último cierre P9, porque es el hito de instalación de la línea.
  const filasInstalacion = [...avisosPorLinea.values()].flatMap(({ filas }) => {
    const ultimoCierre = filas.filter((f) => f.codEstado?.trim().toUpperCase() === "P9" && f.cerrado)
      .sort((a, b) => b.cerrado!.getTime() - a.cerrado!.getTime() || (b.codigo ?? "").localeCompare(a.codigo ?? ""))[0];
    return ultimoCierre ? [ultimoCierre] : filas;
  });
  const instalacion = [...instalacionPorOF(filasInstalacion)].map(([linea, estado]) => ({
    linea, of: avisosPorLinea.get(linea)?.of ?? null, aviso: estado.aviso,
  }));
  const comprometida = ultimaComprometida((comprometidas ?? []).map((c) => ({ ...c, fecha: fecha(c.fecha) }))).get(pedido) ?? null;
  return {
    pedido, fechaPedido, ofs, fabricacion, cierreOT, acciones, fichajes, entrega, instalacion,
    comprometida, solicitada: fecha(solicitadas?.[0]?.fecha ?? null),
  };
}

function recorridoMock(pedido: string, hoy: string): HechosRecorrido {
  const dia = (d: number) => desplazar(hoy, d);
  const of1 = "0234621";
  const of2 = "0234622";
  const accion = (d: number, hora: string, motivo: AccionRecorrido["motivo"], por: string, of?: string, observacion: string | null = null): AccionRecorrido => ({
    fecha: dia(d), hora, motivo, por, tareas: of ? [{ ofId: `${of}:05`, observacion }] : [],
  });
  const fichaje = (d: number, de: string, a: string, rol: FichajeRecorrido["rol"], of: string): FichajeRecorrido => ({
    of, rol, desde: { fecha: dia(d), hora: de }, hasta: { fecha: dia(d), hora: a },
  });
  return {
    pedido, fechaPedido: dia(-25),
    ofs: [{ of: of1, creada: dia(-25) }, { of: of2, creada: dia(-22) }],
    acciones: [
      accion(-22, "09:10", "empezar_planteo", "Iván", of1), accion(-22, "10:05", "empezar_planteo", "Adrián", of2),
      accion(-21, "12:40", "terminar_planteo", "Iván", of1), accion(-21, "13:15", "terminar_planteo", "Adrián", of2),
      accion(-20, "08:15", "devolver", "Jaime", of2, "Revisar las medidas"), accion(-20, "09:00", "aprobar", "Jaime", of1),
      accion(-19, "08:20", "retomar", "Adrián", of2), accion(-18, "11:05", "aprobar_corregida", "Adrián", of2),
      accion(-17, "09:30", "completar", "Iván"),
      accion(-6, "08:00", "recuperar_pedido", "Iván", of2), accion(-6, "08:30", "empezar_planteo", "Adrián", of2),
      accion(-5, "10:00", "terminar_planteo", "Adrián", of2), accion(-5, "12:10", "aprobar", "Jaime", of2),
      accion(-4, "09:00", "completar", "Iván"),
    ],
    fichajes: [
      fichaje(-22, "09:10", "11:00", "plantear", of1), fichaje(-21, "12:00", "12:40", "plantear", of1),
      fichaje(-22, "10:05", "12:00", "plantear", of2), fichaje(-21, "12:30", "13:15", "plantear", of2),
      fichaje(-20, "08:00", "08:15", "revisar", of2), fichaje(-20, "08:40", "09:00", "revisar", of1),
      fichaje(-18, "10:30", "11:05", "plantear", of2),
      fichaje(-6, "08:30", "09:10", "plantear", of2), fichaje(-5, "11:50", "12:10", "revisar", of2),
    ],
    cierreOT: null,
    fabricacion: [{ of: of1, fin: dia(-15), cerrada: true }, { of: of2, fin: dia(-2), cerrada: true }],
    entrega: {
      lineas: [
        { id: "1", of: of1, cantidad: 2, pendiente: false }, { id: "2", of: of2, cantidad: 1, pendiente: false },
      ],
      albaranes: [
        { id: "1", codigo: "A.001", fecha: dia(-14), lineas: [{ id: "1", cantidad: 1 }] },
        { id: "2", codigo: "A.002", fecha: dia(-10), lineas: [{ id: "1", cantidad: 1 }, { id: "2", cantidad: 1 }] },
        { id: "3", codigo: "A.003", fecha: dia(-1), lineas: [{ id: "2", cantidad: 1 }] },
      ],
    },
    instalacion: [{
      linea: "2", of: of2, aviso: { codigo: "P068228", codEstado: "P9", descripcion: null, creado: dia(-11), cerrado: dia(-8) },
    }],
    comprometida: dia(-11), solicitada: dia(-13),
  };
}
