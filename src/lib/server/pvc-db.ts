import sql from "mssql";
import { getPool } from "./db";
import { esPedidoDePvc, type FuentesMaterial } from "../planteamiento";

// ─── ¿Es de PVC? Lo que dice RPS de las OF del pedido ────────────────────────
// Solo lectura. La regla está en planteamiento.ts (esPedidoDePvc); aquí solo se
// traen las lonas asignadas, la ruta y la línea de venta de cada OF. El código
// va TIPADO (varchar, como la columna): sin tipo, SQL Server no usa el índice.

interface Fila {
  of: string;
  linea: string | null;
  tarea: string | null;
}

export type MaterialRps = Omit<FuentesMaterial, "pdfs">;

const SIN_DATOS: MaterialRps = { lonas: [], ofs: [] };

/** Lo que RPS sabe del material del pedido. Si RPS no responde, nada: decide
 *  el PDF y, si tampoco, la norma del sufijo (-10 en adelante). Pasar el
 *  pedido no puede depender de esto. */
export async function materialDeRps(pedido: string): Promise<MaterialRps> {
  if (process.env.DATASOURCE !== "rps") return SIN_DATOS;
  try {
    const pool = await getPool();
    const [rutas, lonas] = await Promise.all([
      pool.request().input("pedido", sql.VarChar(25), pedido).query<Fila>(`
        SELECT mo.CodManufacturingOrder AS [of], CAST(lin.Comment AS varchar(4000)) AS linea,
               CAST(t.Description AS varchar(300)) AS tarea
        FROM dbo.FACOrderSL p
        JOIN dbo.FACOrderLineSL lin ON lin.IDOrder = p.IDOrder
        JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = lin.IDManufacturingOrder
        LEFT JOIN dbo.CPRMOTask t ON t.IDManufacturingOrder = mo.IDManufacturingOrder
        WHERE p.CodCompany = '001' AND p.CodOrder = @pedido`),
      // Las mismas lonas que mira la comprobación del stock (`ofsConLona`).
      pool.request().input("pedido", sql.VarChar(25), pedido).query<{ lona: string }>(`
        SELECT DISTINCT RTRIM(a.CodArticle) + ' ' + CAST(a.Description AS varchar(200)) AS lona
        FROM dbo.FACOrderSL p
        JOIN dbo.FACOrderLineSL lin ON lin.IDOrder = p.IDOrder
        JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = lin.IDManufacturingOrder
        JOIN dbo.CPRMOTask t ON t.IDManufacturingOrder = mo.IDManufacturingOrder AND t.CodCompany = mo.CodCompany
        JOIN dbo.CPRMOMaterial m ON m.IDMOTask = t.IDMOTask AND m.CodCompany = t.CodCompany
        JOIN dbo.STKArticle a ON a.IDArticle = m.IDArticle AND a.CodCompany = m.CodCompany
        JOIN dbo.GENProductFamily pf ON pf.IDProductFamily = a.IDProductFamily AND pf.CodCompany = a.CodCompany
        WHERE p.CodCompany = '001' AND p.CodOrder = @pedido AND pf.Description = 'LONA'`),
    ]);
    const porOf = new Map<string, { tareas: string[]; linea: string | null }>();
    for (const f of rutas.recordset) {
      const of = porOf.get(f.of) ?? { tareas: [], linea: f.linea };
      if (f.tarea) of.tareas.push(f.tarea);
      porOf.set(f.of, of);
    }
    return { lonas: lonas.recordset.map((f) => f.lona), ofs: [...porOf.values()] };
  } catch (e) {
    console.warn(`[planteamiento] no se pudo saber el material de ${pedido} en RPS:`, (e as Error).message);
    return SIN_DATOS;
  }
}

/** true si el pedido es de PVC y su planteamiento va adjunto (ver
 *  `esPedidoDePvc`). `pdfs`: el texto de sus planteamientos. */
export async function pedidoEsDePvc(pedido: string, pdfs: readonly string[] = []): Promise<boolean> {
  return esPedidoDePvc({ ...(await materialDeRps(pedido)), pdfs });
}
