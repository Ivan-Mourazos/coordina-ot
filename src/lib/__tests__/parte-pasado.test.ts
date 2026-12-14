import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  aplicarDescartes,
  agruparAvisos,
  avisaPartePasado,
  esDescartable,
  identidadAviso,
  pedidoFueraDelTablero,
  type AvisoSuelto,
} from "../notificaciones";

// ─── Parte re-escaneado en un pedido ya pasado ───────────────────────────────
// Fuera del tablero no hay fila que lleve el distintivo, así que la campana
// avisa con lo que la web recuerda del pedido cuando estaba vivo: en qué lista
// estuvo y quién llevaba sus OF.

let dir: string;
let db: typeof import("../server/scan-db");
let estado: typeof import("../server/estado-db");

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "coordina-parte-pasado-"));
  process.env.COORDINA_DB_PATH = path.join(dir, "test.db");
  estado = await import("../server/estado-db");
  db = await import("../server/scan-db");
});

afterAll(() => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows mantiene abierto el handle del WAL; limpieza best effort.
  }
});

beforeEach(() => {
  estado.getDb().prepare("DELETE FROM pedido_scan").run();
  estado.getDb().prepare("DELETE FROM pedido_scan_seccion").run();
});

const HOY = "2026-12-14T09:00:00.000Z";
// Seis meses antes de HOY, como `desdeVigilancia` (comprobado abajo).
const DESDE = new Date(Date.parse(HOY) - 183 * 86_400_000).toISOString();

/** Un pedido vivo en OT con su parte ya mirado y luego re-escaneado. */
function reescaneado(codigo: string, autores: string[], vivoAt = HOY) {
  db.registrarPedidos([codigo], vivoAt);
  db.registrarVivosDeSeccion("ot", [{ codigo, autores }], vivoAt);
  db.anotarVistazo(codigo, { mtimeMs: 1000, huella: "aaaaaaaaaaaaaaaa1" }, vivoAt);
  db.anotarVistazo(codigo, { mtimeMs: 2000, huella: "bbbbbbbbbbbbbbbb2" }, vivoAt);
}

describe("partesPasadosDeSeccion", () => {
  test("un pedido pasado con el parte re-escaneado sale con sus autores", () => {
    reescaneado("AR.26.00001", ["tamara", "ivan", "tamara"]);
    expect(db.partesPasadosDeSeccion("ot", new Set(), DESDE)).toEqual([
      { codigo: "AR.26.00001", marca: "bbbbbbbbbbbb", autores: ["ivan", "tamara"] },
    ]);
  });

  test("si sigue vivo en la lista no sale: ese ya lleva su distintivo", () => {
    reescaneado("AR.26.00001", ["tamara"]);
    expect(db.partesPasadosDeSeccion("ot", new Set(["AR.26.00001"]), DESDE)).toEqual([]);
  });

  test("es de la lista donde estuvo, no de las demás", () => {
    reescaneado("AR.26.00001", ["tamara"]);
    expect(db.partesPasadosDeSeccion("diseno", new Set(), DESDE)).toEqual([]);
  });

  test("«Ya lo he visto» lo apaga para todos", () => {
    reescaneado("AR.26.00001", ["tamara"]);
    expect(db.parteSinVer("AR.26.00001")).toBe(true);
    expect(db.marcarVisto("AR.26.00001")).toBe(true);
    expect(db.partesPasadosDeSeccion("ot", new Set(), DESDE)).toEqual([]);
    expect(db.parteSinVer("AR.26.00001")).toBe(false);
  });

  test("lo visto vivo hace más de seis meses ya no avisa", () => {
    reescaneado("AR.26.00001", ["tamara"], "2026-05-01T09:00:00.000Z");
    expect(db.partesPasadosDeSeccion("ot", new Set(), DESDE)).toEqual([]);
  });
});

