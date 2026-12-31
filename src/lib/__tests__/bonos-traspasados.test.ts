import { beforeEach, describe, expect, it, vi } from "vitest";
import { claveBonoRps } from "../bonos";

// Qué se busca en RPS al confirmar traspasos. Se sustituyen las dos conexiones.
const enOlanet = vi.fn();
const enRps = vi.fn();
const parametros: Record<string, unknown> = {};

const pool = (query: (sql: string) => unknown, apuntar: boolean) => ({
  request: () => {
    const req = {
      input: (n: string, _tipo: unknown, v: unknown) => {
        if (apuntar) parametros[n] = v;
        return req;
      },
      query: async (sql: string) => ({ recordset: query(sql) }),
    };
    return req;
  },
});

vi.mock("../server/db", () => ({
  getPoolOlanet: async () => pool(enOlanet, false),
  getPool: async () => pool(enRps, true),
}));

const { bonosTraspasados } = await import("../server/olanet");

const fila = (id: number, of: string, horaini: number) => ({
  id, of, numope: "5", operario: "123", ini: new Date("2026-12-30T00:00:00Z"), horaini,
});
const clave = (of: string, horaini: number) =>
  claveBonoRps({ of, numope: "5", operario: "123", ini: "2026-12-30", horaini });

beforeEach(() => {
  for (const k of Object.keys(parametros)) delete parametros[k];
  enOlanet.mockReset().mockReturnValue([fila(1, "0234000", 800), fila(2, "0000001", 900), fila(3, "0234001", 1000)]);
  enRps.mockReset().mockReturnValue([{ doc: "1" }, { doc: "2" }]);
});

describe("bonosTraspasados", () => {
  const pedir = (solo?: Set<string>) => bonosTraspasados(["2026-12-30"], ["123"], "A-OTEC", solo);

  it("sin claves mira todos los de esos días", async () => {
    expect(await pedir()).toEqual(new Set([clave("0234000", 800), clave("0000001", 900)]));
  });

  it("con claves busca en RPS solo esos bonos y sus OF", async () => {
    expect(await pedir(new Set([clave("0234000", 800), clave("0234001", 1000)]))).toEqual(new Set([clave("0234000", 800)]));
    expect(Object.values(parametros).sort()).toEqual(["0234000", "0234001", "1", "3"]);
  });

  it("si OLANET no ha recogido ninguno de los pedidos, no pregunta a RPS", async () => {
    expect(await pedir(new Set([clave("0239999", 800)]))).toEqual(new Set());
    expect(enRps).not.toHaveBeenCalled();
  });
});
