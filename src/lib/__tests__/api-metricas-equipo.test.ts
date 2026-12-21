import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import sql from "mssql";
import type { RespuestaMetricasEquipo } from "../metricas-equipo";
import { recursosSql, SECCIONES } from "../secciones";

const f = vi.hoisted(() => ({ fichajes: vi.fn(), pases: vi.fn(), incidencias: vi.fn(), movimientos: vi.fn(), login: true, roles: ["supervisor"] as string[], id: "angel" }));
vi.mock("../server/metricas-equipo-fuentes", () => ({ leerFichajesEquipo: f.fichajes, leerPasesRpsEquipo: f.pases, leerIncidenciasEquipo: f.incidencias }));
vi.mock("../server/estado-db", () => ({ leerMovimientosMetricas: f.movimientos }));
const fuente = vi.hoisted(() => ({ entradaCache: vi.fn(), input: vi.fn(), query: vi.fn() }));
vi.mock("../server/db", () => ({
  getPool: async () => ({ request: () => ({ input: fuente.input, query: fuente.query }) }),
}));
vi.mock("../server/cache-disco", () => ({
  cacheConDisco: (nombre: string) => (clave: string, consultar: () => Promise<unknown>, disco: { clave: string }) => {
    fuente.entradaCache(nombre, clave, disco.clave);
    return consultar();
  },
}));
vi.mock("../server/sesion", () => ({
  loginActivo: () => f.login,
  soloConSesion: () => null,
  exigir: (_req: Request, rol?: string) => (rol && !f.roles.includes(rol) ? NextResponse.json({ error: "no" }, { status: 403 }) : { id: f.id, roles: f.roles }),
}));
import { GET } from "@/app/api/metricas-equipo/route";

beforeEach(() => {
  vi.clearAllMocks();
  f.login = true;
  f.roles = ["supervisor"];
  f.id = "angel";
  f.fichajes.mockResolvedValue([{ fecha: "2026-09-02", empleado: "120", minutos: 200 }]);
  f.pases.mockResolvedValue([]);
  f.incidencias.mockResolvedValue([{ fecha: "2026-09-03", cierre: null, orden: "0230001", minutos: 30, familia: "TOLDO FACHADA", subfamilia: null, empleado: "10" }]);
  f.movimientos.mockReturnValue([
    { at: "2026-09-01T08:00:00Z", motivo: "terminar_planteo", ofId: "0230001:5", operarioId: "jaime", observacion: null },
    { at: "2026-09-02T09:00:00Z", motivo: "aprobar", ofId: "0230001:5", operarioId: "tamara", observacion: null },
  ]);
});
afterEach(() => vi.unstubAllEnvs());

const pedir = (q: string) => GET(new Request(`http://localhost/api/metricas-equipo?${q}`));

