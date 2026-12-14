import { describe, expect, test } from "vitest";
import { calcularRecorrido, type AccionRecorrido, type HechosRecorrido } from "../recorrido-historial";

const dia = (d: number) => `2026-12-${String(d).padStart(2, "0")}`;
const accion = (d: number, motivo: AccionRecorrido["motivo"], ofId?: string, observacion: string | null = null): AccionRecorrido => ({
  fecha: dia(d), motivo, por: "Iván", tareas: ofId ? [{ ofId, observacion }] : [],
});
const vacio = (): HechosRecorrido => ({
  pedido: "AR.26.03453", fechaPedido: null, ofs: [], acciones: [], cierreOT: null,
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
    expect(planteado.puntos[0]).toMatchObject({ tono: "devuelta", registros: [{ referencia: "A" }, { aviso: "Medidas" }] });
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
    expect(r.filas.find((f) => f.fase === "Planteado")).toMatchObject({
      tramos: [{ vuelta: 2, tono: "recuperada" }],
      grupos: [{ numero: 1 }, { numero: 2, separador: "↺ Recuperado 07/12 por Iván · rectificar A" }],
    });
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

  test("los registros del mismo día y fila comparten punto, los de otra fecha quedan fuera del panel del punto", () => {
    const h = simple();
    h.acciones.splice(1, 0, accion(2, "terminar_planteo", "B:05"), accion(3, "aprobar", "A:05"));
    const fila = calcularRecorrido(h, dia(10)).filas.find((f) => f.fase === "Planteado")!;
    expect(fila.puntos.map((p) => p.registros.map((r) => r.referencia))).toEqual([["A", "B"], ["A"]]);
    expect(fila.grupos[0].registros).toHaveLength(3);
  });

  test("pedido de 2023 anterior a CoordinaOT y sin CreationTimestamp", () => {
    const h = { ...vacio(), fechaPedido: "2023-02-13", ofs: [{ of: "X", creada: null }], cierreOT: "2023-02-16" };
    const r = calcularRecorrido(h, dia(10));
    expect(r.filas.map((f) => f.fase)).toEqual(["Creado", "Pasado"]);
    expect(r.filas.map((f) => f.puntos[0].registros[0].texto)).toEqual(["Fecha del pedido en RPS", "Cierre de OT en RPS"]);
  });
});
