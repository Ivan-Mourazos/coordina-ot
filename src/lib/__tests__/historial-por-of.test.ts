import { describe, expect, test } from "vitest";
import type { HistorialOF } from "../historial";
import { agruparPorOF } from "../historial-centros";

const entrada = (codigo: string, centro: HistorialOF["centro"], extra: Partial<HistorialOF> = {}): HistorialOF => ({
  codigo, descripcion: "LONA", centro, tiempoImputadoMin: 10, quien: [], ...extra,
});

describe("desplegado del Historial por OF", () => {
  test("cada OF una vez, con sus centros y la sección consultada primero", () => {
    const grupos = agruparPorOF([
      entrada("0229339", "taller", { tiempoImputadoMin: 1430 }),
      entrada("0229339", "diseno", { tiempoImputadoMin: 8 }),
      entrada("0229342", "taller"),
      entrada("0229339", "ot", { tiempoImputadoMin: 103 }),
      entrada("0229338", "ot"),
    ], "diseno");
    expect(grupos.map((g) => g.codigo)).toEqual(["0229338", "0229339", "0229342"]);
    expect(grupos[1].entradas.map((e) => e.centro)).toEqual(["diseno", "ot", "taller"]);
    // Los minutos no se mezclan: cada entrada conserva los suyos.
    expect(grupos[1].entradas.map((e) => e.tiempoImputadoMin)).toEqual([8, 103, 1430]);
  });

  test("descripción y texto de venta de la primera entrada que los tenga", () => {
    const [g] = agruparPorOF([
      entrada("0230001", "ot", { descripcion: " " }),
      entrada("0230001", "taller", { descripcion: "LONA TECHO", detalleVenta: "Lona 4x3" }),
    ], "ot");
    expect(g.descripcion).toBe("LONA TECHO");
    expect(g.detalleVenta).toBe("Lona 4x3");
  });

  test("ordena los códigos por número, con los ceros de delante intactos", () => {
    expect(agruparPorOF([entrada("0011", "ot"), entrada("10", "ot"), entrada("9", "ot")], "ot").map((g) => g.codigo))
      .toEqual(["9", "10", "0011"]);
  });
});
