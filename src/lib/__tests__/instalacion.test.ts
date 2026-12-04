import { describe, expect, test, vi } from "vitest";
import type sql from "mssql";
import { estadoInstalacion, textoEstadoAviso, type AvisoInstalacion } from "../instalacion";
import { leerInstalacionPedido, listaInstalaciones } from "../server/instalacion-db";

const aviso = (codigo: string, codEstado: string, creado: string, cerrado: string | null = null, descripcion: string | null = null): AvisoInstalacion =>
  ({ codigo, codEstado, descripcion, creado, cerrado });

describe("estado de la instalación de un pedido", () => {
  test("sin avisos: «Sin aviso»", () => {
    expect(estadoInstalacion([])).toMatchObject({ estado: "Sin aviso", tono: "aviso", aviso: null, instalado: null, avisos: 0 });
  });

  test("FINALIZADA (P9): instalado, el día del cierre", () => {
    expect(estadoInstalacion([aviso("I1", "P9", "2026-11-10", "2026-11-20", "FINALIZADA")]))
      .toMatchObject({ estado: "Instalado", tono: "ok", instalado: "2026-11-20" });
  });

  test("CREADO (P0): por instalar", () => {
    expect(estadoInstalacion([aviso("I1", "P0", "2026-11-10")])).toMatchObject({ estado: "Por instalar", tono: "aviso", instalado: null });
  });

  test("los que no se hicieron: el texto de RPS entero y el corto para la cabecera", () => {
    expect(textoEstadoAviso(aviso("I1", "55", "2026-11-10", null, "TRABAJO NO HECHO. PEDIDO.")))
      .toEqual({ estado: "Trabajo no hecho. pedido", corto: "No hecho", tono: "error" });
    expect(textoEstadoAviso(aviso("I1", "3", "2026-11-10", null, "NO FUE POR CAUSA TGM")))
      .toEqual({ estado: "No fue por causa TGM", corto: "No fue por nosotros", tono: "error" });
    // Un estado nuevo en RPS: su texto, sin inventar.
    expect(textoEstadoAviso(aviso("I1", "99", "2026-11-10", null, "OTRA COSA"))).toEqual({ estado: "Otra cosa", corto: "Otra cosa", tono: "error" });
  });

  test("varios avisos: manda el último creado", () => {
    const e = estadoInstalacion([
      aviso("I1", "P9", "2026-10-01", "2026-10-05"),
      aviso("I2", "55", "2026-11-01", null, "TRABAJO NO HECHO. PEDIDO."),
      aviso("I3", "P0", "2026-11-15"),
    ]);
    expect(e).toMatchObject({ estado: "Por instalar", instalado: null, avisos: 3 });
    expect(e.aviso?.codigo).toBe("I3");
  });

  test("el «no hecho» viejo se queda abierto: si después se finalizó otro, está instalado", () => {
    expect(estadoInstalacion([
      aviso("I1", "55", "2026-10-01", null, "TRABAJO NO HECHO. PEDIDO."),
      aviso("I2", "P9", "2026-10-20", "2026-11-02"),
    ])).toMatchObject({ estado: "Instalado", instalado: "2026-11-02" });
  });

  test("el mismo día, el de código mayor", () => {
    expect(estadoInstalacion([aviso("P068200", "P0", "2026-11-20"), aviso("P068150", "P9", "2026-11-20", "2026-11-21")]).aviso?.codigo).toBe("P068200");
  });

  test("los descartados solo si no hay otro", () => {
    expect(estadoInstalacion([
      aviso("I2", "P9", "2026-10-20", "2026-11-02"),
      aviso("I3", "7", "2026-11-20"),
    ])).toMatchObject({ estado: "Instalado", instalado: "2026-11-02" });
    expect(estadoInstalacion([aviso("I3", "7", "2026-11-20")])).toMatchObject({ estado: "Descartado", tono: "neutro" });
  });
});

