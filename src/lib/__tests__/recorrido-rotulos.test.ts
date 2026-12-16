import { describe, expect, test } from "vitest";
import type { FilaRecorrido } from "../recorrido-historial";
import { colocarRotulos } from "../recorrido-rotulos";

const ANCHO = 500;
type Grupo = FilaRecorrido["grupos"][number];
const fila = (grupos: Partial<Grupo>[], tramosPorVuelta = 1): FilaRecorrido => ({
  fase: "Planteado", titulo: "Planteado", resumen: "",
  grupos: grupos.map((g, i) => ({ numero: i + 1, subtitulo: "", registros: [], ...g })),
  puntos: [],
  tramos: grupos.flatMap((g, i) => Array.from({ length: tramosPorVuelta }, () => ({
    vuelta: i + 1, x: g.x0 ?? 0, ancho: (g.x1 ?? 0) - (g.x0 ?? 0), tono: "planteo" as const,
  }))),
});
const barra = (x0: number, x1: number, extra?: string): Partial<Grupo> =>
  ({ desde: "2026-12-11", hasta: "2026-12-15", x0, x1, extra });
const punto = (x: number): Partial<Grupo> => ({ desde: "2026-12-15", hasta: "2026-12-15", x0: x, x1: x });
const texto = (f: FilaRecorrido, ancho = ANCHO) =>
  colocarRotulos(f, ancho).map((p) => `${p.lado}:${p.fechas}${p.extra ? ` · ${p.extra}` : ""}`);
const dentro = (f: FilaRecorrido, ancho = ANCHO) =>
  colocarRotulos(f, ancho).every((p) => p.desde >= -4 && p.hasta <= ancho + 6);

describe("rótulos del recorrido", () => {
  test("barra en medio: inicio a la izquierda y fin con el extra a la derecha", () => {
    expect(texto(fila([barra(30, 60, "2 planteos")]))).toEqual(["izq:11/12", "der:15/12 · 2 planteos"]);
  });

  test("barra desde el borde izquierdo: todo a la derecha", () => {
    expect(texto(fila([barra(0, 40, "2 planteos")]))).toEqual(["der:11/12 → 15/12 · 2 planteos"]);
  });

  test("barra que llega al borde derecho: todo a la izquierda", () => {
    expect(texto(fila([barra(60, 100, "2 planteos")]))).toEqual(["izq:11/12 → 15/12 · 2 planteos"]);
  });

  test("captura del 16/12: barra larga desde el inicio cerca del final, cae el extra y no se sale", () => {
    const f = fila([barra(0, 79.4, "2 planteos")], 3);
    expect(texto(f)).toEqual(["der:11/12 → 15/12"]);
    expect(dentro(f)).toBe(true);
  });

  test("sin sitio para el rango: queda la fecha final sola", () => {
    expect(texto(fila([barra(0, 88, "2 planteos")]))).toEqual(["der:15/12"]);
  });

  test("barra de borde a borde: no hay rótulo (sigue en el panel)", () => {
    expect(texto(fila([barra(0, 100, "2 planteos")]))).toEqual([]);
  });

  test("la fecha final sola nunca va a la izquierda", () => {
    for (let x1 = 0; x1 <= 100; x1 += 2) {
      for (const r of colocarRotulos(fila([barra(Math.max(0, x1 - 50), x1, "2 planteos")]), ANCHO)) {
        if (r.lado === "izq") expect(r.fechas).not.toBe("15/12");
      }
    }
  });

  test("punto pegado a la derecha va a la izquierda", () => {
    expect(texto(fila([punto(100)]))).toEqual(["izq:15/12"]);
    expect(texto(fila([punto(50)]))).toEqual(["der:15/12"]);
  });

  test("barra corta estirada: el rótulo empieza tras lo que se ve", () => {
    const [, der] = colocarRotulos(fila([barra(40, 40.2)], 3), ANCHO);
    expect(der.desde).toBeGreaterThanOrEqual(200 + 6 * 3 + 3 * 2);
  });

  test("segunda vuelta que pisaría la primera prueba otra variante en vez de desaparecer", () => {
    const f = fila([barra(10, 30), { ...barra(42, 60), desde: "2026-12-13" }]);
    const r = colocarRotulos(f, ANCHO);
    expect(r.filter((p) => p.clave.startsWith("2-")).length).toBeGreaterThan(0);
    for (let i = 1; i < r.length; i++) {
      if (r[i].clave[0] !== r[i - 1].clave[0]) expect(r[i].desde).toBeGreaterThanOrEqual(r[i - 1].hasta + 4);
    }
  });

  test("ningún caso se sale del carril, a cualquier ancho", () => {
    for (const ancho of [180, 260, 350, 500, 900]) {
      for (let a = 0; a <= 100; a += 5) {
        for (let b = a; b <= 100; b += 5) {
          expect(dentro(fila([barra(a, b, "3 planteos")], 3), ancho)).toBe(true);
          expect(dentro(fila([punto(a)]), ancho)).toBe(true);
        }
      }
    }
  });
});
