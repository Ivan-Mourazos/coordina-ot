import { beforeEach, expect, test, vi } from "vitest";

// La campana pide sus avisos con el lector de la sesión: qué notas van con
// cada uno lo decide la base (notas-db, probado aparte). Aquí solo se mira que
// la ruta pase el lector correcto y no mande nada sin él.

const { lectorDePeticion, leerAvisosNotasSinVer, soloConSesion } = vi.hoisted(() => ({
  lectorDePeticion: vi.fn(),
  leerAvisosNotasSinVer: vi.fn(),
  soloConSesion: vi.fn(),
}));
vi.mock("../server/sesion", () => ({ soloConSesion }));
vi.mock("../server/lector-sesion", () => ({ lectorDePeticion }));
vi.mock("../server/notas-db", () => ({ leerAvisosNotasSinVer, marcarNotasVistas: vi.fn() }));
import { GET } from "../../app/api/notas-recientes/route";
import { VENTANA_AVISOS_DIAS } from "../avisos";

beforeEach(() => {
  soloConSesion.mockReturnValue(null);
  leerAvisosNotasSinVer.mockReset();
  leerAvisosNotasSinVer.mockReturnValue([{ id: 7, operarioId: "ivan" }]);
});

test("devuelve los avisos del lector de la sesión, sin caché", async () => {
  const lector = { id: "belen", destinos: ["persona:belen", "seccion:produccion"] };
  lectorDePeticion.mockReturnValue(lector);
  const r = GET(new Request("http://local/api/notas-recientes"));
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(leerAvisosNotasSinVer).toHaveBeenCalledWith(lector, VENTANA_AVISOS_DIAS);
  const d = await r.json();
  expect(d.avisos.map((n: { id: number }) => n.id)).toEqual([7]);
  expect(d.destinos).toEqual(lector.destinos);
});

test("sin lector (login apagado) no hay avisos", async () => {
  lectorDePeticion.mockReturnValue(null);
  expect((await GET(new Request("http://local/api/notas-recientes")).json()).avisos).toEqual([]);
  expect(leerAvisosNotasSinVer).not.toHaveBeenCalled();
});

test("sin sesión no se leen notas", () => {
  const corte = new Response(null, { status: 401 });
  soloConSesion.mockReturnValue(corte);
  expect(GET(new Request("http://local/api/notas-recientes"))).toBe(corte);
  expect(leerAvisosNotasSinVer).not.toHaveBeenCalled();
});
