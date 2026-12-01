import { expect, test } from "vitest";
import { juntarAvisos } from "../avisos-produccion";

const of = (codigo: string, ...textos: string[]) => ({ codigo, textos });

test("el mismo aviso en todas las OF sale una vez y sin códigos", () =>
  expect(juntarAvisos([of("1", "VISITA MEDIR"), of("2", "VISITA MEDIR ")])?.linea).toBe("VISITA MEDIR"));

test("si no es de todas, dice de cuáles", () =>
  expect(juntarAvisos([of("1", "VISITA MEDIR"), of("2")])?.linea).toBe("VISITA MEDIR (1)"));

test("con tres OF o más, la línea dice cuántas y la ventana los códigos", () =>
  expect(juntarAvisos([of("1", "A"), of("2", "A"), of("3", "A"), of("4")])).toEqual({
    linea: "A (3 OF)",
    completo: "A (1, 2, 3)",
  }));

test("la misma OF en dos centros cuenta una vez", () =>
  expect(juntarAvisos([of("1", "A"), of("1", "A")])?.linea).toBe("A"));

test("sin avisos, nada", () => expect(juntarAvisos([of("1"), of("2", "  ")])).toBeNull());
