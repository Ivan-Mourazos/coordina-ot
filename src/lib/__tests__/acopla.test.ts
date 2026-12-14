import { beforeEach, describe, expect, test, vi } from "vitest";
import { olvidarPedidosAcopla, pedidoEnAcopla } from "../server/acopla";
import { botonAbrirAcopla } from "../herramientas";

const respuesta = (status: number) => new Response(null, { status });

describe("pedidoEnAcopla", () => {
  beforeEach(() => olvidarPedidosAcopla());

  test("sí, si lo tiene en remolques; pregunta sin puntos", async () => {
    const pedir = vi.fn(async (url: string) => respuesta(url.includes("/remolques/pedidos/AR2605925") ? 200 : 404));
    expect(await pedidoEnAcopla("AR.26.05925", pedir)).toBe(true);
    expect(pedir.mock.calls.map(([url]) => url)).toEqual([
      "http://192.168.0.90:4400/api/reviews/AR2605925",
      "http://192.168.0.90:4400/api/remolques/pedidos/AR2605925",
    ]);
  });

  test("no, si ninguna de las tres lo tiene", async () => {
    const pedir = vi.fn(async () => respuesta(404));
    expect(await pedidoEnAcopla("AR.26.05925", pedir)).toBe(false);
    expect(pedir).toHaveBeenCalledTimes(3);
  });

  test("null si ACOPLA no contesta", async () => {
    const pedir = vi.fn(async () => {
      throw new Error("caído");
    });
    expect(await pedidoEnAcopla("AR.26.05925", pedir)).toBeNull();
  });

  test("recuerda el sí y vuelve a preguntar el no al rato", async () => {
    let t = 0;
    const ahora = () => t;
    const si = vi.fn(async () => respuesta(200));
    await pedidoEnAcopla("AR.26.00001", si, ahora);
    await pedidoEnAcopla("AR.26.00001", si, ahora);
    expect(si).toHaveBeenCalledTimes(1);

    const no = vi.fn(async () => respuesta(404));
    await pedidoEnAcopla("AR.26.00002", no, ahora);
    t = 3 * 60_000;
    await pedidoEnAcopla("AR.26.00002", no, ahora);
    expect(no).toHaveBeenCalledTimes(6);
  });
});

test("botonAbrirAcopla abre el pedido en la bandeja de Pedidos", () => {
  expect(botonAbrirAcopla("AR.26.05925")).toEqual({ modo: "abrir", url: "http://192.168.0.90:4400/?revisar=AR2605925" });
});