describe("/api/metricas-equipo", () => {
  it("403 a quien no es supervisor", async () => {
    f.roles = ["tecnico"];
    expect((await pedir("desde=2026-09-01&hasta=2026-09-30")).status).toBe(403);
  });

  it("403 a un supervisor que no es Ángel ni Iván", async () => {
    f.id = "cris";
    expect((await pedir("desde=2026-09-01&hasta=2026-09-30")).status).toBe(403);
  });

  it("400 con fechas malas", async () => {
    expect((await pedir("desde=ayer&hasta=2026-09-30")).status).toBe(400);
    expect((await pedir("desde=2026-10-01&hasta=2026-09-30")).status).toBe(400);
    expect((await pedir("desde=2026-02-30&hasta=2026-03-05")).status).toBe(400);
    expect((await pedir("desde=2026-02-01&hasta=2026-02-29")).status).toBe(400);
    expect(f.fichajes).not.toHaveBeenCalled();
  });

  it("atribuye al autor de Coordina y la incidencia también", async () => {
    const r = await pedir("desde=2026-09-01&hasta=2026-09-30&agrupar=mes");
    expect(r.status).toBe(200);
    const d: RespuestaMetricasEquipo = await r.json();
    const jaime = d.metricas.tecnicos.find((t) => t.empleado === "120");
    expect(jaime).toMatchObject({ minutos: 200, ofs: 1, incidencias: 1, pctIncidencias: 100 });
    expect(d.metricas.general.map((p) => p.clave)).toEqual(["2026-09"]);
  });

  it("incluye a las técnicas históricas y usa los nombres cortos de Coordina", async () => {
    f.fichajes.mockResolvedValue([
      { fecha: "2026-01-07", empleado: "181", minutos: 100 },
      { fecha: "2026-01-07", empleado: "153", minutos: 120 },
    ]);
    f.pases.mockResolvedValue([{ fecha: "2026-01-07", orden: "0230001", empleado: "181" }]);
    f.movimientos.mockReturnValue([]);
    const r = await pedir("desde=2026-01-01&hasta=2026-01-31");
    expect(r.status).toBe(200);
    const d: RespuestaMetricasEquipo = await r.json();
    expect(d.tecnicos).toEqual(expect.arrayContaining([
      { empleado: "187", operarioId: "adrian", nombre: "Adrián", activo: true },
      { empleado: "195", operarioId: "ivan", nombre: "Iván", activo: true },
      { empleado: "181", operarioId: null, nombre: "Lucía", activo: false },
      { empleado: "153", operarioId: null, nombre: "Banesa", activo: false },
    ]));
    expect(d.tecnicos.map((t) => t.operarioId)).not.toContain("angel");
    expect(f.fichajes).toHaveBeenCalledWith({ desde: "2026-01-01", hasta: "2026-01-31" }, ["10", "120", "170", "187", "195", "181", "153"]);
    expect(d.metricas.total).toMatchObject({ minutos: 220, ofs: 1 });
    expect(d.metricas.tecnicos.find((t) => t.empleado === "181")).toMatchObject({ minutos: 100, ofs: 1 });
    expect(d.metricas.tecnicos.find((t) => t.empleado === "153")).toMatchObject({ minutos: 120 });
  });

  it("usa todo el histórico y sustituye los cierres de RPS solo si hubo aprobación", async () => {
    f.pases.mockResolvedValue([
      { fecha: "2026-08-20", orden: "0230001", empleado: "10" },
      { fecha: "2026-08-21", orden: "0230002", empleado: "10" },
    ]);
    f.movimientos.mockReturnValue([
      { at: "2026-08-20T08:00:00Z", motivo: "terminar_planteo", ofId: "0230001:5", operarioId: "jaime" },
      { at: "2026-08-21T08:00:00Z", motivo: "terminar_planteo", ofId: "0230002:5", operarioId: "jaime" },
      { at: "2026-09-02T09:00:00Z", motivo: "aprobar", ofId: "0230002:5", operarioId: "tamara" },
    ]);
    const agosto: RespuestaMetricasEquipo = await (await pedir("desde=2026-08-01&hasta=2026-08-31")).json();
    const septiembre: RespuestaMetricasEquipo = await (await pedir("desde=2026-09-01&hasta=2026-09-30")).json();
    const ambos: RespuestaMetricasEquipo = await (await pedir("desde=2026-08-01&hasta=2026-09-30")).json();
    expect(f.movimientos).toHaveBeenCalledTimes(3);
    expect(f.movimientos).toHaveBeenNthCalledWith(1, undefined, undefined, "ot");
    expect(agosto.metricas.general.filter((p) => p.ofs).map((p) => p.clave)).toEqual(["2026-08-20"]);
    expect(septiembre.metricas.general.filter((p) => p.ofs).map((p) => p.clave)).toEqual(["2026-09-02"]);
    expect(ambos.metricas.total.ofs).toBe(2);
  });

  it("devuelve solo las incidencias del periodo con el empleado resuelto", async () => {
    f.incidencias.mockResolvedValue([
      { fecha: "2026-10-01", cierre: null, orden: "0230001", minutos: 30, familia: "TOLDO FACHADA", subfamilia: null, empleado: "10" },
      { fecha: "2026-09-03", cierre: "2026-10-02", orden: "0230002", minutos: 12, familia: "TOLDO FACHADA", subfamilia: null, empleado: "10" },
    ]);
    const d: RespuestaMetricasEquipo = await (await pedir("desde=2026-09-01&hasta=2026-09-30")).json();
    expect(d.metricas.incidencias).toEqual([
      { fecha: "2026-09-02", cierre: null, orden: "0230001", minutos: 30, familia: "TOLDO FACHADA", subfamilia: null, empleado: "120" },
    ]);
  });

  it("503 si RPS no contesta", async () => {
    f.fichajes.mockRejectedValue(new Error("timeout"));
    expect((await pedir("desde=2026-09-01&hasta=2026-09-30")).status).toBe(503);
  });
});

