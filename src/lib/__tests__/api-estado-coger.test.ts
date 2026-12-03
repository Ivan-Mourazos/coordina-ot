import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// ─── Dos personas cogiendo el mismo pedido: gana la primera ──────────────────
// Iván, 03/12/2026: «coges un pedido y al rato ves que pone otro autor». El
// tablero se refrescaba cada 30 s y el servidor guardaba lo último que llegaba.
// Ahora quien pone autor dice de quién creía que era la OF, y si ya es de otro
// no se guarda nada.

vi.mock("../data", () => ({ getTablero: vi.fn() }));
vi.mock("../server/olanet-outbox", () => ({ encolarFinalizacion: vi.fn() }));
vi.mock("../server/impresion-cola", () => ({ prepararImpresion: vi.fn(), modoImpresion: vi.fn(() => "activo") }));
vi.mock("../server/correo-cola", () => ({ prepararCorreo: vi.fn(), modoCorreo: vi.fn(() => "activo"), prepararCorreoStock: vi.fn() }));

let dir: string;
let route: typeof import("../../app/api/estado/route");
let cambios: typeof import("../../app/api/tablero/cambios/route");
let estadoDb: typeof import("../server/estado-db");

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "coordina-coger-"));
  process.env.COORDINA_DB_PATH = path.join(dir, "test.db");
  route = await import("../../app/api/estado/route");
  cambios = await import("../../app/api/tablero/cambios/route");
  estadoDb = await import("../server/estado-db");
});

afterAll(() => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows mantiene abierto el handle del WAL; limpieza best effort.
  }
});

const of = (ofId: string, autorId: string | null) => ({
  ofId, autorId, revisorId: null, estado: "pendiente", observacion: null,
});

const coger = (quien: string, ofId: string, creiaDe: string | null, motivo = "asignar") =>
  route.POST(new Request("http://x/api/estado", {
    method: "POST",
    body: JSON.stringify({
      motivo, operarioId: quien, seccion: "ot",
      cambiosOF: [of(ofId, quien)],
      previosOF: [of(ofId, creiaDe)],
    }),
  }));

const autorDe = (ofId: string) => estadoDb.leerOverlay("ot").ofs.get(ofId)?.autorId ?? null;

test("el segundo que coge una OF libre con la pantalla sin refrescar no se la quita al primero", async () => {
  expect((await coger("jaime", "choque-1", null)).status).toBe(200);
  const res = await coger("ivan", "choque-1", null);
  expect(res.status).toBe(409);
  expect((await res.json()).conflictos).toEqual([{ ofId: "choque-1", autorId: "jaime", nombre: expect.any(String) }]);
  expect(autorDe("choque-1")).toBe("jaime");
});

test("si en un lote una ya es de otro, no se guarda ninguna", async () => {
  expect((await coger("jaime", "lote-b", null)).status).toBe(200);
  const res = await route.POST(new Request("http://x/api/estado", {
    method: "POST",
    body: JSON.stringify({
      motivo: "asignar", operarioId: "ivan", seccion: "ot",
      cambiosOF: [of("lote-a", "ivan"), of("lote-b", "ivan")],
      previosOF: [of("lote-a", null), of("lote-b", null)],
    }),
  }));
  expect(res.status).toBe(409);
  expect(autorDe("lote-a")).toBeNull();
  expect(autorDe("lote-b")).toBe("jaime");
});

test("coger a sabiendas la OF de un compañero sigue funcionando", async () => {
  expect((await coger("jaime", "traspaso-1", null)).status).toBe(200);
  expect((await coger("ivan", "traspaso-1", "jaime", "traspaso")).status).toBe(200);
  expect(autorDe("traspaso-1")).toBe("ivan");
});

test("tampoco se puede coger a sabiendas si entretanto pasó a un tercero", async () => {
  expect((await coger("jaime", "tercero-1", null)).status).toBe(200);
  expect((await coger("tamara", "tercero-1", "jaime", "traspaso")).status).toBe(200);
  expect((await coger("ivan", "tercero-1", "jaime", "traspaso")).status).toBe(409);
  expect(autorDe("tercero-1")).toBe("tamara");
});

test("devolverla a la bandeja no se bloquea", async () => {
  expect((await coger("jaime", "soltar-1", null)).status).toBe(200);
  const res = await route.POST(new Request("http://x/api/estado", {
    method: "POST",
    body: JSON.stringify({
      motivo: "asignar", operarioId: "ivan", seccion: "ot",
      cambiosOF: [of("soltar-1", null)], previosOF: [of("soltar-1", null)],
    }),
  }));
  expect(res.status).toBe(200);
  expect(autorDe("soltar-1")).toBeNull();
});

test("cada guardado cambia el número que preguntan los demás navegadores", async () => {
  const leer = async () => ((await cambios.GET(new Request("http://x/api/tablero/cambios")).json()) as { v: string }).v;
  const antes = await leer();
  await coger("jaime", "aviso-1", null);
  expect(await leer()).not.toBe(antes);
});