describe("registrarVivosDeSeccion", () => {
  const leer = () =>
    estado.getDb().prepare("SELECT autores, vivo_at FROM pedido_scan_seccion WHERE pedido = 'AR.1'").get() as
      | { autores: string; vivo_at: string }
      | undefined;

  test("en una vuelta normal no reescribe nada", () => {
    db.registrarVivosDeSeccion("ot", [{ codigo: "AR.1", autores: ["tamara"] }], "2026-12-14T09:00:00.000Z");
    db.registrarVivosDeSeccion("ot", [{ codigo: "AR.1", autores: ["tamara"] }], "2026-12-14T09:30:00.000Z");
    expect(leer()).toEqual({ autores: '["tamara"]', vivo_at: "2026-12-14T09:00:00.000Z" });
  });

  test("con más de una hora, o con otros autores, sí", () => {
    db.registrarVivosDeSeccion("ot", [{ codigo: "AR.1", autores: ["tamara"] }], "2026-12-14T09:00:00.000Z");
    db.registrarVivosDeSeccion("ot", [{ codigo: "AR.1", autores: ["tamara"] }], "2026-12-14T10:30:00.000Z");
    expect(leer()?.vivo_at).toBe("2026-12-14T10:30:00.000Z");
    db.registrarVivosDeSeccion("ot", [{ codigo: "AR.1", autores: ["ivan"] }], "2026-12-14T10:31:00.000Z");
    expect(leer()).toEqual({ autores: '["ivan"]', vivo_at: "2026-12-14T10:31:00.000Z" });
  });
});

describe("la vigilancia se limita a seis meses", () => {
  test("se miran los vivos y los pasados hace menos de seis meses, no los viejos", () => {
    db.registrarPedidos(["VIVO", "RECIENTE", "VIEJO", "SIN_LISTA"], "2026-01-10T09:00:00.000Z");
    db.registrarVivosDeSeccion("ot", [{ codigo: "VIVO", autores: [] }], HOY);
    db.registrarVivosDeSeccion("ot", [{ codigo: "RECIENTE", autores: [] }], "2026-10-01T09:00:00.000Z");
    db.registrarVivosDeSeccion("ot", [{ codigo: "VIEJO", autores: [] }], "2026-04-01T09:00:00.000Z");
    // Apuntado antes de que se guardara la lista: cuenta desde que entró en
    // la vigilancia, y enero queda fuera de la ventana.
    expect(new Set(db.pedidosParaRevisar(10, DESDE))).toEqual(new Set(["VIVO", "RECIENTE"]));
  });

  test("sin lista guardada, un pedido apuntado hace poco sigue vigilado", () => {
    db.registrarPedidos(["NUEVO"], "2026-12-01T09:00:00.000Z");
    expect(db.pedidosParaRevisar(10, DESDE)).toEqual(["NUEVO"]);
  });

  test("la ventana es de seis meses contados desde hoy", () => {
    expect(db.desdeVigilancia(new Date(HOY))).toBe(DESDE);
  });
});

describe("avisaPartePasado", () => {
  test("suena a quien llevaba sus OF y no a los demás", () => {
    const parte = { autores: ["tamara", "ivan"] };
    expect(avisaPartePasado(parte, "tamara")).toBe(true);
    expect(avisaPartePasado(parte, "ivan")).toBe(true);
    expect(avisaPartePasado(parte, "adrian")).toBe(false);
    expect(avisaPartePasado(parte, null)).toBe(false);
  });

  test("sin autor, suena a todo el equipo", () => {
    expect(avisaPartePasado({ autores: [] }, "adrian")).toBe(true);
    expect(avisaPartePasado({ autores: [] }, "tamara")).toBe(true);
  });
});

describe("el aviso en la campana", () => {
  const aviso = (marca: string): AvisoSuelto => ({
    pedido: pedidoFueraDelTablero("AR.26.00001"),
    of: null,
    tipo: "partePasado",
    clave: `parte:${marca}`,
  });

  test("se quita de mi campana sin tragarse el re-escaneo siguiente", () => {
    const [hoy] = agruparAvisos([aviso("bbbbbbbbbbbb")]);
    expect(esDescartable(hoy)).toBe(true);
    const quitado = identidadAviso(hoy, "ot");
    expect(aplicarDescartes([hoy], [quitado], "ot").visibles).toEqual([]);
    const [manana] = agruparAvisos([aviso("cccccccccccc")]);
    expect(aplicarDescartes([manana], [quitado], "ot").visibles).toEqual([manana]);
  });
});
