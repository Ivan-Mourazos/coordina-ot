import sql from "mssql";
import { getPool } from "./db";
import { cacheConDisco } from "./cache-disco";
import { catalogo, cierresRps, ultimoBono, ventanaIncidencias } from "./metricas-fuentes";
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

const fichajesGuardados = cacheConDisco<FichajeDia[]>("metricas-equipo-fichajes", MEDIA_HORA);
const pasesGuardados = cacheConDisco<PaseEquipo[]>("metricas-equipo-pases", MEDIA_HORA);
const incidenciasGuardadas = cacheConDisco<IncidenciaEquipo[]>("metricas-equipo-incidencias-2", MEDIA_HORA);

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
      WITH ${cierresRps("ot")}
      SELECT CONVERT(date, c.fin) AS fecha, RTRIM(mo.CodManufacturingOrder) AS orden, ult.autor
      FROM Cierres c
      JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = c.IDManufacturingOrder
      ${ultimoBono("mo.IDManufacturingOrder", "ot")}
      WHERE c.fin >= @desde AND c.fin < DATEADD(day, 1, @hasta)`);
    return r.recordset.map((f) => ({ fecha: iso(f.fecha), orden: f.orden, empleado: f.autor?.trim() || null }));
  }, { clave, maxEdadMs: DIA });
}

/** Errores de planteamiento por orden y día de fichaje, con sus minutos,
 *  familia y subfamilia. El cierre y el autor del último bono sirven para
 *  fechar y atribuir la incidencia cuando faltan datos de Coordina. */
export async function leerIncidenciasEquipo(periodo: { desde: string; hasta: string }): Promise<IncidenciaEquipo[]> {
  if (process.env.DATASOURCE !== "rps") return [];
  const { desde, hasta } = ventanaIncidencias(periodo);
  if (desde > hasta) return [];
  const clave = `${periodo.desde}|${periodo.hasta}`;
  return incidenciasGuardadas(clave, async () => {
    const req = (await getPool()).request().input("desde", sql.Date, desde).input("hasta", sql.Date, hasta);
    const r = await req.query<{ fecha: Date; cierre: Date | null; orden: string; minutos: number; familia: string | null; subfamilia: string | null; autor: string | null }>(`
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
      ), ${cierresRps("ot", true)}
      SELECT inc.fecha, CONVERT(date, c.fin) AS cierre, RTRIM(mo.CodManufacturingOrder) AS orden, inc.minutos,
             RTRIM(pf.Description) AS familia, RTRIM(sf.Description) AS subfamilia, ult.autor
      FROM Inc inc
      JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = inc.IDManufacturingOrder AND mo.CodCompany = '001'
      LEFT JOIN Cierres c ON c.IDManufacturingOrder = inc.IDManufacturingOrder
      ${catalogo}
      ${ultimoBono("mo.IDManufacturingOrder", "ot")}`);
    return r.recordset.map((f) => ({
      fecha: iso(f.fecha), cierre: f.cierre ? iso(f.cierre) : null, orden: f.orden, minutos: Number(f.minutos) || 0,
      familia: f.familia?.replace(/\s*\(VENTAS\)\s*$/i, "").trim() || "Sin familia",
      subfamilia: f.subfamilia?.replace(/\s*\(VENTAS\)\s*$/i, "").trim() || null,
      empleado: f.autor?.trim() || null,
    }));
  }, { clave, maxEdadMs: DIA });
}
