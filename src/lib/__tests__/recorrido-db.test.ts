import Database from "better-sqlite3";
import { expect, test, vi } from "vitest";
import { GET } from "../../app/api/historial/[pedido]/recorrido/route";
import { calcularRecorrido } from "../recorrido-historial";
import { leerAccionesRecorrido, leerFichajesRecorrido } from "../server/estado-db";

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

test("SQLite trae los pasos que abren y deshacen tramos, con el estado en que queda la OF", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE acciones_log (id INTEGER PRIMARY KEY, ts TEXT, operario_id TEXT, motivo TEXT, detalle TEXT)");
    const insertar = db.prepare("INSERT INTO acciones_log (ts, operario_id, motivo, detalle) VALUES (?, ?, ?, ?)");
    const log = (ts: string, motivo: string, estado?: string) =>
      insertar.run(ts, "ivan", motivo, JSON.stringify({ cambiosOF: [{ ofId: "0234555:1", observacion: null, ...(estado ? { estado } : {}) }] }));
    log("2026-12-09T08:25:00.000Z", "empezar_planteo", "en_curso");
    log("2026-12-09T08:30:00.000Z", "fichar", "en_curso");
    log("2026-12-09T08:34:23.603Z", "terminar_planteo", "por_revisar");
    log("2026-12-09T09:23:48.816Z", "recuperar_planteo");
    log("2026-12-09T11:41:28.266Z", "recuperar_aprobada", "en_curso");
    log("2026-12-09T11:50:00.000Z", "asignar", "en_curso");
    const acciones = leerAccionesRecorrido("AR.26.05884", "ot", { tareas: ["0234555:1"], otrasTareas: [], ofs: ["0234555"] }, db);
    expect(acciones.map((a) => a.motivo)).toEqual(["empezar_planteo", "fichar", "terminar_planteo", "recuperar_planteo", "recuperar_aprobada"]);
    expect(acciones.map((a) => a.tareas[0].estado)).toEqual(["en_curso", "en_curso", "por_revisar", undefined, "en_curso"]);
  } finally {
    db.close();
  }
});

test("SQLite trae lo fichado en las tareas del pedido, traspasado o no, y salta filas corruptas", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE fichaje_intervalo (operario_id TEXT, of_ids TEXT, rol TEXT, inicio TEXT, fin TEXT, traspasado_at TEXT)");
    const insertar = db.prepare("INSERT INTO fichaje_intervalo VALUES ('ivan', ?, ?, ?, ?, ?)");
    insertar.run('["A:05","X:05"]', "plantear", "2026-12-22T08:00:00.000Z", "2026-12-22T09:00:00.000Z", "2026-12-22T10:00:00.000Z");
    insertar.run('["A:05"]', "revisar", "2026-12-23T08:00:00.000Z", null, null);
    insertar.run('["A:07"]', "plantear", "2026-12-23T08:00:00.000Z", null, null);
    insertar.run("{", "plantear", "2026-12-23T08:00:00.000Z", null, null);
    expect(leerFichajesRecorrido(["A:05"], db)).toEqual([
      { ofId: "A:05", rol: "plantear", inicio: "2026-12-22T08:00:00.000Z", fin: "2026-12-22T09:00:00.000Z" },
      { ofId: "A:05", rol: "revisar", inicio: "2026-12-23T08:00:00.000Z", fin: null },
    ]);
    expect(leerFichajesRecorrido([], db)).toEqual([]);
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
