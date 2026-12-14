import Database from "better-sqlite3";
import { expect, test, vi } from "vitest";
import { GET } from "../../app/api/historial/[pedido]/recorrido/route";
import { calcularRecorrido } from "../recorrido-historial";
import { leerAccionesRecorrido } from "../server/estado-db";

test("SQLite lee el log por pedido y sección, ordena empates y conserva el pase original", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE acciones_log (id INTEGER PRIMARY KEY, ts TEXT, operario_id TEXT, motivo TEXT, detalle TEXT)");
    const insertar = db.prepare("INSERT INTO acciones_log (ts, operario_id, motivo, detalle) VALUES (?, ?, ?, ?)");
    const pedido = "AR.26.03453";
    const cambio = (ofId: string, observacion: string | null = null) => ({ ofId, observacion });
    const log = (ts: string, motivo: string, datos: object, por = "ivan") => insertar.run(ts, por, motivo, JSON.stringify(datos));
    log("2026-12-01", "terminar_planteo", { cambiosOF: [cambio("A:05"), cambio("X:05")] });
    log("2026-12-02", "devolver", { cambiosOF: [cambio("A:05", "[2] Revisar medidas")] }, "jaime");
    log("2026-12-02", "aprobar_corregida", { cambiosOF: [cambio("A:05")] });
    log("2026-12-03", "completar", { completarPedidoId: pedido, ofIdsPedido: ["A:05", "B:05"] });
    log("2026-12-04", "completar", { completarPedidoId: pedido, seccion: "diseno", ofIdsPedido: ["A:07"] });
    log("2026-12-05", "recuperar_pedido", { cambiosOF: [cambio("B:05")] });
    log("2026-12-06", "devolver_al_historial", { completarPedidoId: pedido, seccion: "ot", ofIdsPedido: ["B:05"] });
    log("2026-12-07", "recuperar_pedido", { cambiosOF: [cambio("A:07")] });
    log("2026-12-08", "completar", { completarPedidoId: "AR.26.12345", seccion: "ot" });
    insertar.run("2026-12-09", "ivan", "devolver", "{");

    const ot = leerAccionesRecorrido(pedido, "ot", { tareas: ["A:05"], otrasTareas: [], ofs: ["A"] }, db);
    expect(ot.map((a) => a.motivo)).toEqual([
      "terminar_planteo", "devolver", "aprobar_corregida", "completar", "recuperar_pedido", "devolver_al_historial",
    ]);
    expect(ot[0].tareas).toEqual([cambio("A:05")]);
    expect(ot[1]).toMatchObject({ operarioId: "jaime", tareas: [cambio("A:05", "[2] Revisar medidas")] });
    expect(ot[3].ts).toBe("2026-12-03");
    expect(ot[4].tareas).toEqual([cambio("B:05")]);
    expect(leerAccionesRecorrido(pedido, "diseno", { tareas: ["A:07"], otrasTareas: ["A:05"], ofs: ["A"] }, db).map((a) => a.motivo))
      .toEqual(["completar", "recuperar_pedido"]);
    expect(leerAccionesRecorrido("AR.26.00001", "ot", { tareas: [], otrasTareas: [], ofs: [] }, db)).toEqual([]);
  } finally {
    db.close();
  }
});

test("GET valida el código y sirve un recorrido mock con recuperación", async () => {
  vi.stubEnv("DATASOURCE", "mock");
  vi.stubEnv("COORDINA_LOGIN", "off");
  try {
    const leer = (pedido: string) => GET(new Request(`http://localhost/api/historial/${pedido}/recorrido?seccion=ot`), {
      params: Promise.resolve({ pedido }),
    });
    const r = await leer("AR.26.03453");
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    const hechos = await r.json();
    expect(hechos.pedido).toBe("AR.26.03453");
    const recorrido = calcularRecorrido(hechos, "2026-12-14");
    expect(recorrido.recuperaciones).toHaveLength(1);
    expect(recorrido.filas.map((f) => f.fase)).toEqual(["Creado", "Planteado", "Pasado", "Fabricado", "Entregado", "Instalado"]);
    expect(recorrido.veredicto).toMatchObject({ tarde: true });
    expect((await leer("invalido")).status).toBe(400);
    vi.stubEnv("COORDINA_LOGIN", "activo");
    const sinSesion = await leer("AR.26.03453");
    expect(sinSesion.status).toBe(401);
    expect(sinSesion.headers.get("Cache-Control")).toBe("no-store");
  } finally {
    vi.unstubAllEnvs();
  }
});
