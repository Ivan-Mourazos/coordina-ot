import { describe, expect, it } from "vitest";
import { arcosDelAnillo, cargaDelAnillo, partirEquipo } from "../equipo";

const op = (id: string) => ({ id, nombre: id });

describe("partirEquipo", () => {
  it("separa a quien no tiene nada de quien sí, en el orden del tablero", () => {
    const ocupados = new Set(["jaime", "adrian"]);
    const { conTrabajo, libres } = partirEquipo(
      [op("alberto"), op("jaime"), op("tamara"), op("adrian")],
      (id) => ocupados.has(id),
    );
    expect(conTrabajo.map((o) => o.id)).toEqual(["jaime", "adrian"]);
    expect(libres.map((o) => o.id)).toEqual(["alberto", "tamara"]);
  });

  it("con todos ocupados no hay libres", () => {
    const { conTrabajo, libres } = partirEquipo([op("a"), op("b")], () => true);
    expect(conTrabajo).toHaveLength(2);
    expect(libres).toEqual([]);
  });

  it("con nadie ocupado, todos van a libres y no queda ninguna tarjeta", () => {
    const { conTrabajo, libres } = partirEquipo([op("a"), op("b")], () => false);
    expect(conTrabajo).toEqual([]);
    expect(libres.map((o) => o.id)).toEqual(["a", "b"]);
  });
});

describe("cargaDelAnillo", () => {
  const grupos = [
    { id: "devuelta", label: "A corregir", color: "#rojo", items: [{ id: "p1", atrasado: false }] },
    { id: "sinEmpezar", label: "Sin empezar", color: "#gris", items: [] },
    {
      id: "planteando",
      label: "Planteando",
      color: "#verde",
      items: [
        { id: "p2", atrasado: true },
        { id: "p3", atrasado: false },
      ],
    },
  ];

  it("fuera, sus fases con algo y en el orden de la sección; dentro, lo que revisa", () => {
    const c = cargaDelAnillo({ revisiones: [{ id: "r1", atrasado: false }], grupos, colorRevisar: "#violeta" });
    expect(c.propios.map((t) => [t.id, t.n, t.color])).toEqual([
      ["devuelta", 1, "#rojo"],
      ["planteando", 2, "#verde"],
    ]);
    expect(c.revisar).toEqual({ id: "revisar", label: "Le toca revisar", color: "#violeta", n: 1 });
  });

  it("cuenta los atrasados de los dos lados", () => {
    const c = cargaDelAnillo({ revisiones: [{ id: "r1", atrasado: true }], grupos, colorRevisar: "#v" });
    expect(c.tarde).toBe(2);
  });

  it("un pedido que plantea y también revisa cuenta UNA vez, en el total y en los atrasados", () => {
    const c = cargaDelAnillo({ revisiones: [{ id: "p2", atrasado: true }], grupos, colorRevisar: "#v" });
    expect(c.tarde).toBe(1);
    expect(c.total).toBe(3);
  });

  it("el total suma todo lo de su panel: sus pedidos y los que revisa", () => {
    const c = cargaDelAnillo({ revisiones: [{ id: "r1", atrasado: false }], grupos, colorRevisar: "#v" });
    expect(c.total).toBe(4);
  });

  it("sin nada, ni tramos ni revisión", () => {
    expect(cargaDelAnillo({ revisiones: [], grupos: [], colorRevisar: "#v" })).toEqual({
      propios: [],
      revisar: null,
      total: 0,
      tarde: 0,
    });
  });
});

describe("arcosDelAnillo", () => {
  const opciones = { hueco: 8, minimo: 16 };
  const largo = (a: { desde: number; hasta: number }) => a.hasta - a.desde;

  it("un solo tramo da la vuelta entera", () => {
    expect(arcosDelAnillo([5], opciones)).toEqual([{ desde: 0, hasta: 360 }]);
  });

  it("reparte en proporción y la suma con los huecos es una vuelta", () => {
    const a = arcosDelAnillo([1, 3], opciones);
    expect(largo(a[1]) / largo(a[0])).toBeCloseTo(3);
    expect(a.reduce((s, x) => s + largo(x), 0) + 8 * 2).toBeCloseTo(360);
  });

  it("el tramo pequeño no baja del mínimo", () => {
    const a = arcosDelAnillo([1, 27], opciones);
    expect(largo(a[0])).toBeCloseTo(16);
    expect(a.reduce((s, x) => s + largo(x), 0) + 8 * 2).toBeCloseTo(360);
  });

  it("sin pedidos, sin arcos", () => {
    expect(arcosDelAnillo([], opciones)).toEqual([]);
    expect(arcosDelAnillo([0, 0], opciones)).toEqual([]);
  });
});