describe("fuentes RPS de métricas del equipo", () => {
  const cargarFuentes = () => vi.importActual<typeof import("../server/metricas-equipo-fuentes")>("../server/metricas-equipo-fuentes");

  beforeEach(() => {
    vi.stubEnv("DATASOURCE", "rps");
    fuente.input.mockReturnValue({ input: fuente.input, query: fuente.query });
    fuente.query.mockResolvedValue({ recordset: [] });
  });

  it("la clave de disco incluye el fin del periodo y los empleados igual que en memoria", async () => {
    const { leerFichajesEquipo, leerPasesRpsEquipo, leerIncidenciasEquipo } = await cargarFuentes();
    for (const hasta of ["2026-01-10", "2026-01-31"]) {
      const periodo = { desde: "2026-01-01", hasta };
      const clave = `2026-01-01|${hasta}`;
      await leerFichajesEquipo(periodo, ["181", "10"]);
      await leerPasesRpsEquipo(periodo);
      await leerIncidenciasEquipo(periodo);
      expect(fuente.entradaCache).toHaveBeenCalledWith("metricas-equipo-fichajes", `${clave}|10,181`, `${clave}|10,181`);
      expect(fuente.entradaCache).toHaveBeenCalledWith("metricas-equipo-pases", clave, clave);
      expect(fuente.entradaCache).toHaveBeenCalledWith("metricas-equipo-incidencias-2", clave, clave);
    }
    await leerFichajesEquipo({ desde: "2026-01-01", hasta: "2026-01-31" }, ["10"]);
    expect(fuente.entradaCache).toHaveBeenLastCalledWith("metricas-equipo-fichajes", "2026-01-01|2026-01-31|10", "2026-01-01|2026-01-31|10");
  });

  it("usa la fase exacta, filtra fichajes de personas y tipa los códigos como varchar", async () => {
    const { leerFichajesEquipo, leerPasesRpsEquipo, leerIncidenciasEquipo } = await cargarFuentes();
    const periodo = { desde: "2026-01-01", hasta: "2026-01-31" };
    await leerPasesRpsEquipo(periodo);
    const consulta = fuente.query.mock.lastCall?.[0] as string;
    expect(consulta).toMatch(/f\.orden = m\.CodManufacturingOrder AND f\.fase = t\.CodMOTask/);
    expect(consulta).toMatch(/Fichado AS \([\s\S]*?i\.ResourceType = 1[\s\S]*?GROUP BY i\.IDMOTask/);
    expect(consulta).toMatch(/i2\.ResourceType = 1/);
    await leerIncidenciasEquipo(periodo);
    expect(fuente.query.mock.lastCall?.[0]).toMatch(/i2\.ResourceType = 1/);
    expect(fuente.input).toHaveBeenCalledWith("desde", sql.Date, "2025-12-01");
    expect(fuente.input).toHaveBeenCalledWith("hasta", sql.Date, "2026-04-03");
    await leerFichajesEquipo(periodo, ["181"]);
    expect(fuente.input).toHaveBeenCalledWith("e0", sql.VarChar(20), "181");
  });

  it("acota los cierres a las OF con incidencia y busca el último bono en la sección", async () => {
    const { leerIncidenciasMetricas, leerPasesRps } = await vi.importActual<typeof import("../server/metricas-fuentes")>("../server/metricas-fuentes");
    const hoy = new Date("2026-10-15T12:00:00Z");
    vi.useFakeTimers({ now: hoy, toFake: ["Date"] });
    try {
      await leerIncidenciasMetricas({ desde: "2026-09-10", hasta: "2026-09-30" }, "diseno");
      const consulta = fuente.query.mock.lastCall?.[0] as string;
      expect(consulta).toContain("JOIN OrdenesInc oi ON oi.IDManufacturingOrder = t.IDManufacturingOrder");
      expect(consulta).toContain("CONVERT(date, c.fin) AS cierre");
      expect(consulta).toContain(`rm.CodMOResourceMachine IN (${recursosSql(SECCIONES.diseno)})`);
      expect(consulta).toContain("ORDER BY i2.ImputationDate DESC, i2.EndHour DESC");
      expect(consulta).not.toContain("TGM_FICHAJES_OT");
      expect(fuente.input).toHaveBeenCalledWith("desde", sql.Date, "2026-09-08");
      expect(fuente.input).toHaveBeenCalledWith("hasta", sql.Date, "2026-10-15");

      await leerPasesRps({ desde: "2026-01-01", hasta: "2026-01-31" }, "ot");
      const pases = fuente.query.mock.lastCall?.[0] as string;
      expect(pases).toContain(`rm.CodMOResourceMachine IN (${recursosSql(SECCIONES.ot)})`);
      expect(pases).toContain("ORDER BY i2.ImputationDate DESC, i2.EndHour DESC");
      expect(pases).not.toContain("TGM_FICHAJES_OT");
    } finally {
      vi.useRealTimers();
    }
  });
});
