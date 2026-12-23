import { describe, expect, test } from "vitest";
import { calcularRecorrido, type AccionRecorrido, type HechosRecorrido } from "../recorrido-historial";

const dia = (d: number) => `2026-12-${String(d).padStart(2, "0")}`;
const accion = (d: number, motivo: AccionRecorrido["motivo"], ofId?: string, observacion: string | null = null): AccionRecorrido => ({
  fecha: dia(d), motivo, por: "Iván", tareas: ofId ? [{ ofId, observacion }] : [],
});
const vacio = (): HechosRecorrido => ({
  pedido: "AR.26.03453", fechaPedido: null, ofs: [], acciones: [], fichajes: [], cierreOT: null,
  fabricacion: [], entrega: null, instalacion: [], comprometida: null, solicitada: null,
});
const simple = (): HechosRecorrido => ({
  ...vacio(),
  ofs: [{ of: "A", creada: dia(1) }],
  acciones: [accion(2, "terminar_planteo", "A:05"), accion(3, "completar", "A:05")],
  fabricacion: [{ of: "A", fin: dia(4), cerrada: true }],
  entrega: {
    lineas: [{ id: "1", of: "A", cantidad: 2, pendiente: false }],
    albaranes: [{ id: "1", codigo: "A01", fecha: dia(5), lineas: [{ id: "1", cantidad: 2 }] }],
  },
  comprometida: dia(6), solicitada: dia(4),
});

