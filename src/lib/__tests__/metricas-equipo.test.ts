import { describe, expect, it } from "vitest";
import {
  atribuirIncidencias, calcularMetricasEquipo, claveDe, finalizadasCoordina, unirPases,
  type FichajeDia, type IncidenciaEquipo, type PaseEquipo,
} from "../metricas-equipo";
import type { MovimientoRegistrado } from "../metricas";

const cod = (id: string) => ({ alberto: "10", jaime: "120", tamara: "170" } as Record<string, string>)[id] ?? null;
const mov = (at: string, motivo: string, ofId: string, operarioId: string): MovimientoRegistrado => ({ at, motivo, ofId, operarioId, observacion: null });

describe("claveDe", () => {
  it("agrupa por día, por el lunes de la semana y por mes", () => {
    expect(claveDe("2026-01-07", "dia")).toBe("2026-01-07");
    expect(claveDe("2026-01-07", "semana")).toBe("2026-01-05");
    expect(claveDe("2026-01-11", "semana")).toBe("2026-01-05");
    expect(claveDe("2026-01-12", "semana")).toBe("2026-01-12");
    expect(claveDe("2026-01-07", "mes")).toBe("2026-01");
  });
});

describe("finalizadasCoordina", () => {
  it("la OF es de quien la entregó, no de quien la aprobó, y cuenta una vez", () => {
    const historico = [
      mov("2026-09-01T08:00:00Z", "terminar_planteo", "0230001:5", "jaime"),
      mov("2026-09-02T08:00:00Z", "aprobar", "0230001:5", "tamara"),
      // segunda tarea de OT de la misma orden, aprobada otro día
      mov("2026-09-03T08:00:00Z", "terminar_planteo", "0230001:02", "jaime"),
      mov("2026-09-04T08:00:00Z", "aprobar_corregida", "0230001:02", "tamara"),
      // dada por buena por el propio autor
      mov("2026-09-05T08:00:00Z", "aprobar_sin_revision", "0230002:5", "alberto"),
      // fuera del periodo
      mov("2026-10-01T08:00:00Z", "aprobar", "0230003:5", "tamara"),
    ];
    const r = finalizadasCoordina(historico, { desde: "2026-09-01", hasta: "2026-09-30" }, cod);
    expect(r.pases).toEqual([
      { fecha: "2026-09-04", orden: "0230001", empleado: "120" },
      { fecha: "2026-09-05", orden: "0230002", empleado: "10" },
    ]);
    expect([...r.conRegistro].sort()).toEqual(["0230001", "0230002", "0230003"]); // registro en Coordina, aunque fuera del periodo
    expect(r.autores.get("0230001")).toBe("jaime");
    expect(r.aprobaciones.get("0230001")).toEqual(["2026-09-02", "2026-09-04"]);
    expect(r.aprobaciones.get("0230003")).toEqual(["2026-10-01"]);
  });

  it("una aprobación a las 23:30Z cuenta en el día siguiente en Madrid", () => {
    const r = finalizadasCoordina([
      mov("2026-08-31T23:15:00Z", "terminar_planteo", "0230001:5", "jaime"),
      mov("2026-08-31T23:30:00Z", "aprobar", "0230001:5", "tamara"),
    ], { desde: "2026-09-01", hasta: "2026-09-01" }, cod);
    expect(r.pases).toEqual([{ fecha: "2026-09-01", orden: "0230001", empleado: "120" }]);
  });

  it("cada aprobación conserva la entrega anterior aunque la orden se vuelva a entregar", () => {
    const historico = [
      mov("2026-09-04T08:00:00Z", "aprobar_corregida", "0230001:5", "tamara"),
      mov("2026-09-01T08:00:00Z", "terminar_planteo", "0230001:5", "jaime"),
      mov("2026-09-02T08:00:00Z", "aprobar", "0230001:5", "tamara"),
      mov("2026-09-03T08:00:00Z", "terminar_planteo", "0230001:5", "alberto"),
      mov("2026-09-05T08:00:00Z", "terminar_planteo", "0230001:5", "tamara"),
    ];
    const primera = finalizadasCoordina(historico, { desde: "2026-09-01", hasta: "2026-09-03" }, cod);
    const segunda = finalizadasCoordina(historico, { desde: "2026-09-04", hasta: "2026-09-30" }, cod);
    expect(primera.pases).toEqual([{ fecha: "2026-09-02", orden: "0230001", empleado: "120" }]);
    expect(segunda.pases).toEqual([{ fecha: "2026-09-04", orden: "0230001", empleado: "10" }]);
    expect(segunda.autores.get("0230001")).toBe("alberto");
  });
});

