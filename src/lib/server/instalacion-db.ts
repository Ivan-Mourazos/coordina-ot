import sql from "mssql";
import {
  ESTADO_DESCARTADO,
  ESTADO_INSTALADO,
  ESTADO_SIN_AVISO,
  estadoInstalacion,
  FORMAS_INSTALAR,
  type AvisoInstalacion,
  type EstadoInstalacion,
} from "../instalacion";
import type { FilaLista } from "../vista-belen-listas";
import { iso, texto } from "./rps-belen-comun";

// ─── ¿Está instalado? Lectura de RPS (Belén, 04/12/2026) ─────────────────────
// Solo lectura. Las reglas, en lib/instalacion.ts. Aquí, de dónde sale: cada
// línea del pedido apunta a su aviso de puesta en marcha (PM) en
// _ACOrderLineSL_PuestaMarcha —la misma tabla de la que sale la «Logística»
// de la OF—, y del aviso, su estado y su cierre.

const FORMAS_SQL = FORMAS_INSTALAR.map((f) => `'${f}'`).join(", ");

/** Columnas de un aviso PM `b` con su estado `st`. */
const COLUMNAS_AVISO = `b.MaintenanceWarningCode AS codigo, st.CodMaintenanceWarningStatus AS codEstado,
           CAST(st.Description AS varchar(100)) AS descripcion, b.EntryDate AS creado, b.ClosingDate AS cerrado`;

/** Los avisos PM de una línea (`pm.IDOrderLine`), como `b` y `st`. */
const JOIN_AVISO = `
      JOIN dbo.MANMaintenanceWarning b ON b.IDMaintenanceWarning = pm.IDMaintenanceWarning AND b.CodCompany = '001'
      JOIN dbo.MANMaintenenceWarningType d ON d.IDMaintenanceWarningType = b.IDMaintenanceWarningType
       AND d.CodMaintenanceWarningType = 'PM'
      JOIN dbo.MANMaintenanceWarningStatus st ON st.IDMaintenanceWarningStatus = b.IDMaintenanceWarningStatus`;

interface ColumnasAviso {
  codigo: string | null;
  codEstado: string | null;
  descripcion: string | null;
  creado: Date | null;
  cerrado: Date | null;
}

const aviso = (f: ColumnasAviso): AvisoInstalacion => ({
  codigo: (f.codigo ?? "").trim(),
  codEstado: (f.codEstado ?? "").trim(),
  descripcion: texto(f.descripcion),
  creado: iso(f.creado),
  cerrado: iso(f.cerrado),
});

// ─── En el pedido: la de cada OF ─────────────────────────────────────────────

/** Para leerPedidoBelen, detrás de su CTE `ofs` (cod, idLin): una fila por OF y
 *  aviso (sin aviso, una con el aviso a null). */
export const SQL_INSTALACION_OFS = `
      SELECT o.cod, CASE WHEN lc.IDFormaEntrega IN (${FORMAS_SQL}) THEN 1 ELSE 0 END AS instalar, a.*
      FROM ofs o
      LEFT JOIN dbo._FACOrderLineSL_Custom lc ON lc.IDOrderLine = o.idLin
      OUTER APPLY (
        SELECT ${COLUMNAS_AVISO}
        FROM dbo._ACOrderLineSL_PuestaMarcha pm ${JOIN_AVISO}
        WHERE pm.IDOrderLine = o.idLin) a`;

export type FilaInstalacionOF = { cod: string; instalar: number } & ColumnasAviso;

/** La instalación de cada OF que se instala (forma de instalar o con aviso). */
export function instalacionPorOF(filas: readonly FilaInstalacionOF[]): Map<string, EstadoInstalacion> {
  const porOF = new Map<string, { instalar: boolean; avisos: AvisoInstalacion[] }>();
  for (const f of filas) {
    const cod = f.cod.trim();
    const o = porOF.get(cod) ?? { instalar: false, avisos: [] };
    o.instalar ||= f.instalar === 1;
    if (f.codigo) o.avisos.push(aviso(f));
    porOF.set(cod, o);
  }
  const salida = new Map<string, EstadoInstalacion>();
  for (const [cod, o] of porOF) if (o.instalar || o.avisos.length) salida.set(cod, estadoInstalacion(o.avisos));
  return salida;
}

// ─── La lista «Instalaciones» ────────────────────────────────────────────────

/** Días que siguen en la lista los ya instalados. */
const DIAS_INSTALADOS = 60;

