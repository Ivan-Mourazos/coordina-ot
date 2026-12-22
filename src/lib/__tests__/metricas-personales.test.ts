import { describe, expect, it } from "vitest";
import { calcularDetalleMetricas, contarDevueltas, contarEntregas, fechaDelPase, nombreTipoIncidencia, type IncidenciaMetricas, type PaseRps } from "../metricas-personales";
import type { MovimientoRegistrado } from "../metricas";

const mov = (dia: string, motivo: string, operarioId = "ivan", ofId = "of1"): MovimientoRegistrado => ({ at: `2026-${dia}T10:00:00Z`, motivo, operarioId, ofId, observacion: null });
const periodo = { desde: "2026-09-01", hasta: "2026-10-31" };
const familias = new Map([["of1", "TOLDO"], ["of2", "LONA"]]);
const yo = { id: "ivan", codigoRps: "146" };
const sinRps = { incidencias: [] as IncidenciaMetricas[], pases: [] as PaseRps[] };
const calcular = (movs: MovimientoRegistrado[], contexto = movs, incidencias: IncidenciaMetricas[] | null = [], pases: PaseRps[] = []) =>
  calcularDetalleMetricas(movs, contexto, familias, { incidencias, pases }, yo, periodo, ["2026-09", "2026-10"]);

describe("fechaDelPase", () => {
  it.each([
    ["una entrega anterior", ["2026-11-28"], "2026-11-28"],
    ["solo fechas posteriores", ["2026-12-10", "2026-12-04"], "2026-12-04"],
    ["sin entregas", [], "2026-12-03"],
    ["varias entregas desordenadas", ["2026-12-07", "2026-11-28", "2026-11-02"], "2026-11-28"],
    ["una entrega el mismo día", ["2026-12-07", "2026-12-03"], "2026-12-03"],
  ] as const)("elige la fecha con %s", (_caso, fechas, esperada) => {
    expect(fechaDelPase(fechas, "2026-12-03")).toBe(esperada);
  });
});

describe("mis métricas", () => {
  it("incluye las OF que el autor entrega sin revisión", () => {
    expect(calcular([mov("09-01", "aprobar_sin_revision"), mov("09-02", "aprobar_sin_revision")]).personal.entregadas).toBe(1);
  });
  it("atribuye la corrección al autor anterior al filtro y nunca al revisor", () => {
    const entrega = mov("08-31", "terminar_planteo");
    const vuelta = mov("09-01", "devolver", "jaime");
    expect(calcular([vuelta], [entrega, vuelta]).personal.correcciones).toBe(1);
    expect(calcularDetalleMetricas([vuelta], [entrega, vuelta], familias, sinRps, { id: "jaime", codigoRps: null }, periodo, ["2026-09"]).personal.correcciones).toBe(0);
  });
  it("no inventa autor cuando falta una entrega y respeta los traspasos", () => {
    expect(calcular([mov("09-01", "devolver", "jaime")]).personal.correcciones).toBe(0);
    const movs = [mov("09-01", "terminar_planteo"), mov("09-02", "terminar_planteo", "alberto"), mov("09-03", "devolver", "jaime")];
    expect(calcular(movs).personal.correcciones).toBe(0);
    expect(calcular([mov("09-01", "terminar_planteo"), mov("09-02", "aprobar", "jaime"), mov("09-03", "devolver", "jaime")]).personal.correcciones).toBe(0);
  });
  it("cuenta OF distintas, mantiene los meses sin actividad y no duplica el contexto", () => {
    const movs = [mov("09-01", "terminar_planteo"), mov("09-02", "devolver", "jaime"), mov("09-03", "terminar_planteo"), mov("09-04", "devolver", "jaime")];
    const p = calcular(movs).personal;
    expect(p.entregadas).toBe(1);
    expect(p.correcciones).toBe(1);
    expect(p.meses).toEqual([{ mes: "2026-09", entregadas: 1, sinRevision: 0, correcciones: 1, incidencias: 0 }, { mes: "2026-10", entregadas: 0, sinRevision: 0, correcciones: 0, incidencias: 0 }]);
    expect(p.correccionesPorFamilia).toEqual([{ familia: "TOLDO", n: 1, porCausa: [{ id: null, n: 1 }] }]);
  });
  it("solo cuenta la OF devuelta de un pedido con otras OF aprobadas", () => {
    const movs = [mov("09-01", "terminar_planteo"), mov("09-01", "terminar_planteo", "ivan", "of2"),
      { ...mov("09-02", "devolver", "jaime"), observacion: "[1,2] Corregir las medidas" },
      mov("09-02", "aprobar", "jaime", "of2")];
    const p = calcular(movs).personal;
    expect(p.correcciones).toBe(1);
    expect(p.correccionesPorFamilia).toEqual([{ familia: "TOLDO", n: 1, porCausa: [{ id: 1, n: 1 }, { id: 2, n: 1 }] }]);
  });
  it("dos OF devueltas cuentan dos, deduplicando cada causa en cada OF", () => {
    const movs = [mov("09-01", "terminar_planteo"), mov("09-01", "terminar_planteo", "ivan", "of2"),
      { ...mov("09-02", "devolver", "jaime"), observacion: "[1,1,2] Dos causas" },
      mov("09-03", "terminar_planteo"),
      { ...mov("09-04", "devolver", "jaime"), observacion: "[1,3] Vuelve otra vez" },
      { ...mov("09-04", "devolver", "jaime", "of2"), observacion: "[1] Otra OF" }];
    const p = calcularDetalleMetricas(movs, movs, new Map([["of1", "TOLDO"], ["of2", "TOLDO"]]), sinRps, yo, periodo, ["2026-09"]).personal;
    expect(p.correcciones).toBe(2);
    expect(p.correccionesPorFamilia).toEqual([{ familia: "TOLDO", n: 2, porCausa: [{ id: 1, n: 2 }, { id: 2, n: 1 }, { id: 3, n: 1 }] }]);
  });
  it("las causas del bloque personal solo proceden de las OF del autor", () => {
    const movs = [mov("09-01", "terminar_planteo"), mov("09-01", "terminar_planteo", "alberto", "of2"),
      { ...mov("09-02", "devolver", "jaime"), observacion: "[1] Mía" },
      { ...mov("09-02", "devolver", "jaime", "of2"), observacion: "[2] De Alberto" }];
    expect(calcular(movs).personal.correccionesPorFamilia).toEqual([{ familia: "TOLDO", n: 1, porCausa: [{ id: 1, n: 1 }] }]);
  });
  it("distingue una fuente no disponible de cero incidencias", () => {
    const caida = calcular([], [], null);
    expect(caida.personal.incidencias).toBeNull();
    expect(caida.incidenciasOT).toBeNull();
    expect(caida.personal.meses.every((m) => m.incidencias === null)).toBe(true);
    expect(calcular([], [], []).personal.incidencias).toBe(0);
  });
});

