import sql from "mssql";
import { getPool } from "./db";
import { cacheConDisco } from "./cache-disco";
import { catalogo } from "./metricas-fuentes";
import { SECCIONES, recursosSql } from "../secciones";
import { COORDINA_EN_USO } from "../metricas-personales";
import { sumarDias } from "../fechas";
import type { FichajeDia, IncidenciaEquipo, PaseEquipo } from "../metricas-equipo";

// ─── RPS para Métricas del equipo ────────────────────────────────────────────
// Ver docs/superpowers/specs/2026-12-17-metricas-equipo-design.md.
// Minutos: ver MINUTOS. Alberto el 07/01/2026 da 192 min, como el Excel de Ángel.

const MEDIA_HORA = 30 * 60_000;
const DIA = 24 * 3_600_000;
// ExecutionTime, en minutos en las dos unidades (TimeUnit 1 y 2 coinciden de
// media con el reloj, comprobado el 17/12/2026): es lo que da el Excel de
// Ángel (Alberto, 07/01/2026: 192 min). Pero algunos bonos lo traen en
// SEGUNDOS (uno de «47 h» que eran 47 min, 15/05/2026): si pasa del doble de
// lo que marca el reloj (StartHour/EndHour, en segundos), manda el reloj.
const RELOJ = "(i.EndHour - i.StartHour) / 60.0";
const MINUTOS = `CASE WHEN i.EndHour > i.StartHour AND i.ExecutionTime > 2 * ${RELOJ} + 1 THEN ${RELOJ} ELSE i.ExecutionTime END`;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const recursosOt = () => recursosSql(SECCIONES.ot);
/** Quien fichó el último bono no improductivo de OT en la orden: el que la
 *  cierra. OLANET no guarda quién cerró las de OT (comprobado el 17/12/2026). */
const ultimoBonoOt = (idOrden: string) => `
  OUTER APPLY (SELECT TOP 1 RTRIM(e2.CodEmployee) AS autor
    FROM dbo.CPRMOTask t2
    JOIN dbo.CPRMOResourceMachine rm ON rm.IDMOTask = t2.IDMOTask AND rm.CodMOResourceMachine IN (${recursosOt()})
    JOIN dbo.CPRImputationMO i2 ON i2.IDMOTask = t2.IDMOTask AND i2.CodCompany = '001' AND i2.Unproductive = 0 AND i2.ResourceType = 1
    JOIN dbo.GENEmployee e2 ON e2.IDEmployee = i2.IDEmployeeMachineTool
    WHERE t2.IDManufacturingOrder = ${idOrden}
    ORDER BY i2.ImputationDate DESC, i2.EndHour DESC) ult`;

const fichajesGuardados = cacheConDisco<FichajeDia[]>("metricas-equipo-fichajes", MEDIA_HORA);
const pasesGuardados = cacheConDisco<PaseEquipo[]>("metricas-equipo-pases", MEDIA_HORA);
const incidenciasGuardadas = cacheConDisco<IncidenciaEquipo[]>("metricas-equipo-incidencias", MEDIA_HORA);

export async function leerFichajesEquipo(periodo: { desde: string; hasta: string }, empleados: readonly string[]): Promise<FichajeDia[]> {
  if (process.env.DATASOURCE !== "rps" || !empleados.length) return [];
  const clave = `${periodo.desde}|${periodo.hasta}|${[...empleados].sort().join(",")}`;
  return fichajesGuardados(clave, async () => {
    const req = (await getPool()).request().input("desde", sql.Date, periodo.desde).input("hasta", sql.Date, periodo.hasta);
    const marcas = empleados.map((e, j) => { req.input(`e${j}`, sql.VarChar(20), e); return `@e${j}`; });
    const r = await req.query<{ fecha: Date; empleado: string; minutos: number }>(`
      SELECT CONVERT(date, i.ImputationDate) AS fecha, RTRIM(e.CodEmployee) AS empleado, SUM(${MINUTOS}) AS minutos
      FROM dbo.CPRImputationMO i
      JOIN dbo.GENEmployee e ON e.IDEmployee = i.IDEmployeeMachineTool
      WHERE i.CodCompany = '001' AND i.Unproductive = 0 AND i.ResourceType = 1
        AND e.CodEmployee IN (${marcas.join(",")})
        AND i.ImputationDate >= @desde AND i.ImputationDate < DATEADD(day, 1, @hasta)
        -- Solo tareas de OT: el Excel de cada técnico trae TODO lo que fichó, y
        -- en enero de 2026 Adrián estuvo soldando en el taller (132 h y ninguna
        -- OF planteada). Eso no es tiempo de Oficina Técnica.
        AND EXISTS (SELECT 1 FROM dbo.CPRMOResourceMachine rm
          WHERE rm.IDMOTask = i.IDMOTask AND rm.CodMOResourceMachine IN (${recursosOt()}))
      GROUP BY CONVERT(date, i.ImputationDate), e.CodEmployee`);
    return r.recordset.map((f) => ({ fecha: iso(f.fecha), empleado: f.empleado, minutos: Number(f.minutos) || 0 }));
  }, { clave, maxEdadMs: DIA });
}

/** Las OF que OT cerró en RPS antes de Coordina. Mismo criterio de cierre que
 *  `leerPasesRps` (metricas-fuentes.ts): fase finalizada en OLANET,
 *  RealEndDate o, sin ninguno, el último fichaje. Autor: el último bono. */