describe("unirPases", () => {
  it("RPS solo cuenta lo anterior a Coordina y sin registro en Coordina", () => {
    const coordina: PaseEquipo[] = [{ fecha: "2026-09-04", orden: "A", empleado: "120" }];
    const rps: PaseEquipo[] = [
      { fecha: "2026-08-20", orden: "A", empleado: "10" }, // tiene registro: fuera
      { fecha: "2026-08-21", orden: "B", empleado: "10" }, // vale
      { fecha: "2026-09-02", orden: "C", empleado: "10" }, // después de COORDINA_EN_USO: fuera
    ];
    expect(unirPases(coordina, rps, new Set(["A"]))).toEqual([
      { fecha: "2026-09-04", orden: "A", empleado: "120" },
      { fecha: "2026-08-21", orden: "B", empleado: "10" },
    ]);
  });
});

describe("atribuirIncidencias", () => {
  it("manda el autor de Coordina; sin registro, el de RPS", () => {
    const inc: IncidenciaEquipo[] = [
      { fecha: "2026-09-10", cierre: null, orden: "A", minutos: 30, familia: "TOLDO FACHADA", subfamilia: "REPARACIONES", empleado: "10" },
      { fecha: "2026-08-10", cierre: null, orden: "B", minutos: 12, familia: "SUMINISTRO", subfamilia: null, empleado: "170" },
    ];
    const r = atribuirIncidencias(inc, new Map([["A", "jaime"]]), new Map(), cod);
    expect(r.map((i) => i.empleado)).toEqual(["120", "170"]);
  });

  it("cuenta en noviembre por aprobación de Coordina o por cierre RPS", () => {
    const periodo = { desde: "2026-11-01", hasta: "2026-11-30" };
    const coordina = finalizadasCoordina([
      mov("2026-11-27T23:30:00Z", "aprobar_sin_revision", "A:5", "jaime"),
    ], periodo, cod);
    const inc = { fecha: "2026-12-03", cierre: "2026-12-01", orden: "A", minutos: 30, familia: "OT", subfamilia: null, empleado: "10" };
    const incidencias = atribuirIncidencias([inc, { ...inc, orden: "B", cierre: "2026-11-29" }], coordina.autores, coordina.aprobaciones, cod);
    const r = calcularMetricasEquipo({
      fichajes: [], pases: coordina.pases, incidencias, tecnicos: ["10", "120"], periodo, agrupar: "mes",
    });
    expect(r.incidencias.map((i) => [i.fecha, i.empleado])).toEqual([["2026-11-28", "120"], ["2026-11-29", "10"]]);
    expect(r.general[0]).toMatchObject({ clave: "2026-11", incidencias: 2, minutosIncidencia: 60 });
  });

  it("conserva el empleado de RPS si Coordina no tiene autor", () => {
    const inc = { fecha: "2026-09-10", cierre: null, orden: "A", minutos: 30, familia: "OT", subfamilia: null, empleado: "10" };
    expect(atribuirIncidencias([inc], new Map([["A", null]]), new Map(), cod)).toEqual([inc]);
  });

  it("la incidencia de un autor de Coordina sin código RPS cuenta en otros", () => {
    const inc = { fecha: "2026-09-10", cierre: null, orden: "A", minutos: 30, familia: "OT", subfamilia: null, empleado: "10" };
    const incidencias = atribuirIncidencias([inc], new Map([["A", "sin-codigo"]]), new Map(), cod);
    const r = calcularMetricasEquipo({
      fichajes: [], pases: [], incidencias, tecnicos: ["10"],
      periodo: { desde: "2026-09-01", hasta: "2026-09-30" }, agrupar: "mes",
    });
    expect(r.incidencias[0].empleado).toBeNull();
    expect(r.otros).toMatchObject({ incidencias: 1, minutosIncidencia: 30 });
    expect(r.total.incidencias).toBe(0);
  });
});