// Una fila por OF (Belén, 04/12/2026: «una OF está instalada y la otra no»):
// las líneas a instalar de pedidos AR del último año. Las líneas sin OF
// (mano de obra, material sin fabricar) solo si el pedido no tiene ninguna
// con OF: si no, repetirían lo de las OF. Salen las que aún no están
// instaladas y las instaladas en los últimos 60 días. «Sin aviso» y
// «Descartado» solo si queda algo por albaranar: las ya entregadas sin aviso
// no se pueden saber, y llenarían la lista. ~1,5 s (04/12/2026).
export async function listaInstalaciones(pool: sql.ConnectionPool, hoy = new Date()): Promise<FilaLista[]> {
  const r = await pool.request().query(`
    SET NOCOUNT ON;
    IF OBJECT_ID('tempdb..#lin') IS NOT NULL DROP TABLE #lin;
    SELECT l.IDOrderLine, l.IDOrder, o.CodOrder AS pedido, c.Description AS cliente,
           mo.CodManufacturingOrder AS [of],
           CASE WHEN l.DeliveredQuantity < l.Quantity AND l.PendingDelivery = 1 THEN 1 ELSE 0 END AS falta,
           l.ReceptionDemandDate AS solicitada
    INTO #lin
    FROM dbo.FACOrderSL o
    JOIN dbo.FACOrderLineSL l ON l.IDOrder = o.IDOrder
    JOIN dbo._FACOrderLineSL_Custom lc ON lc.IDOrderLine = l.IDOrderLine AND lc.IDFormaEntrega IN (${FORMAS_SQL})
    LEFT JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = l.IDManufacturingOrder
    LEFT JOIN dbo.FACCustomer c ON c.IDCustomer = o.IDCustomer
    WHERE o.CodCompany = '001' AND o.CodOrder LIKE 'AR%' AND o.OrderDate >= DATEADD(year, -1, GETDATE())
      AND l.Quantity > 0;
    SELECT * FROM #lin;
    SELECT pm.IDOrderLine, ${COLUMNAS_AVISO}
    FROM dbo._ACOrderLineSL_PuestaMarcha pm ${JOIN_AVISO}
    WHERE pm.IDOrderLine IN (SELECT IDOrderLine FROM #lin);
    DROP TABLE #lin;`);
  const sets = (r.recordsets ?? []) as unknown as [
    { IDOrderLine: string; IDOrder: string; pedido: string; cliente: string | null; of: string | null; falta: number; solicitada: Date | null }[]?,
    ({ IDOrderLine: string } & ColumnasAviso)[]?,
  ];
  const lineas = sets[0] ?? [];
  const porLinea = new Map<string, AvisoInstalacion[]>();
  for (const f of sets[1] ?? []) {
    const id = String(f.IDOrderLine);
    porLinea.set(id, [...(porLinea.get(id) ?? []), aviso(f)]);
  }
  const conOF = new Set(lineas.filter((l) => l.of).map((l) => String(l.IDOrder)));
  const desde = new Date(hoy.getTime() - DIAS_INSTALADOS * 86_400_000).toISOString().slice(0, 10);
  const filas: (FilaLista & { orden: number })[] = [];
  for (const l of lineas) {
    if (!l.of && conOF.has(String(l.IDOrder))) continue;
    const e = estadoInstalacion(porLinea.get(String(l.IDOrderLine)) ?? []);
    const falta = l.falta === 1;
    if (e.estado === ESTADO_INSTALADO && (e.instalado ?? "") < desde) continue;
    if ((e.estado === ESTADO_SIN_AVISO || e.estado === ESTADO_DESCARTADO) && !falta) continue;
    filas.push({
      clave: String(l.IDOrderLine),
      of: texto(l.of),
      pedido: l.pedido.trim(),
      cliente: texto(l.cliente),
      // En corto: el chip es estrecho y pasa el texto a minúsculas («tgm»).
      estado: e.corto,
      instalado: e.instalado,
      aviso: e.aviso?.codigo || null,
      avisoCreado: e.aviso?.creado ?? null,
      solicitada: falta ? iso(l.solicitada) : null,
      albaran: falta ? "Pendiente" : "Hecho",
      amarilla: e.tono === "error" ? 1 : null,
      // Primero lo que se torció, luego lo que falta y lo que no tiene aviso;
      // las instaladas, al final.
      orden: e.tono === "error" ? 0 : e.estado === ESTADO_INSTALADO ? 3 : e.aviso ? 1 : 2,
    });
  }
  filas.sort((a, b) =>
    a.orden - b.orden ||
    (a.orden === 3
      ? String(b.instalado ?? "").localeCompare(String(a.instalado ?? ""))
      : (a.solicitada === null ? 1 : 0) - (b.solicitada === null ? 1 : 0) || String(a.solicitada ?? "").localeCompare(String(b.solicitada ?? ""))) ||
    String(a.pedido).localeCompare(String(b.pedido)) ||
    String(a.of ?? "").localeCompare(String(b.of ?? "")));
  return filas.map((f) => {
    const { orden, ...fila } = f;
    void orden;
    return fila;
  });
}
