import { describe, expect, it } from "vitest";
import { aplicarOverlay, type Overlay } from "../server/overlay";
import type { Tablero } from "../data";
import type { OF, Pedido } from "../types";
import { estadoActualHistorial } from "../historial";
import { faseDeColumna, faseDePedido, puedePasarAProduccion } from "../fases-tablero";
import { aplicarFiltros, FILTROS_INICIALES } from "../filtros";

function of(id: string, extra: Partial<OF> = {}): OF {
  return {
    id,
    codigo: id,
    descripcion: "x",
    familia: "TOLDO",
    piezas: 1,
    autorId: null,
    revisorId: null,
    estado: "pendiente",
    fichandoRol: null,
    tiempoEstimadoMin: 0,
    tiempoPlanteoMin: 0,
    tiempoRevisionMin: 0,
    ...extra,
  };
}

function pedido(id: string, ofs: OF[]): Pedido {
  return {
    id,
    codigo: id,
    cliente: "CLI",
    situacion: "procesado",
    fechaSolicitud: "2026-07-01",
    fechaPlanificacion: "2026-07-10",
    fechaEntrega: "2026-07-20",
    prioridad: 2,
    ofs,
    accent: "ninguno",
    lineas: 1,
    croquis: false,
  };
}

const vacio: Overlay = { ofs: new Map(), pedidosCompletados: new Set() };

it("aprobar trabajo posterior al cierre lo deja listo para pasar, también en el Historial", () => {
  const t = { operarios: [], pedidos: [pedido("P1", [of("A")])] };
  const overlay: Overlay = {
    pedidosCompletados: new Set(["P1"]),
    pasos: new Map([["P1", { at: "2026-09-09T12:00:00.000Z", ofIds: ["A"] }]]),
    ofs: new Map([["A", { ofId: "A", autorId: "ivan", revisorId: "jaime", estado: "por_revisar", observacion: null, actualizadoAt: "2026-09-10T08:00:00.000Z" }]]),
  };
  expect(estadoActualHistorial(aplicarOverlay(t, overlay).pedidos[0])).toBe("Esperando revisión");
  overlay.ofs.set("A", { ...overlay.ofs.get("A")!, estado: "aprobada", actualizadoAt: "2026-09-10T09:00:00.000Z" });
  const aprobada = aplicarOverlay(t, overlay).pedidos[0];
  expect(aprobada.situacion).toBe("procesado");
  expect(estadoActualHistorial(aprobada)).toBe("Listo para pasar");
  overlay.pasos = new Map([["P1", { at: "2026-09-10T10:00:00.000Z", ofIds: ["A"] }]]);
  expect(aplicarOverlay(t, overlay).pedidos[0].situacion).toBe("completado");
  expect(estadoActualHistorial(aplicarOverlay(t, overlay).pedidos[0])).toBeUndefined();
});

it("una OF añadida tras el cierre no se pasa automáticamente aunque ya esté aprobada", () => {
  const t = { operarios: [], pedidos: [pedido("P1", [of("A", { estado: "aprobada" }), of("NUEVA", { estado: "aprobada" })])] };
  const r = aplicarOverlay(t, { ...vacio, pedidosCompletados: new Set(["P1"]), pasos: new Map([["P1", { at: "2026-09-09", ofIds: ["A"] }]]) });
  expect(r.pedidos[0].situacion).toBe("procesado");
  expect(r.pedidos[0].reabiertoPor).toEqual(["NUEVA"]);
});

