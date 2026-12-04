import { describe, expect, test, vi } from "vitest";
import type sql from "mssql";
import { estadoInstalacion, resumenInstalacion, textoEstadoAviso, type AvisoInstalacion, type EstadoInstalacion } from "../instalacion";
import { instalacionPorOF, listaInstalaciones } from "../server/instalacion-db";

const aviso = (codigo: string, codEstado: string, creado: string, cerrado: string | null = null, descripcion: string | null = null): AvisoInstalacion =>
  ({ codigo, codEstado, descripcion, creado, cerrado });

describe("estado de la instalación de una OF", () => {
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

describe("en el pedido: la de cada OF", () => {
  const fila = (cod: string, instalar: number, a: Partial<Record<"codigo" | "codEstado" | "descripcion", string>> & { creado?: string; cerrado?: string } = {}) => ({
    cod, instalar,
    codigo: a.codigo ?? null, codEstado: a.codEstado ?? null, descripcion: a.descripcion ?? null,
    creado: a.creado ? d(a.creado) : null, cerrado: a.cerrado ? d(a.cerrado) : null,
  });

  test("AR.26.05572: una OF instalada y la otra por instalar, cada una con su aviso", () => {
    const m = instalacionPorOF([
      fila("0234010 ", 1, { codigo: "P068228", codEstado: "P9", creado: "2026-11-16", cerrado: "2026-12-01" }),
      fila("0234027", 1, { codigo: "P068367", codEstado: "P0", creado: "2026-12-03" }),
    ]);
    expect(m.get("0234010")).toMatchObject({ estado: "Instalado", instalado: "2026-12-01" });
    expect(m.get("0234027")).toMatchObject({ estado: "Por instalar", aviso: { codigo: "P068367" } });
  });

  test("sin forma de instalar ni aviso, la OF no sale; a instalar sin aviso, «Sin aviso»", () => {
    const m = instalacionPorOF([fila("1", 0), fila("2", 1)]);
    expect(m.has("1")).toBe(false);
    expect(m.get("2")).toMatchObject({ estado: "Sin aviso" });
  });
});

describe("resumen de la cabecera", () => {
  const e = (a: AvisoInstalacion | null): EstadoInstalacion => estadoInstalacion(a ? [a] : []);
  const instalada = e(aviso("P068228", "P9", "2026-11-16", "2026-12-01"));
  const pendiente = e(aviso("P068367", "P0", "2026-12-03"));
  const noHecha = e(aviso("P1", "55", "2026-11-01", null, "TRABAJO NO HECHO. PEDIDO."));

  test("ninguna OF se instala: no sale", () => {
    expect(resumenInstalacion([])).toBeNull();
  });

  test("todas instaladas: «Instalado», el día de la última", () => {
    expect(resumenInstalacion([{ of: "A", instalacion: instalada }, { of: "B", instalacion: e(aviso("X", "P9", "2026-11-01", "2026-11-20")) }]))
      .toMatchObject({ corto: "Instalado", tono: "ok", sub: "El 01/12/26" });
  });

  test("unas sí y otras no: «1 de 2» y cuál falta; al pasar el ratón, cada OF", () => {
    expect(resumenInstalacion([{ of: "0234010", instalacion: instalada }, { of: "0234027", instalacion: pendiente }])).toEqual({
      corto: "1 de 2",
      tono: "aviso",
      sub: "Falta 0234027",
      titulo: "0234010: instalada el 01/12/26 (P068228)\n0234027: por instalar (P068367)",
    });
  });

  test("ninguna instalada: lo de la que peor va", () => {
    expect(resumenInstalacion([{ of: "A", instalacion: pendiente }, { of: "B", instalacion: noHecha }]))
      .toMatchObject({ corto: "No hecho", tono: "error", sub: "2 OF sin instalar" });
    expect(resumenInstalacion([{ of: "A", instalacion: pendiente }])).toMatchObject({ corto: "Por instalar", sub: "Aviso P068367 del 03/12/26" });
  });
});

describe("lista «Instalaciones»: una fila por OF", () => {
  const hoy = new Date("2026-12-04T10:00:00Z");
  const lin = (IDOrderLine: string, IDOrder: string, of: string | null, falta: number, solicitada: string | null = null) =>
    ({ IDOrderLine, IDOrder, pedido: `AR.26.0000${IDOrder} `, cliente: "CLIENTE", of, falta, solicitada: solicitada ? d(solicitada) : null });
  const av = (IDOrderLine: string, codEstado: string, creado: string, cerrado: string | null = null, descripcion: string | null = null) =>
    ({ IDOrderLine, codigo: `I${IDOrderLine}${codEstado}`, codEstado, descripcion, creado: d(creado), cerrado: cerrado ? d(cerrado) : null });

  test("qué sale y en qué orden", async () => {
    const { pool } = poolCon(
      [
        lin("1", "1", "0000001", 0), // instalada hace poco → al final
        lin("2", "1", "0000002", 1, "2026-12-10"), // mismo pedido, por instalar
        lin("3", "1", null, 1), // sin OF en un pedido con OF → no sale
        lin("4", "2", "0000004", 0), // instalada hace más de 60 días → no
        lin("5", "3", "0000005", 0), // sin aviso y albaranada → no se puede saber
        lin("6", "4", "0000006", 1, "2026-12-01"), // sin aviso y falta albaranar → sí
        lin("7", "5", "0000007", 0), // no hecho → la primera, en amarillo
        lin("8", "6", null, 1, "2026-12-05"), // pedido sin ninguna OF → sí, sin OF
      ],
      [
        av("1", "P9", "2026-11-20", "2026-11-25"),
        av("2", "P0", "2026-11-28"),
        av("3", "P0", "2026-11-28"),
        av("4", "P9", "2026-08-01", "2026-08-10"),
        av("7", "55", "2026-11-15", null, "TRABAJO NO HECHO. PEDIDO."),
        av("8", "P0", "2026-11-29"),
      ],
    );
    const filas = await listaInstalaciones(pool, hoy);
    expect(filas.map((f) => [f.pedido, f.of, f.estado])).toEqual([
      ["AR.26.00005", "0000007", "No hecho"],
      ["AR.26.00006", null, "Por instalar"],
      ["AR.26.00001", "0000002", "Por instalar"],
      ["AR.26.00004", "0000006", "Sin aviso"],
      ["AR.26.00001", "0000001", "Instalado"],
    ]);
    expect(filas[0]).toMatchObject({ amarilla: 1, albaran: "Hecho", instalado: null, avisoCreado: "2026-11-15", solicitada: null });
    expect(filas[3]).toMatchObject({ amarilla: null, albaran: "Pendiente", aviso: null, avisoCreado: null });
    expect(filas[4]).toMatchObject({ instalado: "2026-11-25", clave: "1" });
    expect(filas.every((f) => !("orden" in f))).toBe(true);
  });
});