describe("recorrido del pedido", () => {
  test("una OF en cinco días, meta comprometida y entrega en plazo", () => {
    const r = calcularRecorrido(simple(), dia(10));
    expect(r.filas.map((f) => f.fase)).toEqual(["Creado", "Planteado", "Pasado", "Fabricado", "Entregado"]);
    expect(r.filas.map((f) => f.puntos[0].x)).toEqual([0, 20, 40, 60, 80]);
    expect(r.meta).toMatchObject({ texto: "Meta comprometida 06/12", x: 100 });
    expect(r.veredicto).toEqual({ tarde: false, texto: "En plazo · 1 d antes" });
    expect(r.hoy).toBeNull();
  });

  test("tres OF, devuelta, albarán parcial, línea sin OF e instalación 1 de 2", () => {
    const h = simple();
    h.comprometida = null;
    h.ofs.push({ of: "B", creada: dia(1) }, { of: "C", creada: dia(2) });
    h.acciones.splice(1, 0, accion(2, "devolver", "B:05", "[2] Medidas"));
    h.acciones.push(accion(4, "aprobar_corregida", "B:05"));
    h.fabricacion.push({ of: "B", fin: dia(3), cerrada: true }, { of: "C", fin: dia(6), cerrada: true });
    h.entrega!.lineas.push({ id: "2", of: null, cantidad: 1, pendiente: false });
    h.entrega!.albaranes[0].lineas[0].cantidad = 1;
    h.entrega!.albaranes.push(
      { id: "2", codigo: "A02", fecha: dia(7), lineas: [{ id: "1", cantidad: 1 }] },
      { id: "3", codigo: "A03", fecha: dia(8), lineas: [{ id: "2", cantidad: 1 }] },
    );
    h.instalacion = [
      { linea: "1", of: "A", aviso: { codigo: "P01", codEstado: "P9", descripcion: null, creado: dia(7), cerrado: dia(9) } },
      { linea: "3", of: "C", aviso: null },
    ];
    const r = calcularRecorrido(h, dia(10));
    expect(r.meta?.texto).toBe("Meta solicitada 04/12");
    expect(r.veredicto?.texto).toBe("4 d tarde (meta 04/12)");
    expect(r.hoy).toBe(100);
    const planteado = r.filas.find((f) => f.fase === "Planteado")!;
    expect(planteado.puntos[0].tono).toBe("devuelta");
    expect(planteado.grupos[0].registros).toEqual(expect.arrayContaining([
      expect.objectContaining({ referencia: "B", tramo: "revision", texto: "devuelta por Iván", devuelta: true }),
      expect.objectContaining({ referencia: "B", tramo: "nota", texto: "«Medidas»" }),
    ]));
    const fabricado = r.filas.find((f) => f.fase === "Fabricado")!;
    expect(fabricado.tramos.map((t) => t.tono)).toEqual(["normal", "tarde"]);
    expect(fabricado.puntos.at(-1)).toMatchObject({ grande: true, tono: "tarde" });
    expect(r.filas.find((f) => f.fase === "Entregado")?.puntos.map((p) => p.hueco)).toEqual([true, true, false]);
    expect(r.filas.find((f) => f.fase === "Instalado")).toMatchObject({ estado: "1 de 2", puntos: [{ grande: false }] });
  });

  test("el tramo de la segunda vuelta queda separado y la rectificación conserva el veredicto original", () => {
    const h = simple();
    h.acciones.push(accion(7, "recuperar_pedido", "A:05"), accion(8, "terminar_planteo", "A:05"),
      accion(9, "aprobar", "A:05"), accion(9, "completar", "A:05"));
    h.entrega!.albaranes.push({ id: "2", codigo: "A02", fecha: dia(10), lineas: [{ id: "1", cantidad: 2 }] });
    const r = calcularRecorrido(h, dia(11));
    expect(r.filas.find((f) => f.fase === "Pasado")?.puntos.map((p) => [p.fecha, p.tono])).toEqual([
      [dia(3), "normal"], [dia(9), "recuperada"],
    ]);
    const planteado = r.filas.find((f) => f.fase === "Planteado")!;
    expect(planteado).toMatchObject({
      grupos: [{ numero: 1 }, { numero: 2, separador: "↺ Recuperado 07/12 por Iván · rectificar A" }],
    });
    // En la 1.ª solo se trabajó un día (se pasó sin revisar): punto, sin barra.
    expect(planteado.grupos.map((g) => [g.desde, g.hasta])).toEqual([[dia(2), dia(2)], [dia(8), dia(9)]]);
    expect([...new Set(planteado.tramos.map((t) => t.vuelta))]).toEqual([2]);
    expect(r.filas.find((f) => f.fase === "Entregado")?.puntos.at(-1)).toMatchObject({ grande: true, hueco: true });
    expect(r.veredicto?.texto).toBe("En plazo · 1 d antes");
  });

  test("una recuperación activa muestra Hoy y la cancelación queda en el panel sin convertirse en pase", () => {
    const h = simple();
    h.acciones.push(accion(7, "recuperar_pedido", "A:05"), accion(8, "terminar_planteo", "A:05"));
    expect(calcularRecorrido(h, dia(11)).hoy).toBe(100);
    h.acciones.push(accion(9, "devolver_al_historial", "A:05"));
    const r = calcularRecorrido(h, dia(11));
    expect(r.hoy).toBeNull();
    expect(r.recuperaciones).toMatchObject([{ fecha: dia(7), cancelacion: "Devuelto al Historial 09/12 por Iván" }]);
    expect(r.filas.find((f) => f.fase === "Pasado")?.puntos).toHaveLength(1);
    expect(r.filas.find((f) => f.fase === "Planteado")?.grupos.at(-1)?.cancelacion).toBeTruthy();
  });

  test("marzo a octubre mantiene escala lineal y rotula el hueco", () => {
    const h = { ...vacio(), fechaPedido: "2026-03-01", cierreOT: "2026-03-08",
      fabricacion: [{ of: "A", fin: "2026-10-10", cerrada: true }] };
    const r = calcularRecorrido(h, dia(12));
    expect(r.hueco).toEqual({ desde: 7 / 223 * 100, hasta: 100, dias: 216 });
    expect(r.filas[1].puntos[0].x).toBeCloseTo(7 / 223 * 100);
    expect(r.marcas.map((m) => m.etiqueta)).toEqual(["1 mar", "7 abr", "14 may", "21 jun", "28 jul", "3 sept", "10 oct"]);
  });

  test("un tramo de entrega que cruza la meta cubre el intervalo entre sus puntos", () => {
    const h: HechosRecorrido = {
      ...vacio(),
      pedido: "AR.26.05450",
      fechaPedido: "2026-11-09",
      comprometida: "2026-11-12",
      fabricacion: [{ of: "A", fin: "2026-11-12", cerrada: true }],
      entrega: {
        lineas: [{ id: "1", of: "A", cantidad: 2, pendiente: false }],
        albaranes: [
          { id: "1", codigo: "A01", fecha: "2026-11-11", lineas: [{ id: "1", cantidad: 1 }] },
          { id: "2", codigo: "A02", fecha: dia(11), lineas: [{ id: "1", cantidad: 1 }] },
        ],
      },
    };
    const r = calcularRecorrido(h, dia(14));
    expect(r.filas.find((fila) => fila.fase === "Entregado")?.tramos.map((tramo) => tramo.tono)).toEqual(["normal", "tarde"]);
    expect(r.hueco).toBeNull();
  });

  test("sin fechas, OF cerrada sin fecha y líneas cerradas sin albarán", () => {
    expect(calcularRecorrido(vacio(), dia(10))).toMatchObject({ filas: [], marcas: [], veredicto: null });
    const h = {
      ...vacio(), fabricacion: [{ of: "X", fin: null, cerrada: true }],
      entrega: { lineas: [{ id: "1", of: null, cantidad: 1, pendiente: false }], albaranes: [] },
    };
    const r = calcularRecorrido(h, dia(10));
    expect(r.filas.map((f) => [f.fase, f.puntos.length, f.grupos[0].registros[0].aviso]))
      .toEqual([["Fabricado", 0, "cerrada sin fecha"], ["Entregado", 0, "sin albarán"]]);
    expect(r.veredicto).toBeNull();
  });

  test("Fabricado incluye la OF sin fecha y no marca la fase como completada", () => {
    const h = {
      ...vacio(),
      pedido: "AR.26.05450",
      fabricacion: [
        { of: "0233828", fin: "2026-11-12", cerrada: true },
        { of: "0233829", fin: "2026-11-11", cerrada: true },
        { of: "0233830", fin: null, cerrada: false },
      ],
    };
    const fabricado = calcularRecorrido(h, dia(14)).filas.find((f) => f.fase === "Fabricado")!;
    expect(fabricado).toMatchObject({ titulo: "Fabricado (3 OF)", estado: "2 de 3 con fecha" });
    expect(fabricado.puntos.map((p) => [p.fecha, p.grande])).toEqual([
      ["2026-11-11", false], ["2026-11-12", false],
    ]);
    expect(fabricado.grupos.flatMap((g) => g.registros)).toMatchObject([
      { referencia: "0233829", fecha: "2026-11-11" },
      { referencia: "0233828", fecha: "2026-11-12" },
      { referencia: "0233830", fecha: null, completo: false, aviso: "sin fecha de cierre en RPS" },
    ]);
  });

  test("Instalado agrupa por aviso y OF y conserva un solo registro para cada aviso que no tiene OF", () => {
    const p171 = { codigo: "P068171", codEstado: "P9", descripcion: null, creado: dia(5), cerrado: dia(8) };
    const p142 = { ...p171, codigo: "P068142", cerrado: dia(9) };
    const h: HechosRecorrido = {
      ...vacio(),
      instalacion: [
        { linea: "1", of: null, aviso: p171 },
        { linea: "2", of: "0233828", aviso: p171 },
        { linea: "3", of: null, aviso: p171 },
        { linea: "4", of: "0233828", aviso: p171 },
        { linea: "5", of: "0233829", aviso: p171 },
        { linea: "6", of: null, aviso: p142 },
        { linea: "7", of: null, aviso: p142 },
        { linea: "8", of: "0233830", aviso: null },
      ],
    };
    const instalado = calcularRecorrido(h, dia(14)).filas.find((f) => f.fase === "Instalado")!;
    expect(instalado.estado).toBe("3 de 4");
    expect(instalado.puntos.map((p) => p.registros.map((r) => r.referencia))).toEqual([
      ["0233828 · P068171", "0233829 · P068171"], ["P068142"],
    ]);
    expect(instalado.grupos.flatMap((g) => g.registros).map((r) => r.referencia)).toEqual([
      "0233828 · P068171", "0233829 · P068171", "P068142", "0233830",
    ]);
  });

  test("las fechas anteriores a la OF se explican en su fase y no cierran una entrega", () => {
    const h = simple();
    h.ofs[0].creada = dia(6);
    const r = calcularRecorrido(h, dia(10));
    for (const fase of ["Planteado", "Fabricado", "Entregado"]) {
      const f = r.filas.find((f) => f.fase === fase)!;
      expect(f.puntos).toEqual([]);
      expect(f.grupos[0].registros[0].aviso).toContain("Fecha incoherente en RPS");
    }
    expect(r.veredicto).toBeNull();
  });

  test("Planteado va OF a OF, un tramo por línea, y el punto del día los junta", () => {
    const h = simple();
    h.acciones.splice(1, 0, accion(2, "terminar_planteo", "B:05"), accion(3, "aprobar", "A:05"));
    const fila = calcularRecorrido(h, dia(10)).filas.find((f) => f.fase === "Planteado")!;
    expect(fila.grupos[0].registros.map((r) => [r.referencia, r.tramo, r.cuando, r.texto])).toEqual([
      ["A", "planteo", "→ 02/12", "Iván"], ["A", "revision", "03/12", "aprobada por Iván"],
      ["B", "planteo", "→ 02/12", "Iván"], ["B", "revision", "02/12 → 03/12", ""],
    ]);
    // La revisión de A va en su día, no en el que se mandó a revisar.
    expect(fila.puntos.map((p) => [p.fecha, p.registros.map((r) => `${r.referencia} ${r.tramo}`)])).toEqual([
      [dia(2), ["A planteo", "B planteo", "B revision"]], [dia(3), ["A revision"]],
    ]);
  });

  test("pedido de 2023 anterior a CoordinaOT y sin CreationTimestamp", () => {
    const h = { ...vacio(), fechaPedido: "2023-02-13", ofs: [{ of: "X", creada: null }], cierreOT: "2023-02-16" };
    const r = calcularRecorrido(h, dia(10));
    expect(r.filas.map((f) => f.fase)).toEqual(["Creado", "Pasado"]);
    expect(r.filas.map((f) => f.puntos[0].registros[0].texto)).toEqual(["Fecha del pedido en RPS", "Cierre de OT en RPS"]);
  });
});