describe("aplicarOverlay", () => {
  it("overlay vacío devuelve el mismo tablero (misma referencia)", () => {
    const t: Tablero = { operarios: [], pedidos: [pedido("P1", [of("A")])] };
    expect(aplicarOverlay(t, vacio)).toBe(t);
  });

  it("sustituye los 4 campos de flujo de la OF con fila en overlay", () => {
    const t: Tablero = {
      operarios: [],
      pedidos: [pedido("P1", [of("A", { autorId: "rps-dice-otro" }), of("B")])],
    };
    const overlay: Overlay = {
      ofs: new Map([
        [
          "A",
          {
            ofId: "A",
            autorId: "ivan",
            revisorId: "tamara",
            estado: "en_revision",
            observacion: null,
          },
        ],
      ]),
      pedidosCompletados: new Set(),
    };
    const res = aplicarOverlay(t, overlay);
    const a = res.pedidos[0].ofs[0];
    expect(a.autorId).toBe("ivan");
    expect(a.revisorId).toBe("tamara");
    expect(a.estado).toBe("en_revision");
    // OF sin fila: intacta (misma referencia)
    expect(res.pedidos[0].ofs[1]).toBe(t.pedidos[0].ofs[1]);
  });

  it("observación del overlay pisa la de RPS; null la limpia", () => {
    const t: Tablero = {
      operarios: [],
      pedidos: [pedido("P1", [of("A", { observacion: "vieja" })])],
    };
    const overlay: Overlay = {
      ofs: new Map([
        ["A", { ofId: "A", autorId: null, revisorId: null, estado: "devuelta", observacion: "falta cota" }],
      ]),
      pedidosCompletados: new Set(),
    };
    expect(aplicarOverlay(t, overlay).pedidos[0].ofs[0].observacion).toBe("falta cota");
  });

  it("pedido completado cambia situacion sin tocar sus OFs", () => {
    // La OF va aprobada porque es lo que tiene un pedido pasado a Producción:
    // su trabajo hecho. Con una OF sin hacer el pedido ya no está completado
    // —vuelve al tablero, ver el bloque de abajo—, y entonces esto mediría
    // otra cosa.
    const t: Tablero = {
      operarios: [],
      pedidos: [pedido("P1", [of("A", { estado: "aprobada" })])],
    };
    const overlay: Overlay = { ofs: new Map(), pedidosCompletados: new Set(["P1"]) };
    const res = aplicarOverlay(t, overlay);
    expect(res.pedidos[0].situacion).toBe("completado");
    expect(res.pedidos[0].ofs[0]).toBe(t.pedidos[0].ofs[0]);
  });

  it("no muta el tablero de entrada", () => {
    const t: Tablero = { operarios: [], pedidos: [pedido("P1", [of("A")])] };
    const overlay: Overlay = {
      ofs: new Map([
        ["A", { ofId: "A", autorId: "ivan", revisorId: null, estado: "en_curso", observacion: null }],
      ]),
      pedidosCompletados: new Set(),
    };
    aplicarOverlay(t, overlay);
    expect(t.pedidos[0].ofs[0].autorId).toBeNull();
    expect(t.pedidos[0].situacion).toBe("procesado");
  });
});

describe("una OF nueva en un pedido ya pasado a Producción", () => {
  // El caso real (AR.26.03914): se pasó a Producción con su trabajo hecho y
  // DESPUÉS habilitaron en RPS una OF que antes no había que hacer. Como la
  // marca de "pasado" es del pedido entero y no se volvía a mirar nunca, el
  // pedido seguía en Pasados y la OF nueva quedaba escondida ahí dentro, sin
  // autor y sin que nadie supiera que existía.
  const pasado = (ofs: OF[]) => ({
    tablero: { operarios: [], pedidos: [pedido("P1", ofs)] },
    overlay: { ofs: new Map(), pedidosCompletados: new Set(["P1"]) },
  });

  it("devuelve el pedido al tablero y lo marca como reabierto", () => {
    const { tablero, overlay } = pasado([of("A", { estado: "aprobada" }), of("NUEVA")]);
    const [p] = aplicarOverlay(tablero, overlay).pedidos;
    expect(p.situacion).not.toBe("completado");
    expect(p.reabiertoPor).toEqual(["NUEVA"]);
  });

  it("con todo el trabajo hecho se queda completado", () => {
    const { tablero, overlay } = pasado([of("A", { estado: "aprobada" })]);
    const [p] = aplicarOverlay(tablero, overlay).pedidos;
    expect(p.situacion).toBe("completado");
    expect(p.reabiertoPor).toBeUndefined();
  });

  it("las anuladas no lo reabren: no son trabajo que hacer", () => {
    const { tablero, overlay } = pasado([
      of("A", { estado: "aprobada" }),
      of("B", { estado: "anulada" }),
    ]);
    expect(aplicarOverlay(tablero, overlay).pedidos[0].situacion).toBe("completado");
  });

  it("las que no son de OT tampoco: ese trabajo no es nuestro", () => {
    const { tablero, overlay } = pasado([
      of("A", { estado: "aprobada" }),
      of("C", { ajenaOT: true }),
    ]);
    expect(aplicarOverlay(tablero, overlay).pedidos[0].situacion).toBe("completado");
  });

  it("un pedido que nunca se pasó no se toca", () => {
    const t = { operarios: [], pedidos: [pedido("P1", [of("A")])] };
    const r = aplicarOverlay(t, { ofs: new Map(), pedidosCompletados: new Set(["OTRO"]) });
    expect(r.pedidos[0].situacion).toBe("procesado");
    expect(r.pedidos[0].reabiertoPor).toBeUndefined();
  });
});

