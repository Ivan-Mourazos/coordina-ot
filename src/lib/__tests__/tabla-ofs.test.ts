import { expect, test } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TablaOFs } from "../../components/FilaOF";
import { OPERARIOS, PEDIDOS } from "../mock";
import { hoyISO } from "../types";

const devuelta = PEDIDOS.flatMap((p) => p.ofs).find((of) => of.estado === "devuelta" && of.observacion)!;
const enRevision = PEDIDOS.flatMap((p) => p.ofs).find((of) => of.estado === "en_revision" && of.autorId && of.revisorId)!;

function pintar(props: Partial<Parameters<typeof TablaOFs>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(TablaOFs, { ofs: [devuelta, enRevision], operarios: OPERARIOS, hoy: hoyISO(), ...props }),
  );
}

test("los datos de prueba traen lo que el test necesita", () => {
  expect(devuelta).toBeDefined();
  expect(enRevision).toBeDefined();
});

test("una fila por OF, con nombres y no iniciales", () => {
  const html = pintar();
  expect(html).toContain(devuelta.codigo);
  expect(html).toContain(enRevision.codigo);
  const autor = OPERARIOS.find((o) => o.id === enRevision.autorId)!;
  expect(html).toContain(autor.nombre);
});

test("«Qué corregir» solo cuando se pide (Pendientes), no en Revisiones ni en la consulta", () => {
  expect(pintar()).not.toContain("Qué corregir");
  expect(pintar({ conDevolucion: true })).toContain("Qué corregir");
});

test("sin material (consulta sin login) no hay columna de material", () => {
  expect(pintar()).toContain(">Material<");
  expect(pintar({ sinMaterial: true })).not.toContain(">Material<");
});

test("en revisión, el color es del revisor y no del autor", () => {
  const html = pintar({ ofs: [enRevision] });
  const revisor = OPERARIOS.find((o) => o.id === enRevision.revisorId)!;
  const autor = OPERARIOS.find((o) => o.id === enRevision.autorId)!;
  expect(html).toMatch(new RegExp(`font-semibold[^"]*"[^>]*>${revisor.nombre}<`));
  expect(html).toMatch(new RegExp(`text-text-muted"[^>]*>${autor.nombre}<`));
});
