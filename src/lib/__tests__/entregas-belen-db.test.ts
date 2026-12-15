import { afterEach, expect, test, vi } from "vitest";
import type sql from "mssql";

const { getPool } = vi.hoisted(() => ({ getPool: vi.fn() }));
vi.mock("../server/db", () => ({ getPool }));
import { articuloConCantidad, leerEntregasBelen } from "../server/entregas-belen-db";

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

test("una fila por OF con la línea pendiente de entregar, recortada y con la fecha solicitada", async () => {
  vi.stubEnv("DATASOURCE", "rps");
  const query = vi.fn().mockImplementation(async (q: string) => q.includes("PendingDelivery = 0") ? { recordset: [] } : { recordset: [{
    codigo: " AR.26.05272 ", of: "0233424 ", cliente: "PALETS CERVELO, S. L. ,", prioridad: 2, cantidad: 2,
    articulo: "CAMTELTOLMOT ", articuloDescripcion: "CAMBIO DE TELA", formaEntrega: "INSTALAR", rotulacion: "  ",
    fSol: new Date("2026-11-12T00:00:00Z"), cantidadOF: 2, subidas: null,
  }] });
  getPool.mockResolvedValue({ request: () => ({ query, input: vi.fn() }) } as unknown as sql.ConnectionPool);
  expect(await leerEntregasBelen()).toEqual([{
    codigo: "AR.26.05272", of: "0233424", cliente: "PALETS CERVELO, S. L. ,", prioridad: 2, articulo: "2 × CAMTELTOLMOT",
    articuloDescripcion: "CAMBIO DE TELA", formaEntrega: "INSTALAR", rotulacion: null, fechaEntrega: "2026-11-12",
    cantidad: 2, subidas: 0,
  }]);
  // Solo lo pendiente de entregar y de AR, SA y BE.
  expect(query.mock.calls[0][0]).toMatch(/PendingDelivery = 1/);
  expect(query.mock.calls[0][0]).toMatch(/'SA\.%'/);
  // Las visitas (TP y COT) no cuentan como tarea por acabar (Belén, 03/12/2026).
  expect(query.mock.calls[0][0]).toMatch(/NOT EXISTS[\s\S]*MANMaintenanceWarning[\s\S]*'001-tp'/);
});

// Belén, 09/12/2026: AR.26.05874 (recoge en nave) no salía por fecha solicitada.
// Su albarán se hizo el 04/12 con la OF sin acabar y RPS dio la línea por
// entregada (PendingDelivery = 0), pero el cliente no se la había llevado.
// En «recoge en nave» la entrega es la salida de almacén, no el albarán.
test("recoge en nave albaranado pero sin salir del almacén sigue pendiente", async () => {
  vi.stubEnv("DATASOURCE", "rps");
  const fila = (codigo: string, idLinea: string, cantidad: number) => ({
    codigo, of: "0234535", cliente: "FRANCISCO GOMEZ", prioridad: 2, cantidad, articulo: "VINILO",
    articuloDescripcion: null, formaEntrega: "RECOGE EN NAVE", rotulacion: null,
    fSol: new Date("2026-12-10T00:00:00Z"), cantidadOF: cantidad, subidas: null, idLinea,
  });
  const inputs: unknown[][] = [];
  const query = vi.fn().mockImplementation(async (q: string) => {
    if (q.includes("STKWarehouseMovement")) return { recordset: [{ idLinea: "L2", salida: 2 }, { idLinea: "L3", salida: 1 }] };
    if (q.includes("IDFormaEntrega = '001-04'")) return { recordset: [fila("AR.26.05874", "L1", 1), fila("AR.26.05622", "L2", 2), fila("AR.26.09999", "L3", 3)] };
    return { recordset: [] };
  });
  const request = () => ({ query, input: (...a: unknown[]) => { inputs.push(a); } });
  getPool.mockResolvedValue({ request } as unknown as sql.ConnectionPool);
  const filas = await leerEntregasBelen();
  // L1 no ha salido; L2 salió entera; L3 salió a medias (1 de 3).
  expect(filas.map((f) => f.codigo)).toEqual(["AR.26.05874", "AR.26.09999"]);
  const sqlRecoge = query.mock.calls.map((c) => c[0] as string).find((q) => q.includes("IDFormaEntrega = '001-04'"))!;
  expect(sqlRecoge).toMatch(/IDFormaEntrega = '001-04'/);
  expect(sqlRecoge).toMatch(/DeliveredQuantity > 0/);
  // Los ids de línea van tipados como varchar: sin tipo, nvarchar anula el índice.
  expect(inputs.length).toBe(3);
  expect(inputs.every((a) => a.length === 3)).toBe(true);
});

// Belén, 15/12/2026: AR.26.05771 (enviar por transporte) tenía albarán y
// salida de almacén del 10/12 con cortar, soldar y costura sin hacer.
test("albaranado sin fabricar sigue pendiente con cualquier forma de entrega, solo en Arzúa", async () => {
  vi.stubEnv("DATASOURCE", "rps");
  const query = vi.fn().mockImplementation(async (q: string) => q.includes("<> '001-04'") ? { recordset: [{
    codigo: "AR.26.05771", of: "0234380", cliente: "JOSE PORTASOVA, S.L.", prioridad: 2, cantidad: 1, articulo: "LONA",
    articuloDescripcion: null, formaEntrega: "ENVIAR POR TRANSPORTE", rotulacion: null,
    fSol: new Date("2026-12-17T00:00:00Z"), cantidadOF: 1, subidas: null,
  }] } : { recordset: [] });
  getPool.mockResolvedValue({ request: () => ({ query, input: vi.fn() }) } as unknown as sql.ConnectionPool);
  expect((await leerEntregasBelen()).map((f) => [f.codigo, f.fechaEntrega])).toEqual([["AR.26.05771", "2026-12-17"]]);
  const sqlSinFabricar = query.mock.calls.map((c) => c[0] as string).find((q) => q.includes("<> '001-04'"))!;
  expect(sqlSinFabricar).toMatch(/PendingDelivery = 0[\s\S]*DeliveredQuantity > 0/);
  expect(sqlSinFabricar).toMatch(/ped\.CodOrder LIKE 'AR\.%'\s/);
  // «Materiales» abierta no basta para seguir en la lista.
  expect(sqlSinFabricar).toMatch(/NOT LIKE 'MATERIALES%'/);
  // Y la consulta de lo pendiente no cambia.
  expect(query.mock.calls.find((c) => String(c[0]).includes("PendingDelivery = 1"))![0]).not.toMatch(/MATERIALES/);
});

test("sin recoge en nave albaranados no se consultan los movimientos", async () => {
  vi.stubEnv("DATASOURCE", "rps");
  const query = vi.fn().mockResolvedValue({ recordset: [] });
  getPool.mockResolvedValue({ request: () => ({ query, input: vi.fn() }) } as unknown as sql.ConnectionPool);
  expect(await leerEntregasBelen()).toEqual([]);
  expect(query.mock.calls.some((c) => String(c[0]).includes("STKWarehouseMovement"))).toBe(false);
});

test("el artículo con sus unidades, sin ceros de sobra", () => {
  expect(articuloConCantidad(1, "CARPRECT2")).toBe("1 × CARPRECT2");
  expect(articuloConCantidad(29.9, "REJILLA")).toBe("29,9 × REJILLA");
  expect(articuloConCantidad(null, "X")).toBe("X");
  expect(articuloConCantidad(3, null)).toBeNull();
});