it("aplicarOverlay copia cerradaRps a la OF, y su ausencia la deja sin marca", () => {
  const t = { operarios: [], pedidos: [pedido("P1", [of("A"), of("B")])] };
  const overlay: Overlay = {
    pedidosCompletados: new Set(),
    ofs: new Map([
      ["A", { ofId: "A", autorId: "ivan", revisorId: null, estado: "aprobada", observacion: null, cerradaRps: { at: "2026-09-15T10:00:00.000Z", por: "ivan", modo: "activo" } }],
      ["B", { ofId: "B", autorId: "ivan", revisorId: null, estado: "en_curso", observacion: null }],
    ]),
  };
  const [a, b] = aplicarOverlay(t, overlay).pedidos[0].ofs;
  expect(a.cerradaRps).toEqual({ at: "2026-09-15T10:00:00.000Z", por: "ivan", modo: "activo" });
  expect(b.cerradaRps).toBeUndefined();
});

// Los toldos de fachada traen DOS tareas de OT en la ruta: la del archivo de
// corte y «PLANTEAR EN TALLER». Cuando la primera llega al 100 % RPS deja de
// traerla y solo queda la segunda. Si el planteo ya se dio por terminado es un
// resto (AR.26.04444, 05/10/2026: reapareció ya pasado y hubo que anularla);
// si sigue a medias es por donde se sigue trabajando (AR.26.04714, mismo día).
// RPS no distingue un caso del otro; lo que se hizo aquí con la otra tarea, sí.
describe("resto de «plantear en taller»", () => {
  const resto = (extra: Partial<OF> = {}) => of("0231998:5", { plantearEnTaller: true, ...extra });
  const hermana = (estado: "aprobada" | "en_curso") =>
    new Map([["0231998:6", { ofId: "0231998:6", autorId: "tamara", revisorId: null, estado, observacion: null }]]);

  it("en un pedido ya pasado no lo reabre", () => {
    const t = { operarios: [], pedidos: [pedido("P1", [resto()])] };
    const [p] = aplicarOverlay(t, { ...vacio, pedidosCompletados: new Set(["P1"]), pasos: new Map([["P1", { at: "2026-09-22", ofIds: ["0231998:6"] }]]) }).pedidos;
    expect(p.situacion).toBe("completado");
    expect(p.reabiertoPor).toBeUndefined();
    expect(p.ofs[0].ajenaOT).toBe(true);
  });

  it("con la otra tarea de la OF ya aprobada no cuenta como trabajo, aunque el pedido siga sin pasar", () => {
    const t = { operarios: [], pedidos: [pedido("P1", [resto()])] };
    expect(aplicarOverlay(t, { ...vacio, ofs: hermana("aprobada") }).pedidos[0].ofs[0].ajenaOT).toBe(true);
  });

  it("con la otra tarea todavía en curso SÍ es trabajo: por ahí se sigue fichando", () => {
    const t = { operarios: [], pedidos: [pedido("P1", [resto()])] };
    expect(aplicarOverlay(t, { ...vacio, ofs: hermana("en_curso") }).pedidos[0].ofs[0].ajenaOT).toBeUndefined();
  });

  it("si ya se empezó a trabajar en ella, no se esconde", () => {
    const t = { operarios: [], pedidos: [pedido("P1", [resto()])] };
    const ofs = hermana("aprobada");
    ofs.set("0231998:5", { ofId: "0231998:5", autorId: "tamara", revisorId: null, estado: "en_curso", observacion: null });
    expect(aplicarOverlay(t, { ...vacio, ofs }).pedidos[0].ofs[0].ajenaOT).toBeUndefined();
  });

  it("la tarea aprobada de OTRA OF no la convierte en resto", () => {
    const t = { operarios: [], pedidos: [pedido("P1", [resto()])] };
    const ofs = new Map([["0231999:6", { ofId: "0231999:6", autorId: "tamara", revisorId: null, estado: "aprobada" as const, observacion: null }]]);
    expect(aplicarOverlay(t, { ...vacio, ofs }).pedidos[0].ofs[0].ajenaOT).toBeUndefined();
  });

  it("una OF normal sin hacer sigue reabriendo un pedido pasado", () => {
    const t = { operarios: [], pedidos: [pedido("P1", [of("0231998:5")])] };
    const [p] = aplicarOverlay(t, { ...vacio, pedidosCompletados: new Set(["P1"]) }).pedidos;
    expect(p.reabiertoPor).toEqual(["0231998:5"]);
  });
});

