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
// Solo lectura. Las reglas, en lib/instalacion.ts. Aquí, de dónde sale: los
// avisos de tipo PM del pedido —colgados de él (IDPedidoVenta) o de su
// oportunidad, como las fotos de la instalación (server/fotos-visita.ts)— y
// su estado. Los pedidos, de #ped (IDOrder), que prepara quien llama.

const FORMAS_SQL = FORMAS_INSTALAR.map((f) => `'${f}'`).join(", ");

/** Los avisos PM de los pedidos de #ped. */
const AVISOS_PM = `
    SELECT x.IDOrder, b.MaintenanceWarningCode AS codigo, st.CodMaintenanceWarningStatus AS codEstado,
           CAST(st.Description AS varchar(100)) AS descripcion, b.EntryDate AS creado, b.ClosingDate AS cerrado
    FROM (
      SELECT c.IDPedidoVenta AS IDOrder, c.IDMaintenanceWarning
      FROM dbo._MANMaintenanceWarning_Custom c
      WHERE c.IDPedidoVenta IN (SELECT IDOrder FROM #ped)
      UNION
      SELECT op.IDOrder, c.IDMaintenanceWarning
      FROM dbo.FACOportunitySL op
      JOIN dbo._MANMaintenanceWarning_Custom c ON c.IDOportunidad = op.IDOportunity
      WHERE c.IDPedidoVenta IS NULL AND op.IDOrder IN (SELECT IDOrder FROM #ped)
    ) x
    JOIN dbo.MANMaintenanceWarning b ON b.IDMaintenanceWarning = x.IDMaintenanceWarning
    JOIN dbo.MANMaintenenceWarningType d ON d.IDMaintenanceWarningType = b.IDMaintenanceWarningType
     AND d.CodMaintenanceWarningType = 'PM'
    JOIN dbo.MANMaintenanceWarningStatus st ON st.IDMaintenanceWarningStatus = b.IDMaintenanceWarningStatus
    WHERE b.CodCompany = '001'`;

interface FilaAviso {
  IDOrder: string;
  codigo: string | null;
  codEstado: string | null;
  descripcion: string | null;
  creado: Date | null;
  cerrado: Date | null;
}

const aviso = (f: FilaAviso): AvisoInstalacion => ({
  codigo: (f.codigo ?? "").trim(),
  codEstado: (f.codEstado ?? "").trim(),
  descripcion: texto(f.descripcion),
  creado: iso(f.creado),
  cerrado: iso(f.cerrado),
});

/** La instalación de un pedido, para su cabecera. undefined si no va a
 *  instalar (ninguna línea con forma de instalar ni aviso PM). */
export async function leerInstalacionPedido(pool: sql.ConnectionPool, pedido: string): Promise<EstadoInstalacion | undefined> {
  const r = await pool.request().input("pedido", sql.VarChar(25), pedido).query(`
    SET NOCOUNT ON;
    IF OBJECT_ID('tempdb..#ped') IS NOT NULL DROP TABLE #ped;
    SELECT IDOrder INTO #ped FROM dbo.FACOrderSL WHERE CodCompany = '001' AND CodOrder = @pedido;
    SELECT CASE WHEN EXISTS (
      SELECT 1 FROM dbo.FACOrderLineSL l
      JOIN dbo._FACOrderLineSL_Custom lc ON lc.IDOrderLine = l.IDOrderLine AND lc.IDFormaEntrega IN (${FORMAS_SQL})
      WHERE l.IDOrder IN (SELECT IDOrder FROM #ped)) THEN 1 ELSE 0 END AS instalar;
    ${AVISOS_PM};
    DROP TABLE #ped;`);
  const sets = (r.recordsets ?? []) as unknown as [{ instalar: number }[]?, FilaAviso[]?];
  const avisos = (sets[1] ?? []).map(aviso);
  if (!sets[0]?.[0]?.instalar && !avisos.length) return undefined;
  return estadoInstalacion(avisos);
}

/** Días que siguen en la lista los ya instalados. */
const DIAS_INSTALADOS = 60;

