import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { OF, Pedido } from "../types";

// ─── Una OF que llega a un pedido que ya lleva alguien ───────────────────────
// AR.26.06003 (15/12/2026): Tamara cogió el pedido cuando su pantalla solo
// tenía la 0234794; la 0234795 llegó al rato, salió en «Sin asignar» como un
// pedido libre y la cogió Jaime. Iván: que avise, pero que la pueda coger otro.

vi.mock("../data", () => ({ getTablero: vi.fn() }));
vi.mock("../server/olanet-outbox", () => ({ encolarFinalizacion: vi.fn() }));
vi.mock("../server/impresion-cola", () => ({ prepararImpresion: vi.fn(), modoImpresion: vi.fn(() => "activo") }));
vi.mock("../server/correo-cola", () => ({ prepararCorreo: vi.fn(), modoCorreo: vi.fn(() => "activo"), prepararCorreoStock: vi.fn() }));

let dir: string;
let route: typeof import("../../app/api/estado/route");
let estadoDb: typeof import("../server/estado-db");
let overlayMod: typeof import("../server/overlay");
let fases: typeof import("../fases-tablero");

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "coordina-llegada-"));
  process.env.COORDINA_DB_PATH = path.join(dir, "test.db");
  route = await import("../../app/api/estado/route");
  estadoDb = await import("../server/estado-db");
  overlayMod = await import("../server/overlay");
  fases = await import("../fases-tablero");
});

afterAll(() => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows mantiene abierto el handle del WAL; limpieza best effort.
  }
});

const snap = (ofId: string, autorId: string | null) => ({
  ofId, autorId, revisorId: null, estado: "pendiente", observacion: null,
});

const coger = (quien: string, ofIds: string[], ofsVistas?: Record<string, string[]>) =>
  route.POST(new Request("http://x/api/estado", {
    method: "POST",
    body: JSON.stringify({
      motivo: "asignar", operarioId: quien, seccion: "ot",
      cambiosOF: ofIds.map((id) => snap(id, quien)),
      previosOF: ofIds.map((id) => snap(id, null)),
      ...(ofsVistas ? { ofsVistas } : {}),
    }),
  }));

function of(id: string): OF {
  return {
    id, codigo: id, descripcion: "x", familia: "TOLDO", piezas: 1, autorId: null, revisorId: null,
    estado: "pendiente", fichandoRol: null, tiempoEstimadoMin: 0, tiempoPlanteoMin: 0, tiempoRevisionMin: 0,
  };
}

function pedido(id: string, ofIds: string[]): Pedido {
  return {
    id, codigo: id, cliente: "CLI", situacion: "procesado", fechaSolicitud: "2026-12-15",
    fechaPlanificacion: "2026-12-20", fechaEntrega: "2026-12-30", prioridad: 2,
    ofs: ofIds.map(of), accent: "ninguno", lineas: 1, croquis: false,
  };
}

/** Cómo sale el pedido del servidor ahora mismo, con lo guardado encima. */
const tablero = (p: Pedido) =>
  overlayMod.aplicarOverlay({ operarios: [], pedidos: [p] }, estadoDb.leerOverlay("ot")).pedidos[0];

test("la OF que llega después de coger el pedido sale como nueva, con quién lleva el resto", async () => {
  // 08:49: la pantalla de Tamara solo tiene la primera OF.
  expect((await coger("tamara", ["06003-a:5"], { "AR-06003": ["06003-a:5"] })).status).toBe(200);
  // Al rato llega la segunda.
  const p = tablero(pedido("AR-06003", ["06003-a:5", "06003-b:5"]));
  expect(p.ofsLlegadas).toEqual(["06003-b:5"]);
  const llegadas = fases.ofsLlegadasSinDueno(p);
  expect(llegadas.ofs.map((o) => o.id)).toEqual(["06003-b:5"]);
  expect(llegadas.duenos).toEqual(["tamara"]);
});

test("la puede coger otra persona, y entonces el aviso se apaga", async () => {
  // Sin conflicto: la OF nueva no era de nadie.
  expect((await coger("jaime", ["06003-b:5"], { "AR-06003": ["06003-a:5", "06003-b:5"] })).status).toBe(200);
  const p = tablero(pedido("AR-06003", ["06003-a:5", "06003-b:5"]));
  expect(p.ofs.find((o) => o.id === "06003-b:5")?.autorId).toBe("jaime");
  expect(p.ofsLlegadas).toBeUndefined();
  expect(fases.ofsLlegadasSinDueno(p).ofs).toEqual([]);
});

test("dejar libre a propósito una OF que ya estaba en pantalla no avisa", async () => {
  // Tamara se queda una de dos y deja la otra para un compañero.
  expect((await coger("tamara", ["rep-a:5"], { "AR-REPARTO": ["rep-a:5", "rep-b:5"] })).status).toBe(200);
  expect(tablero(pedido("AR-REPARTO", ["rep-a:5", "rep-b:5"])).ofsLlegadas).toBeUndefined();
});

test("un pedido que nadie ha cogido en CoordinaOT no avisa de nada", () => {
  expect(tablero(pedido("AR-NUEVO", ["nuevo-a:5", "nuevo-b:5"])).ofsLlegadas).toBeUndefined();
});

test("las OF vistas se suman: volver a asignar con menos en pantalla no olvida las de antes", async () => {
  expect((await coger("ivan", ["suma-a:5"], { "AR-SUMA": ["suma-a:5", "suma-b:5"] })).status).toBe(200);
  expect((await coger("ivan", ["suma-a:5"], { "AR-SUMA": ["suma-a:5"] })).status).toBe(200);
  expect(estadoDb.leerOverlay("ot").ofsVistas?.get("AR-SUMA")).toEqual(new Set(["suma-a:5", "suma-b:5"]));
});

test("quitar el autor no apunta nada como visto", async () => {
  const res = await route.POST(new Request("http://x/api/estado", {
    method: "POST",
    body: JSON.stringify({
      motivo: "asignar", operarioId: "ivan", seccion: "ot",
      cambiosOF: [snap("quita-a:5", null)],
      previosOF: [snap("quita-a:5", null)],
      ofsVistas: { "AR-QUITA": ["quita-a:5"] },
    }),
  }));
  expect(res.status).toBe(200);
  expect(estadoDb.leerOverlay("ot").ofsVistas?.has("AR-QUITA")).toBe(false);
});
