import { afterAll, beforeAll, expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { FilaReservaRps } from "../server/reservas-db";

let dir: string;
let mod: typeof import("../server/reservas-db");

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "coordina-reservas-"));
  process.env.COORDINA_DB_PATH = path.join(dir, "test.db");
  mod = await import("../server/reservas-db");
});
afterAll(() => {
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows/WAL: best effort */ }
});

const fila = (over: Partial<FilaReservaRps> = {}): FilaReservaRps => ({
  idMaterial: "0A1B-GUID",
  pedido: "AR.26.05330 ",
  of: "0233559 ",
  material: "TAPON  PLASTICO ",
  cantidad: 4,
  reservada: 4,
  ...over,
});

test("guarda cuándo se vio reservada, lo máximo y cuándo dejó de estar", () => {
  expect(mod.reservasDePedido("AR.26.05330")).toEqual({ porOF: {}, registroDesde: null });

  mod.aplicarFotoReservas([fila({ reservada: 4 }), fila({ idMaterial: "OTRA", material: "LONA", cantidad: 10, reservada: 6 })], "2026-12-01T08:00:00.000Z");
  // La segunda vuelta: el tapón baja a 1 (se gastó una parte) y la lona ya no está.
  mod.aplicarFotoReservas([fila({ reservada: 1 })], "2026-12-01T08:10:00.000Z");

  const r = mod.reservasDePedido("AR.26.05330");
  expect(r.registroDesde).toBe("2026-12-01T08:00:00.000Z");
  expect(r.porOF["0233559"]).toEqual([
    { of: "0233559", material: "LONA", cantidad: 10, reservada: 6, desde: "2026-12-01T08:00:00.000Z", hasta: "2026-12-01T08:10:00.000Z" },
    { of: "0233559", material: "TAPON PLASTICO", cantidad: 4, reservada: 4, desde: "2026-12-01T08:00:00.000Z", hasta: null },
  ]);
});

test("una línea que vuelve a reservarse se da otra vez por viva", () => {
  mod.aplicarFotoReservas([fila(), fila({ idMaterial: "OTRA", material: "LONA", cantidad: 10, reservada: 2 })], "2026-12-01T08:20:00.000Z");
  const lona = mod.reservasDePedido("AR.26.05330").porOF["0233559"].find((l) => l.material === "LONA");
  expect(lona).toMatchObject({ hasta: null, reservada: 6, desde: "2026-12-01T08:00:00.000Z" });
});

test("otro pedido no ve nada de este", () => {
  expect(mod.reservasDePedido("AR.26.00001").porOF).toEqual({});
});