describe("motivo de devolución por familia", () => {
  it("cuenta OF devueltas sobre OF entregadas a revisión, y cada causa una vez por OF", () => {
    const movs = [mov("09-01", "terminar_planteo"), mov("09-01", "terminar_planteo", "ivan", "of2"),
      { ...mov("09-02", "devolver", "jaime"), observacion: "[1,2] Medidas" },
      mov("09-03", "terminar_planteo"),
      { ...mov("09-04", "devolver", "jaime"), observacion: "[1] Otra vez" }];
    expect(contarDevueltas(movs)).toEqual({ entregadas: 2, devueltas: 1, porCausa: [{ id: 1, n: 1 }, { id: 2, n: 1 }] });
    expect(calcular(movs).porFamilia).toEqual([
      { familia: "TOLDO", entregadas: 1, devueltas: 1, porCausa: [{ id: 1, n: 1 }, { id: 2, n: 1 }] },
      { familia: "LONA", entregadas: 1, devueltas: 0, porCausa: [] },
    ]);
  });
  it("conserva las devoluciones de familia desconocida", () => {
    const d = calcular([mov("09-01", "devolver", "jaime"), mov("09-02", "devolver", "jaime", "otra")]);
    expect(d.porFamilia.map((f) => [f.familia, f.devueltas]).sort()).toEqual([["Sin familia conocida", 1], ["TOLDO", 1]]);
  });
});