describe("calcularMetricasEquipo", () => {
  const periodo = { desde: "2026-01-05", hasta: "2026-01-09" }; // lunes a viernes
  const fichajes: FichajeDia[] = [
    { fecha: "2026-01-07", empleado: "10", minutos: 192 },
    { fecha: "2026-01-07", empleado: "120", minutos: 187 },
    { fecha: "2026-01-08", empleado: "10", minutos: 71 },
  ];
  const pases: PaseEquipo[] = [
    { fecha: "2026-01-07", orden: "A", empleado: "10" },
    { fecha: "2026-01-07", orden: "B", empleado: "120" },
    { fecha: "2026-01-07", orden: "C", empleado: null },
  ];
  const incidencias: IncidenciaEquipo[] = [
    { fecha: "2026-01-08", cierre: null, orden: "A", minutos: 30, familia: "TOLDO FACHADA", subfamilia: "REPARACIONES", empleado: "10" },
    { fecha: "2026-01-08", cierre: null, orden: "A", minutos: 10, familia: "TOLDO FACHADA", subfamilia: "REPARACIONES", empleado: "10" },
    { fecha: "2026-01-09", cierre: null, orden: "D", minutos: 5, familia: "SUMINISTRO", subfamilia: null, empleado: null },
  ];
  const r = calcularMetricasEquipo({ fichajes, pases, incidencias, tecnicos: ["10", "120"], periodo, agrupar: "dia" });

  it("pinta todos los laborables, también los vacíos", () => {
    expect(r.general.map((p) => p.clave)).toEqual(["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09"]);
    expect(r.general[0]).toMatchObject({ minutos: 0, ofs: 0, eficiencia: null, pctJornada: null });
  });

  it("el % de jornada cuenta solo a quien fichó ese día", () => {
    const dia7 = r.general[2];
    expect(dia7).toMatchObject({ minutos: 379, diasPersona: 2, ofs: 2 });
    expect(dia7.pctJornada).toBe(42.1); // 379 / 900
    expect(dia7.eficiencia).toBe(189.5); // 379 / 2
  });

  it("una incidencia con dos bonos es una OF y suma sus minutos", () => {
    expect(r.general[3]).toMatchObject({ incidencias: 1, minutosIncidencia: 40 });
  });

  it("por técnico y el resumen", () => {
    expect(r.porTecnico["10"][2]).toMatchObject({ minutos: 192, ofs: 1, pctJornada: 42.7, eficiencia: 192 });
    const alberto = r.tecnicos.find((t) => t.empleado === "10")!;
    expect(alberto).toMatchObject({ minutos: 263, ofs: 1, incidencias: 1, minutosIncidencia: 40, pctIncidencias: 100 });
    expect(r.total).toMatchObject({ empleado: "equipo", ofs: 2, incidencias: 1, minutosIncidencia: 40 });
  });

  it("familias con subfamilias, ordenadas por número", () => {
    expect(r.familias).toEqual([
      { familia: "SUMINISTRO", n: 1, minutos: 5, subfamilias: [{ subfamilia: "Sin subfamilia", n: 1, minutos: 5 }] },
      { familia: "TOLDO FACHADA", n: 1, minutos: 40, subfamilias: [{ subfamilia: "REPARACIONES", n: 1, minutos: 40 }] },
    ].sort((a, b) => b.n - a.n || b.minutos - a.minutos || a.familia.localeCompare(b.familia)));
  });

  it("por semana junta los días", () => {
    const s = calcularMetricasEquipo({ fichajes, pases, incidencias, tecnicos: ["10", "120"], periodo, agrupar: "semana" });
    expect(s.general).toHaveLength(1);
    expect(s.general[0]).toMatchObject({ clave: "2026-01-05", minutos: 450, diasPersona: 3, ofs: 2, incidencias: 1 });
    expect(s.general[0].pctJornada).toBe(33.3); // 450 / 1350
  });

  it("reparte las OF distintas entre técnicos y otros, incluidos externos y sin autor", () => {
    const externo: PaseEquipo = { fecha: "2026-01-08", orden: "A", empleado: "146" };
    const duplicados = [...pases, externo];
    const s = calcularMetricasEquipo({
      periodo, agrupar: "dia", tecnicos: ["10", "120"],
      pases: duplicados,
      fichajes: [...fichajes, { fecha: externo.fecha, empleado: "146", minutos: 60 }],
      incidencias: [...incidencias, { ...incidencias[0], empleado: "146" }],
    });
    expect(s.tecnicos.reduce((n, t) => n + t.ofs, s.otros.ofs)).toBe(new Set(duplicados.map((p) => p.orden)).size);
    expect(s.total).toMatchObject({ ofs: 1, minutos: 450, incidencias: 1 });
    expect(s.otros).toMatchObject({ empleado: "otros", ofs: 2, minutos: 0, incidencias: 2, minutosIncidencia: 35 });
    expect(s.general[3]).toMatchObject({ ofs: 0, minutos: 71, incidencias: 1 });
    expect(s.porTecnico["10"][2].ofs).toBe(0);
  });

  it("la eficiencia queda vacía en series y resúmenes con OF y cero minutos", () => {
    const s = calcularMetricasEquipo({ fichajes: [], pases, incidencias: [], tecnicos: ["10", "120"], periodo, agrupar: "dia" });
    for (const valor of [s.general[2], s.porTecnico["10"][2], s.total, ...s.tecnicos, s.otros]) {
      expect(valor.ofs).toBeGreaterThan(0);
      expect(valor.eficiencia).toBeNull();
    }
  });

  it("marca festivos entre semana y conserva los fines de semana con datos en el eje", () => {
    const s = calcularMetricasEquipo({
      fichajes: [], incidencias: [], tecnicos: ["10"], agrupar: "dia",
      periodo: { desde: "2026-12-05", hasta: "2026-12-09" },
      pases: [{ fecha: "2026-12-05", orden: "A", empleado: null }],
    });
    expect(s.festivos).toEqual(["2026-12-07", "2026-12-08"]);
    expect(s.general.map((p) => p.clave)).toEqual(["2026-12-05", "2026-12-07", "2026-12-08", "2026-12-09"]);
  });
});