describe("Planteado en tramos de planteo y revisión", () => {
  const paso = (d: number, hora: string, motivo: AccionRecorrido["motivo"], por: string, estado?: string, observacion: string | null = null): AccionRecorrido => ({
    fecha: dia(d), hora, motivo, por, tareas: motivo === "completar" ? [] : [{ ofId: "0234555:1", observacion, ...(estado ? { estado } : {}) }],
  });
  const lineas = (h: HechosRecorrido, hoy = dia(14)) => {
    const fila = calcularRecorrido(h, hoy).filas.find((f) => f.fase === "Planteado")!;
    return { fila, texto: fila.grupos.flatMap((g) => g.registros).map((r) => [r.tramo, r.cuando, r.texto].filter(Boolean).join(" | ")) };
  };

  test("la OF 0234555 del 09/12: recuperar y volver a pasar al momento no cuenta (Iván, 14/12)", () => {
    const h = vacio();
    h.ofs = [{ of: "0234555", creada: dia(4) }];
    h.acciones = [
      paso(9, "09:25", "empezar_planteo", "Iván Sánchez", "en_curso"), paso(9, "09:34", "terminar_planteo", "Iván Sánchez", "por_revisar"),
      paso(9, "10:23", "recuperar_planteo", "Iván Sánchez", "en_curso"), paso(9, "10:23", "terminar_planteo", "Iván Sánchez", "por_revisar"),
      paso(9, "10:40", "fichar", "Ángel García", "en_revision"), paso(9, "11:03", "aprobar", "Ángel García", "aprobada"),
      paso(9, "12:41", "recuperar_aprobada", "Iván Sánchez", "en_curso"), paso(9, "12:41", "terminar_planteo", "Iván Sánchez", "por_revisar"),
      paso(9, "13:32", "aprobar", "Ángel García", "aprobada"), paso(9, "13:41", "completar", "Iván Sánchez"),
    ];
    const { fila, texto } = lineas(h);
    expect(texto).toEqual([
      "planteo | 09/12 09:25 → 09:34 | Iván Sánchez",
      "revision | 09/12 11:03 | aprobada por Ángel García",
      "nota | ↩ Reabierta para corregir el 09/12 12:41 por Iván Sánchez",
      "revision | 09/12 13:32 | aprobada por Ángel García",
    ]);
    // Todo el mismo día: un punto con su fecha, sin barra.
    expect(fila.tramos).toEqual([]);
    expect(fila.puntos.map((p) => p.fecha)).toEqual([dia(9)]);
    expect(fila.grupos[0]).toMatchObject({ desde: dia(9), hasta: dia(9) });
    expect(fila.grupos[0].extra).toBeUndefined();
  });

  test("planteo de varios días con una devolución: barra del inicio al fin, partida en planteo y revisión", () => {
    const h = vacio();
    h.ofs = [{ of: "0234555", creada: dia(1) }];
    h.acciones = [
      paso(2, "09:10", "empezar_planteo", "Iván", "en_curso"), paso(3, "12:40", "terminar_planteo", "Iván", "por_revisar"),
      paso(3, "13:00", "fichar", "Ángel", "en_revision"),
      paso(4, "08:15", "devolver", "Ángel", "devuelta", "[2] Falta la cota del faldón"),
      paso(4, "08:20", "retomar", "Iván", "en_curso"), paso(4, "11:05", "terminar_planteo", "Iván", "por_revisar"),
      paso(5, "09:30", "aprobar", "Ángel", "aprobada"), paso(5, "10:00", "completar", "Iván"),
    ];
    const { fila, texto } = lineas(h);
    expect(texto).toEqual([
      "planteo | 02/12 09:10 → 03/12 12:40 | Iván",
      "revision | 04/12 08:15 | devuelta por Ángel",
      "nota | «Falta la cota del faldón»",
      "planteo | 04/12 08:15 → 11:05 | Iván",
      "revision | 05/12 09:30 | aprobada por Ángel",
    ]);
    expect(fila.grupos[0]).toMatchObject({ desde: dia(2), hasta: dia(5), extra: "2 planteos" });
    expect(fila.grupos[0].subtitulo).toContain("2 planteos · 1 devolución");
    expect(fila.tramos.map((t) => t.tono)).toEqual(["planteo", "revision"]);
    const fin = fila.tramos.at(-1)!;
    expect(fila.tramos[0].x).toBeCloseTo(fila.grupos[0].x0!);
    expect(fin.x + fin.ancho).toBeCloseTo(fila.grupos[0].x1!);
  });

  const fichaje = (rol: "plantear" | "revisar", d: number, de: string, a: string | null): HechosRecorrido["fichajes"][number] => ({
    of: "0234555", rol, desde: { fecha: dia(d), hora: de }, hasta: a ? { fecha: dia(d), hora: a } : null,
  });
  const barra = (fila: ReturnType<typeof lineas>["fila"]) => fila.tramos.map((t) => [t.tono, Math.round(t.x), Math.round(t.ancho)]);

  test("la espera a que revisen no es revisión: cada etapa en los días que se fichó (Iván, 23/12)", () => {
    const h = vacio();
    h.ofs = [{ of: "0234555", creada: dia(1) }];
    h.acciones = [
      paso(1, "09:00", "empezar_planteo", "Iván", "en_curso"), paso(1, "10:00", "terminar_planteo", "Iván", "por_revisar"),
      paso(3, "09:00", "fichar", "Ángel", "en_revision"), paso(3, "09:20", "aprobar", "Ángel", "aprobada"),
      paso(3, "10:00", "completar", "Iván"),
    ];
    const esperado = [["planteo", 0, 0], ["vacio", 0, 100], ["revision", 100, 0]];
    // Sin fichajes se sabe igual qué día se aprobó.
    expect(barra(lineas(h).fila)).toEqual(esperado);
    h.fichajes = [fichaje("plantear", 1, "09:00", "10:00"), fichaje("revisar", 3, "09:00", "09:20")];
    const { fila, texto } = lineas(h);
    expect(barra(fila)).toEqual(esperado);
    expect(texto).toEqual(["planteo | 01/12 09:00 → 10:00 | Iván", "revision | 03/12 09:00 → 09:20 | aprobada por Ángel"]);
  });

  test("dos días seguidos no se anuncian como «1 d sin actividad»", () => {
    const h = vacio();
    h.ofs = [{ of: "0234555", creada: dia(1) }];
    h.acciones = [
      paso(1, "09:00", "empezar_planteo", "Iván", "en_curso"), paso(1, "10:00", "terminar_planteo", "Iván", "por_revisar"),
      paso(2, "09:20", "aprobar", "Ángel", "aprobada"), paso(2, "10:00", "completar", "Iván"),
    ];
    expect(calcularRecorrido(h, dia(2)).hueco).toBeNull();
  });

  test("los días sin fichar quedan vacíos y los seguidos se juntan; el fichaje de otra OF u otro rol no cuenta", () => {
    const h = vacio();
    h.ofs = [{ of: "0234555", creada: dia(1) }];
    h.acciones = [
      paso(1, "08:00", "empezar_planteo", "Iván", "en_curso"), paso(5, "12:00", "terminar_planteo", "Iván", "por_revisar"),
      paso(5, "13:00", "fichar", "Ángel", "en_revision"), paso(5, "13:30", "aprobar", "Ángel", "aprobada"),
      paso(5, "14:00", "completar", "Iván"),
    ];
    h.fichajes = [
      fichaje("plantear", 1, "08:00", "09:00"), fichaje("plantear", 2, "08:00", "09:00"),
      fichaje("plantear", 5, "11:00", "12:00"), fichaje("revisar", 5, "13:00", "13:30"),
      { ...fichaje("plantear", 3, "08:00", "09:00"), of: "0234556" }, fichaje("revisar", 4, "08:00", "09:00"),
    ];
    expect(barra(lineas(h).fila)).toEqual([["planteo", 0, 25], ["vacio", 25, 75], ["planteo", 100, 0], ["revision", 100, 0]]);
  });

  test("mandado a revisar y sin tocar: la barra no crece, y el panel dice que espera", () => {
    const h = vacio();
    h.ofs = [{ of: "0234555", creada: dia(8) }];
    h.acciones = [paso(8, "09:00", "empezar_planteo", "Iván", "en_curso"), paso(8, "10:00", "terminar_planteo", "Iván", "por_revisar")];
    const { fila, texto } = lineas(h, dia(11));
    expect(fila.tramos).toEqual([]);
    expect(texto.at(-1)).toBe("revision | 08/12 10:00 → sigue | esperando revisión");
  });

  test("un planteo abierto llega hasta hoy solo si el reloj sigue corriendo", () => {
    const h = vacio();
    h.ofs = [{ of: "0234555", creada: dia(1) }];
    h.acciones = [paso(8, "09:00", "recuperar_pedido", "Iván", "en_curso")];
    const { fila, texto } = lineas(h, dia(11));
    expect(texto).toEqual(["planteo | 08/12 09:00 → sigue | Iván"]);
    expect(fila.grupos.at(-1)).toMatchObject({ desde: dia(8), hasta: dia(8) });
    h.fichajes = [fichaje("plantear", 10, "09:00", null)];
    expect(lineas(h, dia(11)).fila.grupos.at(-1)).toMatchObject({ desde: dia(10), hasta: dia(11) });
  });
});