describe("incidencias de planteamiento", () => {
  const inc = (fecha: string, orden: string, familia = "TOLDO", autor: string | null = null): IncidenciaMetricas => ({ fecha, cierre: null, orden, familia, autor });
  const pase = (fecha: string, orden: string, familia = "TOLDO", autor: string | null = "146"): PaseRps => ({ fecha, orden, familia, autor });
  const anio = { desde: "2026-01-01", hasta: "2026-10-31" };
  const meses = ["2026-07", "2026-08", "2026-09", "2026-10"];
  const ofA = "A:1";
  const fam = new Map([[ofA, "TOLDO"], ["B:1", "LONA"]]);

  it("cuenta en noviembre un error de diciembre de una OF entregada en noviembre", () => {
    const movs = [mov("11-28", "terminar_planteo", "ivan", ofA)];
    const incidencias = [{ ...inc("2026-12-03", "A", "TOLDO", "999"), cierre: "2026-12-01" }];
    const noviembre = { desde: "2026-11-01", hasta: "2026-11-30" };
    const d = calcularDetalleMetricas(movs, movs, fam, { incidencias, pases: [] }, yo, noviembre, ["2026-11"]);
    expect(d.incidenciasOT).toMatchObject({ total: 1, base: 1 });
    expect(d.incidenciasMeses).toEqual({ "2026-11": 1 });
    expect(d.personal.meses[0]).toMatchObject({ mes: "2026-11", entregadas: 1, incidencias: 1 });
  });

  it("usa el cierre RPS cuando la OF no tiene entrega en Coordina", () => {
    const incidencias = [{ ...inc("2026-08-03", "X", "LONA", "146"), cierre: "2026-07-28" }];
    const pases = [pase("2026-07-28", "X", "LONA")];
    const julio = { desde: "2026-07-01", hasta: "2026-07-31" };
    const d = calcularDetalleMetricas([], [], fam, { incidencias, pases }, yo, julio, ["2026-07"]);
    expect(d.incidenciasMeses).toEqual({ "2026-07": 1 });
    expect(d.personal.meses[0]).toMatchObject({ mes: "2026-07", entregadas: 1, incidencias: 1 });
  });

  it("una OF con varios apuntes es una incidencia; fuera del periodo no cuenta", () => {
    const d = calcular([], [], [inc("2026-09-01", "1"), inc("2026-09-02", "1"), inc("2026-10-01", "1"), inc("2026-08-31", "2"), inc("2026-11-01", "3")]);
    expect(d.incidenciasOT).toMatchObject({ total: 1, porFamilia: [{ familia: "TOLDO", n: 1 }] });
  });
  it("la incidencia es de quien la entregó en Coordina, aunque RPS diga otro autor", () => {
    const movs = [{ ...mov("09-01", "terminar_planteo", "ivan", ofA) }];
    const otro = calcularDetalleMetricas(movs, movs, fam, { incidencias: [inc("2026-09-10", "A", "TOLDO", "999")], pases: [] }, yo, periodo, ["2026-09"]);
    expect(otro.personal.incidencias).toBe(1);
    expect(otro.personal.incidenciasPorFamilia).toEqual([{ familia: "TOLDO", n: 1, base: 1 }]);
    const deJaime = calcularDetalleMetricas(movs, movs, fam, { incidencias: [inc("2026-09-10", "A", "TOLDO", "146")], pases: [] }, { id: "jaime", codigoRps: "146" }, periodo, ["2026-09"]);
    expect(deJaime.personal.incidencias).toBe(0);
    expect(deJaime.incidenciasOT?.total).toBe(1);
  });
  it("sin registro en Coordina, el autor es el de RPS", () => {
    const d = calcularDetalleMetricas([], [], fam, { incidencias: [inc("2026-07-10", "X", "LONA", "146"), inc("2026-07-11", "Y", "LONA", null)], pases: [pase("2026-07-01", "X", "LONA"), pase("2026-07-02", "Y", "LONA", "999")] }, yo, anio, meses);
    expect(d.personal.incidencias).toBe(1);
    expect(d.personal.incidenciasPorFamilia).toEqual([{ familia: "LONA", n: 1, base: 1 }]);
    expect(d.incidenciasOT).toEqual({ total: 2, base: 2, porFamilia: [{ familia: "LONA", n: 2, base: 2 }] });
  });
  it("las incidencias del equipo, por mes y una vez por OF", () => {
    const incidencias = [inc("2026-07-10", "X", "LONA", "146"), inc("2026-07-20", "X", "LONA", "146"), inc("2026-08-01", "Y", "LONA", null)];
    const d = calcularDetalleMetricas([], [], fam, { incidencias, pases: [] }, yo, anio, meses);
    expect(d.incidenciasMeses).toEqual({ "2026-07": 1, "2026-08": 1 });
    const caida = calcularDetalleMetricas([], [], fam, { incidencias: null, pases: [] }, yo, anio, meses);
    expect(caida.incidenciasMeses).toBeNull();
  });
  it("qué pedidos son: juntos por pedido, con sus tipos, minutos y cuáles son míos", () => {
    const CORTE = "CORTE-ERROR EN PLANTEAMIENTO";
    const SOLDADURA = "SOLDADURA-ERROR EN PLANTEAMIENTO";
    const incidencias: IncidenciaMetricas[] = [
      { ...inc("2026-07-10", "X", "LONA", "146"), pedido: "AR.1", tipo: CORTE, minutos: 10, nota: "Era marrón" },
      { ...inc("2026-07-12", "X", "LONA", "146"), pedido: "AR.1", tipo: SOLDADURA, minutos: 5, nota: "Era marrón" },
      { ...inc("2026-07-11", "Y", "TOLDO", "999"), pedido: "AR.1", tipo: CORTE, minutos: 20 },
      { ...inc("2026-08-01", "Z", "TOLDO", "999"), pedido: null, tipo: CORTE, minutos: 7 },
      { ...inc("2025-12-01", "W", "TOLDO", "146"), pedido: "AR.0", tipo: CORTE, minutos: 99 },
    ];
    const d = calcularDetalleMetricas([], [], fam, { incidencias, pases: [] }, yo, anio, meses);
    expect(d.incidenciasDetalle?.equipo).toEqual({
      pedidos: [
        { pedido: null, ofs: ["Z"], familias: ["TOLDO"], fecha: "2026-08-01", tipos: [CORTE], minutos: 7, notas: [], mia: false },
        { pedido: "AR.1", ofs: ["X", "Y"], familias: ["LONA", "TOLDO"], fecha: "2026-07-12", tipos: [CORTE, SOLDADURA], minutos: 35, notas: ["Era marrón"], mia: true },
      ],
      porTipo: [{ tipo: CORTE, n: 3 }, { tipo: SOLDADURA, n: 1 }],
    });
    // En lo mío, solo mis OF: los minutos de la de otro no me cuentan.
    expect(d.incidenciasDetalle?.mio.pedidos).toEqual([
      { pedido: "AR.1", ofs: ["X"], familias: ["LONA"], fecha: "2026-07-12", tipos: [CORTE, SOLDADURA], minutos: 15, notas: ["Era marrón"], mia: true },
    ]);
    expect(calcularDetalleMetricas([], [], fam, { incidencias: null, pases: [] }, yo, anio, meses).incidenciasDetalle).toBeNull();
  });
  it("el tipo de RPS, en corto; uno desconocido se deja como viene", () => {
    expect(nombreTipoIncidencia("CONFECCION-ERROR EN PLANTEAMIENTO")).toBe("Confección");
    expect(nombreTipoIncidencia("IMPRESION DIGITAL-ERROR EN ARCHIVO")).toBe("Archivo de impresión");
    expect(nombreTipoIncidencia("OTRA COSA")).toBe("OTRA COSA");
  });
  it("las OF pasadas de RPS solo cuentan antes de Coordina y si Coordina no las conoce", () => {
    const movs = [mov("08-05", "terminar_planteo", "ivan", ofA)];
    const pases = [pase("2026-07-01", "A"), pase("2026-07-02", "P"), pase("2026-08-10", "R"), pase("2026-09-01", "Q")];
    const d = calcularDetalleMetricas(movs, movs, fam, { incidencias: [], pases }, yo, anio, meses);
    // A está en Coordina (agosto); P y R, sin registro y antes de septiembre,
    // por RPS; Q es de cuando todo pasaba ya por Coordina.
    expect(d.incidenciasOT?.base).toBe(3);
    expect(d.personal.entregadas).toBe(3);
    // Para el equipo, las que suma RPS a las de Coordina: P y R, por mes.
    expect(d.equipoRps).toEqual({ ofs: 2, meses: { "2026-07": 1, "2026-08": 1 } });
    expect(d.personal.meses).toEqual([
      { mes: "2026-07", entregadas: 1, sinRevision: null, correcciones: null, incidencias: 0 },
      { mes: "2026-08", entregadas: 2, sinRevision: 0, correcciones: 0, incidencias: 0 },
      { mes: "2026-09", entregadas: 0, sinRevision: 0, correcciones: 0, incidencias: 0 },
      { mes: "2026-10", entregadas: 0, sinRevision: 0, correcciones: 0, incidencias: 0 },
    ]);
  });
  it("una OF con dos tareas es una sola OF pasada", () => {
    const movs = [mov("09-01", "terminar_planteo", "ivan", "A:1"), mov("09-01", "terminar_planteo", "ivan", "A:01")];
    const d = calcularDetalleMetricas(movs, movs, fam, { incidencias: [inc("2026-09-05", "A")], pases: [] }, yo, periodo, ["2026-09"]);
    expect(d.incidenciasOT).toMatchObject({ total: 1, base: 1 });
    expect(d.personal.entregadas).toBe(1);
  });
});

describe("proporción de entregas a revisión", () => {
  it("incluye las entregadas sin revisión y cuenta cada OF una sola vez", () => {
    expect(contarEntregas([mov("09-01", "terminar_planteo"), mov("09-02", "terminar_planteo"), mov("09-03", "aprobar_sin_revision"), mov("09-04", "aprobar_sin_revision", "ivan", "of2")])).toEqual({ revision: 1, total: 2 });
    expect(contarEntregas([])).toEqual({ revision: 0, total: 0 });
  });
});
