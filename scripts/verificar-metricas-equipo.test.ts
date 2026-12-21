import { afterAll, expect, test } from "vitest";
import { calcularMetricasEquipo } from "../src/lib/metricas-equipo";
import { getPool } from "../src/lib/server/db";
import { leerFichajesEquipo, leerIncidenciasEquipo, leerPasesRpsEquipo } from "../src/lib/server/metricas-equipo-fuentes";

// Solo lectura. Opt-in:
// VALIDAR_RPS_EQUIPO=1 DATASOURCE=rps node --env-file=.env.local node_modules/vitest/vitest.mjs run scripts/verificar-metricas-equipo.test.ts
const ACTIVO = process.env.VALIDAR_RPS_EQUIPO === "1";
const TECNICOS = ["10", "120", "170", "187", "195", "181", "153"];
afterAll(async () => { if (ACTIVO) await (await getPool()).close(); });

test.runIf(ACTIVO)("cuadra con el Excel de Ángel", async () => {
  const dia = { desde: "2026-01-07", hasta: "2026-01-07" };
  const f = await leerFichajesEquipo(dia, TECNICOS);
  const de = (e: string) => f.find((x) => x.empleado === e)?.minutos;
  expect(de("10")).toBe(192);
  expect(de("120")).toBe(187);
  expect(de("170")).toBe(107);
  // Adrián estaba en el taller en enero: su Excel trae 438 min de soldar,
  // que no son de OT y no cuentan.
  expect(de("187") ?? 0).toBe(0);
  const pases = await leerPasesRpsEquipo({ desde: "2026-03-01", hasta: "2026-03-31" });
  expect(pases.length).toBeGreaterThan(150);
  expect(pases.filter((p) => p.empleado).length / pases.length).toBeGreaterThan(0.9);
  const inc = await leerIncidenciasEquipo({ desde: "2026-06-01", hasta: "2026-06-30" });
  expect(inc.length).toBeGreaterThan(0);
  expect(inc.every((i) => i.minutos >= 0 && i.familia)).toBe(true);
  console.log({ pases: pases.length, incidencias: inc.length, ejemplo: inc[0] });
}, 300_000);

test.runIf(ACTIVO)("en enero cuentan Lucía y Banesa y cuadran todas las OF distintas", async () => {
  const periodo = { desde: "2026-01-01", hasta: "2026-01-31" };
  const [fichajes, pases, incidencias] = await Promise.all([
    leerFichajesEquipo(periodo, TECNICOS),
    leerPasesRpsEquipo(periodo),
    leerIncidenciasEquipo(periodo),
  ]);
  const r = calcularMetricasEquipo({ fichajes, pases, incidencias, tecnicos: TECNICOS, periodo, agrupar: "mes" });
  for (const empleado of ["181", "153"]) {
    expect(r.tecnicos.find((t) => t.empleado === empleado)?.minutos).toBeGreaterThan(0);
  }
  const ordenes = new Set(pases.map((p) => p.orden));
  expect(ordenes.size).toBeGreaterThan(0);
  expect(r.tecnicos.reduce((n, t) => n + t.ofs, r.otros.ofs)).toBe(ordenes.size);
}, 300_000);
