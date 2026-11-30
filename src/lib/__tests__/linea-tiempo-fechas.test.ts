import { expect, test } from "vitest";
import { lineaTiempo, pctSolicitada } from "../linea-tiempo";

const pedido = {
  fechaCreacion: "2026-11-01",
  fechaPlanificacion: "2026-11-11",
  fechaFabricacion: "2026-11-21",
  fechaEntrega: "2026-12-01",
  fechaComprometida: "2026-12-11",
};
const HOY = "2026-11-15";

test("la comprometida solo entra en la línea si se pide", () => {
  expect(lineaTiempo(pedido, HOY).hitos.map((h) => h.clave)).not.toContain("comprometida");
  const l = lineaTiempo(pedido, HOY, { conComprometida: true });
  expect(l.hitos.find((h) => h.clave === "comprometida")).toMatchObject({ iso: "2026-12-11", pct: 100 });
  // Con ella la escala llega más lejos: la solicitada ya no está al final.
  expect(l.hitos.find((h) => h.clave === "solicitada")!.pct).toBe(75);
});

test("las fechas apagadas no se pintan y la escala se rehace con las que quedan", () => {
  const l = lineaTiempo(pedido, HOY, { conComprometida: true, ocultos: new Set(["creacion", "comprometida"]) });
  expect(l.hitos.map((h) => [h.clave, h.pct])).toEqual([
    ["planificacion", 0],
    ["fabricacion", 50],
    ["solicitada", 100],
  ]);
  // Hoy (15/11) cae entre la planificada y la fabricación de la nueva escala.
  expect(l.hoyPct).toBe(20);
});

test("con todas apagadas se ignora: una línea sin fechas no dice nada", () => {
  const todas = new Set(["creacion", "planificacion", "fabricacion", "solicitada"] as const);
  expect(lineaTiempo(pedido, HOY, { ocultos: todas }).hitos).toHaveLength(4);
});

test("una sola fecha encendida va en medio y no rompe la escala", () => {
  const l = lineaTiempo(pedido, HOY, { ocultos: new Set(["creacion", "planificacion", "fabricacion"]) });
  expect(l.hitos).toEqual([expect.objectContaining({ clave: "solicitada", pct: 50 })]);
  expect(Number.isFinite(l.hoyPct)).toBe(true);
});

test("con comprometida, la meta es ella: corte de la línea y días para la entrega", () => {
  const l = lineaTiempo(pedido, HOY, { conComprometida: true });
  expect(pctSolicitada(l.hitos)).toBe(100);
  expect(l.diasParaEntrega).toBe(26); // 15/11 → 11/12
  // Apagada en la leyenda, vuelve a mandar la solicitada.
  const sin = lineaTiempo(pedido, HOY, { conComprometida: true, ocultos: new Set(["comprometida"]) });
  expect(sin.diasParaEntrega).toBe(16); // 15/11 → 01/12
});