// La lista «Instalaciones»: pedidos AR del último año con alguna línea a
// instalar, uno por fila. Salen los que aún no están instalados y los
// instalados en los últimos 60 días. «Sin aviso» y «Descartado» solo si queda
// algo por albaranar: los ya entregados sin aviso (casi todos de «instalación
// sin compra») no se pueden saber, y llenarían la lista. ~1 s (04/12/2026).
export async function listaInstalaciones(pool: sql.ConnectionPool, hoy = new Date()): Promise<FilaLista[]> {
  const r = await pool.request().query(`
    SET NOCOUNT ON;
    IF OBJECT_ID('tempdb..#ped') IS NOT NULL DROP TABLE #ped;
    SELECT l.IDOrder,
           MAX(CASE WHEN l.DeliveredQuantity < l.Quantity AND l.PendingDelivery = 1 THEN 1 ELSE 0 END) AS falta,
           MIN(CASE WHEN l.DeliveredQuantity < l.Quantity AND l.PendingDelivery = 1 AND YEAR(l.ReceptionDemandDate) > 1970
                    THEN l.ReceptionDemandDate END) AS solicitada
    INTO #ped
    FROM dbo.FACOrderSL o
    JOIN dbo.FACOrderLineSL l ON l.IDOrder = o.IDOrder
    JOIN dbo._FACOrderLineSL_Custom lc ON lc.IDOrderLine = l.IDOrderLine AND lc.IDFormaEntrega IN (${FORMAS_SQL})
    WHERE o.CodCompany = '001' AND o.CodOrder LIKE 'AR%' AND o.OrderDate >= DATEADD(year, -1, GETDATE())
      AND l.Quantity > 0
    GROUP BY l.IDOrder;
    SELECT p.IDOrder, o.CodOrder AS pedido, c.Description AS cliente, p.falta, p.solicitada
    FROM #ped p
    JOIN dbo.FACOrderSL o ON o.IDOrder = p.IDOrder
    LEFT JOIN dbo.FACCustomer c ON c.IDCustomer = o.IDCustomer;
    ${AVISOS_PM};
    DROP TABLE #ped;`);
  const sets = (r.recordsets ?? []) as unknown as [
    { IDOrder: string; pedido: string; cliente: string | null; falta: number; solicitada: Date | null }[]?,
    FilaAviso[]?,
  ];
  const pedidos = sets[0] ?? [];
  const avisos = sets[1] ?? [];
  const porPedido = new Map<string, AvisoInstalacion[]>();
  for (const f of avisos) {
    const id = String(f.IDOrder);
    porPedido.set(id, [...(porPedido.get(id) ?? []), aviso(f)]);
  }
  const desde = new Date(hoy.getTime() - DIAS_INSTALADOS * 86_400_000).toISOString().slice(0, 10);
  const filas: (FilaLista & { orden: number })[] = [];
  for (const p of pedidos) {
    const e = estadoInstalacion(porPedido.get(String(p.IDOrder)) ?? []);
    const falta = p.falta === 1;
    if (e.estado === ESTADO_INSTALADO && (e.instalado ?? "") < desde) continue;
    if ((e.estado === ESTADO_SIN_AVISO || e.estado === ESTADO_DESCARTADO) && !falta) continue;
    filas.push({
      clave: String(p.IDOrder),
      of: null,
      pedido: p.pedido.trim(),
      cliente: texto(p.cliente),
      // En corto: el chip es estrecho y pasa el texto a minúsculas («tgm»).
      estado: e.corto,
      instalado: e.instalado,
      aviso: e.aviso?.codigo || null,
      avisoCreado: e.aviso?.creado ?? null,
      solicitada: iso(p.solicitada),
      albaran: falta ? "Pendiente" : "Hecho",
      amarilla: e.tono === "error" ? 1 : null,
      // Primero lo que se torció, luego lo que falta y lo que no tiene aviso;
      // los instalados, al final.
      orden: e.tono === "error" ? 0 : e.estado === ESTADO_INSTALADO ? 3 : e.aviso ? 1 : 2,
    });
  }
  filas.sort((a, b) =>
    a.orden - b.orden ||
    (a.orden === 3
      ? String(b.instalado ?? "").localeCompare(String(a.instalado ?? ""))
      : (a.solicitada === null ? 1 : 0) - (b.solicitada === null ? 1 : 0) || String(a.solicitada ?? "").localeCompare(String(b.solicitada ?? ""))) ||
    String(a.pedido).localeCompare(String(b.pedido)));
  return filas.map((f) => {
    const { orden, ...fila } = f;
    void orden;
    return fila;
  });
}

