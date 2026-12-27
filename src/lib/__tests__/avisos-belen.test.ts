import { describe, expect, test } from "vitest";
import { avisosPorPedido, resumenAviso } from "../avisos-belen";
import type { NotaPedido } from "../nota-pedido";

const nota = (id: number, pedido: string, creadoAt: string, extra: Partial<NotaPedido> = {}): NotaPedido =>
  ({ id, pedido, operarioId: "ot1", texto: `nota ${id}`, creadoAt, editadoAt: null, para: [], enConsultaPublica: false, menciones: [], autor: "OT", ...extra }) as NotaPedido;

const NOTAS = [
  nota(1, "AR.1", "2026-11-10T08:00:00Z"),
  nota(2, "AR.1", "2026-11-12T09:00:00Z"),
  nota(3, "AR.2", "2026-11-12T10:00:00Z"),
  nota(4, "AR.1", "2026-11-12T11:00:00Z"),
  nota(5, "AR.3", "2026-11-12T08:00:00Z", { avisoAt: "2026-11-10T08:00:00Z" }),
  nota(7, "AR.4", "2026-11-10T08:00:00Z", { avisoAt: "2026-11-12T08:30:00Z" }),
];

test("un aviso por pedido, el más reciente arriba; manda la hora del aviso", () => {
  expect(avisosPorPedido(NOTAS).map((x) => [x.pedido, x.notas.map((n) => n.id)])).toEqual([
    ["AR.1", [4, 2, 1]],
    ["AR.2", [3]],
    ["AR.4", [7]],
    ["AR.3", [5]],
  ]);
});

describe("resumen del aviso", () => {
  const yo = ["persona:belen", "seccion:produccion"];
  test("te nombran a ti: persona, aunque también nombren a tu sección", () => {
    expect(resumenAviso({ menciones: [{ tipo: "seccion", id: "produccion" }, { tipo: "persona", id: "belen" }] }, yo)).toEqual({ tono: "persona", accion: "te menciona" });
  });
  test("te responden: persona", () => {
    expect(resumenAviso({ menciones: [], respondeA: "belen" }, yo)).toEqual({ tono: "persona", accion: "te responde" });
  });
  test("nombran a tu sección: sección, con su nombre", () => {
    expect(resumenAviso({ menciones: [{ tipo: "seccion", id: "produccion" }] }, yo)).toEqual({ tono: "seccion", accion: "menciona a Producción" });
  });
  test("solo para ti, o nombran a otro: para", () => {
    expect(resumenAviso({ menciones: [] }, yo).tono).toBe("para");
    expect(resumenAviso({ menciones: [{ tipo: "persona", id: "ivan" }] }, yo)).toEqual({ tono: "para", accion: "te deja una nota" });
  });
});
