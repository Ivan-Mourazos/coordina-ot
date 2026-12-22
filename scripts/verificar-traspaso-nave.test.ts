// Solo lectura, contra RPS: el traspaso a la delegación en «Pedidos
// recoge/instala en nave» (pnpm exec vitest run scripts/verificar-traspaso-nave.test.ts; deja el resultado en el temporal).
import { expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.loadEnvFile(".env.local");
process.env.DATASOURCE = "rps";
it("nave: traspaso", async () => {
  const { CONSULTAS } = await import("../src/lib/server/vista-belen-listas-db");
  const { getPool } = await import("../src/lib/server/db");
  const pool = await getPool();
  const t = Date.now();
  const filas = await CONSULTAS["nave"](pool);
  const ms = Date.now() - t;
  const cuenta: Record<string, number> = {};
  for (const f of filas) cuenta[String(f.traspasadoA)] = (cuenta[String(f.traspasadoA)] ?? 0) + 1;
  const casos = ["AR.26.06070", "AR.26.05870", "AR.26.05866", "AR.26.05504", "AR.26.05987"].map((p) => filas.find((f) => f.pedido === p));
  writeFileSync(process.env.SALIDA ?? join(tmpdir(), "verificar-traspaso.txt"), JSON.stringify({ ms, filas: filas.length, cuenta, casos }, null, 1));
  expect(new Set(filas.map((f) => f.clave)).size).toBe(filas.length);
  // Fecha y destino van siempre juntos.
  for (const f of filas) expect(f.traspaso !== null, String(f.pedido)).toBe(f.traspasadoA !== null && f.traspasadoA !== "Sin traspaso");
}, 60000);