it("la nota de RPS guardada por error en el overlay no se pinta como «Qué corregir»", () => {
  const nota = "10/12 OF CREADA DE MANERA PROVISIONAL\nNO SE LE PASÓ A NADIE";
  const t = { operarios: [], pedidos: [pedido("P1", [of("A", { notasRps: nota }), of("B", { notasRps: nota })])] };
  const fila = (ofId: string, observacion: string) =>
    ({ ofId, autorId: "ivan", revisorId: null, estado: "en_curso", observacion, actualizadoAt: "2026-12-10T08:00:00.000Z" }) as const;
  const overlay: Overlay = {
    ...vacio,
    ofs: new Map([
      // El snapshot copió la nota de RPS al coger la OF: no es devolución.
      ["A", fila("A", nota)],
      // Una devolución de verdad se conserva.
      ["B", fila("B", "[1] Falta la cota del ollao")],
    ]),
  };
  const [a, b] = aplicarOverlay(t, overlay).pedidos[0].ofs;
  expect(a.observacion).toBeUndefined();
  expect(a.notasRps).toBe(nota);
  expect(b.observacion).toBe("[1] Falta la cota del ollao");
});

// AR.26.06168 (30/12/2026): un cambio de tela aprobado y pasado, y un toldo
// nuevo que Producción tiene detenido. El pedido sigue vivo por el detenido,
// pero lo pasado seguía en la columna de su autor como «Listo para pasar».
describe("pedido pasado con una OF detenida", () => {
  const paso = { at: "2026-12-30T12:00:00.000Z", ofIds: ["TELA", "TOLDO"] };
  const aprobada = { ofId: "TELA", autorId: "ivan", revisorId: "alberto", estado: "aprobada" as const, observacion: null, actualizadoAt: "2026-12-30T11:50:00.000Z" };
  const fusionar = (detenida: boolean, extra: Partial<Overlay> = {}) =>
    aplicarOverlay(
      { operarios: [], pedidos: [pedido("P1", [of("TELA"), of("TOLDO", { detenida })])] },
      { ofs: new Map([["TELA", aprobada]]), pedidosCompletados: new Set(["P1"]), pasos: new Map([["P1", paso]]), ...extra },
    ).pedidos[0];

  it("lo pasado se marca y deja de contar: queda parado, sin poder pasarse otra vez", () => {
    const p = fusionar(true);
    expect(p.situacion).toBe("procesado");
    expect(p.ofs.map((o) => o.pasada === true)).toEqual([true, false]);
    expect(faseDePedido(p)).toBe("parado");
    expect(faseDeColumna(p)).toBe("sinEmpezar");
    expect(puedePasarAProduccion(p, "ivan")).toBe(false);
  });

  it("en la Lista lo pasado no es trabajo; la detenida sale en su categoría", () => {
    const p = fusionar(true);
    expect(aplicarFiltros([p], FILTROS_INICIALES, "2026-12-30")).toEqual([]);
    const detenidas = aplicarFiltros([p], { ...FILTROS_INICIALES, categoria: "detenidas" }, "2026-12-30");
    expect(detenidas[0].ofs.map((o) => o.id)).toEqual(["TOLDO"]);
  });

  it("al liberarla, el pedido vuelve a contar entero", () => {
    const p = fusionar(false);
    expect(p.ofs.some((o) => o.pasada)).toBe(false);
    expect(faseDePedido(p)).toBe("sinEmpezar");
  });

  it("lo tocado después del pase sigue siendo trabajo", () => {
    const tocada = { ...aprobada, actualizadoAt: "2026-12-30T13:00:00.000Z" };
    expect(fusionar(true, { ofs: new Map([["TELA", tocada]]) }).ofs[0].pasada).toBeUndefined();
  });

  it("sin pasar, o recuperado del Historial, no se marca nada", () => {
    expect(fusionar(true, { pedidosCompletados: new Set() }).ofs[0].pasada).toBeUndefined();
    expect(fusionar(true, { recuperados: new Set(["P1"]) }).ofs[0].pasada).toBeUndefined();
  });
});
