import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sql from "mssql";
import { describe, expect, it, vi } from "vitest";
import { huellaSql, medirConsultas, normalizarSql, objetoSql } from "../server/medir-consultas.js";

describe("normalizarSql", () => {
  it("iguala la misma consulta con otros valores", () => {
    const a = normalizarSql("SELECT * FROM CPRMOTask WHERE OF = 'AR.26.1' AND n = 3");
    const b = normalizarSql("select  * FROM CPRMOTask\n WHERE OF = N'BR.26.99' AND n = 145 -- nota");
    expect(a.toLowerCase()).toBe(b.toLowerCase());
  });

  it("iguala listas de parámetros de distinta longitud", () => {
    const a = normalizarSql("SELECT 1 FROM X WHERE id IN (@id0, @id1)");
    const b = normalizarSql("SELECT 1 FROM X WHERE id IN (@id0, @id1, @id2, @id3)");
    expect(a).toBe(b);
    expect(huellaSql(a)).toBe(huellaSql(b));
  });
});

describe("objetoSql", () => {
  it("saca la primera tabla o vista", () => {
    expect(objetoSql("SELECT a FROM dbo.TGM_PENDIENTE_OT WITH (NOLOCK)")).toBe("dbo.TGM_PENDIENTE_OT");
    expect(objetoSql("UPDATE [scg_Fases] SET x = 0")).toBe("scg_Fases");
    expect(objetoSql("INSERT INTO sch_RPS_bonos (a) VALUES (?)")).toBe("sch_RPS_bonos");
  });
});

describe("medirConsultas", () => {
  it("apunta cada consulta sin cambiar su resultado ni sus errores", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "consultas-"));
    const proto = sql.Request.prototype as unknown as Record<string, unknown>;
    const original = proto.query;
    let falla = false;
    proto.query = vi.fn(async function (this: sql.Request) {
      // Como mssql en modo stream: filas sueltas, el error si lo hay, y `done`.
      if (this.stream) {
        this.emit("row", { a: 1 });
        this.emit("row", { a: 2 });
        this.emit("row", { a: 3 });
        if (falla) this.emit("error", new Error("se cortó"));
        this.emit("done", { rowsAffected: [3] });
        return undefined;
      }
      if (falla) throw new Error("se cayó");
      return { recordsets: [[{ a: 1 }, { a: 2 }]], recordset: [{ a: 1 }, { a: 2 }], rowsAffected: [2] };
    });
    vi.useFakeTimers({ toFake: ["setInterval"] });
    try {
      medirConsultas({ web: "Prueba", dir });
      const req = new sql.Request();
      const res = await req.query("SELECT a FROM CPRMOTask WHERE b = 'x'");
      expect(res.recordset).toHaveLength(2);
      falla = true;
      await expect(req.query("SELECT a FROM CPRMOTask WHERE b = 'y'")).rejects.toThrow("se cayó");

      // En modo stream: mismas filas para quien escucha, y sin dejar oyentes.
      const lanzarStream = async () => {
        const s = new sql.Request();
        s.stream = true;
        const filas: unknown[] = [];
        const errores: string[] = [];
        s.on("row", (f) => filas.push(f));
        s.on("error", (e: Error) => errores.push(e.message));
        await s.query("SELECT a FROM FACOrderSL");
        expect(s.listenerCount("row")).toBe(1);
        expect(s.listenerCount("done")).toBe(0);
        return { filas: filas.length, errores };
      };
      falla = false;
      expect(await lanzarStream()).toEqual({ filas: 3, errores: [] });
      falla = true;
      expect(await lanzarStream()).toEqual({ filas: 3, errores: ["se cortó"] });
      // Un error que nadie atiende sigue saltando: medir no lo tapa.
      const suelto = new sql.Request();
      suelto.stream = true;
      await expect(suelto.query("SELECT a FROM FACOrderSL")).rejects.toThrow("se cortó");
      suelto.emit("done", {});

      await vi.advanceTimersByTimeAsync(6_000);
      await new Promise((r) => setTimeout(r, 50));
      const dias = (await readdir(dir)).filter((f) => /^\d{4}/.test(f));
      const lineas = (await readFile(path.join(dir, dias[0]), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
      expect(lineas).toHaveLength(5);
      expect(lineas[0]).toMatchObject({ web: "Prueba", obj: "CPRMOTask", filas: 2 });
      expect(lineas[1].err).toBe("se cayó");
      expect(lineas[0].q).toBe(lineas[1].q);
      expect(lineas[2]).toMatchObject({ obj: "FACOrderSL", filas: 3, sim: 0 });
      expect(lineas[2].err).toBeUndefined();
      expect(lineas[3]).toMatchObject({ filas: 3, sim: 0, err: "se cortó" });
      expect(lineas[4]).toMatchObject({ sim: 0, err: "se cortó" });
      const cat = (await readFile(path.join(dir, "catalogo.jsonl"), "utf8")).trim().split("\n");
      expect(cat).toHaveLength(2);
    } finally {
      vi.useRealTimers();
      proto.query = original;
    }
  });
});