export async function leerPasesRpsEquipo(periodo: { desde: string; hasta: string }): Promise<PaseEquipo[]> {
  if (process.env.DATASOURCE !== "rps" || periodo.desde >= COORDINA_EN_USO) return [];
  const hasta = periodo.hasta < COORDINA_EN_USO ? periodo.hasta : sumarDias(COORDINA_EN_USO, -1);
  const clave = `${periodo.desde}|${hasta}`;
  return pasesGuardados(clave, async () => {
    const req = (await getPool()).request().input("desde", sql.Date, periodo.desde).input("hasta", sql.Date, hasta);
    const r = await req.query<{ fecha: Date; orden: string; autor: string | null }>(`
      WITH Recursos AS (
        SELECT DISTINCT IDMOTask FROM dbo.CPRMOResourceMachine WHERE CodMOResourceMachine IN (${recursosOt()})
      ), FinFase AS (
        SELECT orden, fase, MAX(fecha_cambio) AS fin FROM dbo.tgm_estadosof_olanet WHERE idestadoof = 3 GROUP BY orden, fase
      ), Tareas AS (
        SELECT t.IDMOTask, t.IDManufacturingOrder,
               COALESCE(f.fin, CASE WHEN t.RealEndDate > '2000-01-01' THEN t.RealEndDate END) AS cierre
        FROM dbo.CPRMOTask t
        JOIN Recursos r ON r.IDMOTask = t.IDMOTask
        JOIN dbo.CPRManufacturingOrder m ON m.IDManufacturingOrder = t.IDManufacturingOrder AND m.CodCompany = '001'
        LEFT JOIN FinFase f ON f.orden = m.CodManufacturingOrder AND f.fase = t.CodMOTask
        WHERE COALESCE(t.Description, '') NOT LIKE 'PLANTEAR EN TALLER%'
      ), Fichado AS (
        SELECT i.IDMOTask, MAX(i.ImputationDate) AS ultimo
        FROM dbo.CPRImputationMO i JOIN Tareas ta ON ta.IDMOTask = i.IDMOTask AND ta.cierre IS NULL
        WHERE i.CodCompany = '001' AND i.Unproductive = 0 AND i.ResourceType = 1 AND i.ImputationDate >= @desde
        GROUP BY i.IDMOTask
      ), Cierres AS (
        SELECT ta.IDManufacturingOrder, MAX(COALESCE(ta.cierre, fi.ultimo)) AS fin
        FROM Tareas ta LEFT JOIN Fichado fi ON fi.IDMOTask = ta.IDMOTask
        GROUP BY ta.IDManufacturingOrder
      )
      SELECT CONVERT(date, c.fin) AS fecha, RTRIM(mo.CodManufacturingOrder) AS orden, ult.autor
      FROM Cierres c
      JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = c.IDManufacturingOrder
      ${ultimoBonoOt("mo.IDManufacturingOrder")}
      WHERE c.fin >= @desde AND c.fin < DATEADD(day, 1, @hasta)`);
    return r.recordset.map((f) => ({ fecha: iso(f.fecha), orden: f.orden, empleado: f.autor?.trim() || null }));
  }, { clave, maxEdadMs: DIA });
}

/** Errores de planteamiento: una fila por orden y día, con los minutos que
 *  perdió el taller, la familia y la subfamilia de RPS, y el autor por el
 *  último bono de OT (la ruta lo cambia por el de Coordina si lo hay). */
export async function leerIncidenciasEquipo(periodo: { desde: string; hasta: string }): Promise<IncidenciaEquipo[]> {
  if (process.env.DATASOURCE !== "rps") return [];
  const clave = `${periodo.desde}|${periodo.hasta}`;
  return incidenciasGuardadas(clave, async () => {
    const req = (await getPool()).request().input("desde", sql.Date, periodo.desde).input("hasta", sql.Date, periodo.hasta);
    const r = await req.query<{ fecha: Date; orden: string; minutos: number; familia: string | null; subfamilia: string | null; autor: string | null }>(`
      WITH Inc AS (
        SELECT CONVERT(date, i.ImputationDate) AS fecha, i.IDManufacturingOrder, SUM(${MINUTOS}) AS minutos
        FROM dbo.CPRImputationMO i
        JOIN dbo.CPRUnproductiveType unpr ON unpr.IDUnproductiveType = i.IDUnproductiveType
        -- ResourceType 1 = la persona: RPS apunta el mismo bono también a la
        -- máquina, y sin esto los minutos salían el doble (17/12/2026).
        WHERE i.CodCompany = '001' AND i.Unproductive = 1 AND i.ResourceType = 1
          AND unpr.Description LIKE '%ERROR EN PLANTEAMIENTO%'
          AND i.ImputationDate >= @desde AND i.ImputationDate < DATEADD(day, 1, @hasta)
        GROUP BY CONVERT(date, i.ImputationDate), i.IDManufacturingOrder
      )
      SELECT inc.fecha, RTRIM(mo.CodManufacturingOrder) AS orden, inc.minutos,
             RTRIM(pf.Description) AS familia, RTRIM(sf.Description) AS subfamilia, ult.autor
      FROM Inc inc
      JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = inc.IDManufacturingOrder AND mo.CodCompany = '001'
      ${catalogo}
      ${ultimoBonoOt("mo.IDManufacturingOrder")}`);
    return r.recordset.map((f) => ({
      fecha: iso(f.fecha), orden: f.orden, minutos: Number(f.minutos) || 0,
      familia: f.familia?.replace(/\s*\(VENTAS\)\s*$/i, "").trim() || "Sin familia",
      subfamilia: f.subfamilia?.replace(/\s*\(VENTAS\)\s*$/i, "").trim() || null,
      empleado: f.autor?.trim() || null,
    }));
  }, { clave, maxEdadMs: DIA });
}