function poolCon(...recordsets: Record<string, unknown>[][]) {
  const query = vi.fn().mockResolvedValue({ recordsets, recordset: recordsets[0] });
  const request = () => {
    const r = { input: () => r, query };
    return r;
  };
  return { pool: { request } as unknown as sql.ConnectionPool, query };
}

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("cabecera del pedido", () => {
  test("sin líneas a instalar ni avisos: no sale", async () => {
    const { pool } = poolCon([{ instalar: 0 }], []);
    expect(await leerInstalacionPedido(pool, "AR.26.00001")).toBeUndefined();
  });

  test("a instalar y sin aviso: «Sin aviso»", async () => {
    const { pool } = poolCon([{ instalar: 1 }], []);
    expect(await leerInstalacionPedido(pool, "AR.26.00001")).toMatchObject({ estado: "Sin aviso" });
  });

  test("con aviso, aunque la línea no diga instalar", async () => {
    const { pool } = poolCon([{ instalar: 0 }], [
      { IDOrder: "1", codigo: " I9 ", codEstado: "P9", descripcion: "FINALIZADA", creado: d("2026-11-10"), cerrado: d("2026-11-12") },
    ]);
    expect(await leerInstalacionPedido(pool, "AR.26.00001")).toMatchObject({ estado: "Instalado", instalado: "2026-11-12", aviso: { codigo: "I9" } });
  });
});

describe("lista «Instalaciones»", () => {
  const hoy = new Date("2026-12-04T10:00:00Z");
  const ped = (IDOrder: string, falta: number, solicitada: string | null = null) =>
    ({ IDOrder, pedido: `AR.26.0000${IDOrder} `, cliente: "CLIENTE", falta, solicitada: solicitada ? d(solicitada) : null });
  const av = (IDOrder: string, codEstado: string, creado: string, cerrado: string | null = null, descripcion: string | null = null) =>
    ({ IDOrder, codigo: `I${IDOrder}${codEstado}`, codEstado, descripcion, creado: d(creado), cerrado: cerrado ? d(cerrado) : null });

  test("qué sale y en qué orden", async () => {
    const { pool } = poolCon(
      [
        ped("1", 0), // instalado hace poco → sale, al final
        ped("2", 0), // instalado hace más de 60 días → no sale
        ped("3", 1, "2026-12-10"), // por instalar
        ped("4", 0), // sin aviso y ya albaranado → no se puede saber, no sale
        ped("5", 1, "2026-12-01"), // sin aviso y falta albaranar → sale
        ped("6", 0), // trabajo no hecho → sale el primero, en amarillo
        ped("7", 1, "2026-12-05"), // por instalar, solicitada antes que el 3
      ],
      [
        av("1", "P9", "2026-11-20", "2026-11-25"),
        av("2", "P9", "2026-08-01", "2026-08-10"),
        av("3", "P0", "2026-11-28"),
        av("6", "55", "2026-11-15", null, "TRABAJO NO HECHO. PEDIDO."),
        av("7", "P0", "2026-11-28"),
      ],
    );
    const filas = await listaInstalaciones(pool, hoy);
    expect(filas.map((f) => [f.pedido, f.estado])).toEqual([
      ["AR.26.00006", "No hecho"],
      ["AR.26.00007", "Por instalar"],
      ["AR.26.00003", "Por instalar"],
      ["AR.26.00005", "Sin aviso"],
      ["AR.26.00001", "Instalado"],
    ]);
    expect(filas[0]).toMatchObject({ amarilla: 1, albaran: "Hecho", instalado: null, avisoCreado: "2026-11-15" });
    expect(filas[3]).toMatchObject({ amarilla: null, albaran: "Pendiente", aviso: null, avisoCreado: null });
    expect(filas[4]).toMatchObject({ instalado: "2026-11-25", of: null });
    expect(filas.every((f) => !("orden" in f))).toBe(true);
  });
});
