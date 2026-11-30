// ─── Registro de reservas de material (Iván, 30/11/2026) ─────────────────────
// RPS borra la reserva (`STKStockReserve`) cuando el material se gasta o
// Almacén la libera, así que en el Historial no quedaba rastro de lo que se
// reservó: de 36 918 OF de OT terminadas, solo 140 conservaban reserva. Lo
// asignado, lo comprado y lo gastado sí se quedan en RPS; esto es lo único
// que hay que guardar aparte.
//
// Cada 10 minutos se copia la foto de las reservas vivas (unas 340 filas, la
// tabla entera; medio segundo) a nuestra SQLite: cuándo se vio por primera vez cada línea
// reservada, cuánto llegó a tener y cuándo dejó de estar. Solo LEE de RPS.
//
// Lo de antes del primer arranque no se puede recuperar: RPS ya lo borró.

import type Database from "better-sqlite3";
import { getDb } from "./estado-db";
import type { ReservaVista, ReservasPedido } from "../historial";

export type { ReservaVista, ReservasPedido };

/** Una línea reservada tal y como sale de RPS en una vuelta. */
export interface FilaReservaRps {
  /** `CPRMOMaterial.IDMOMaterial`: un GUID, no un número. */
  idMaterial: string;
  pedido: string | null;
  of: string;
  material: string | null;
  cantidad: number | null;
  reservada: number;
}

let preparada = false;
function db(): Database.Database {
  const d = getDb();
  if (!preparada) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS reserva_vista (
        id_material TEXT PRIMARY KEY,
        pedido TEXT,
        of TEXT NOT NULL,
        material TEXT NOT NULL,
        cantidad REAL NOT NULL,
        reservada REAL NOT NULL,
        primera_vez TEXT NOT NULL,
        ultima_vez TEXT NOT NULL,
        desaparecida TEXT
      );
      CREATE INDEX IF NOT EXISTS reserva_vista_pedido ON reserva_vista (pedido);
      CREATE INDEX IF NOT EXISTS reserva_vista_viva ON reserva_vista (desaparecida);
    `);
    preparada = true;
  }
  return d;
}

/** Aplica una foto COMPLETA de las reservas vivas. Lo que estaba vivo y no
 *  sale en la foto, desapareció ahora. Solo debe llamarse con una lectura de
 *  RPS que haya ido bien: con una lista vacía por error, todo se daría por
 *  desaparecido. */
export function aplicarFotoReservas(filas: readonly FilaReservaRps[], ahora: string): void {
  const base = db();
  const upsert = base.prepare(`
    INSERT INTO reserva_vista
      (id_material, pedido, of, material, cantidad, reservada, primera_vez, ultima_vez, desaparecida)
    VALUES (@id, @pedido, @of, @material, @cantidad, @reservada, @ahora, @ahora, NULL)
    ON CONFLICT (id_material) DO UPDATE SET
      pedido = COALESCE(excluded.pedido, reserva_vista.pedido),
      of = excluded.of,
      material = excluded.material,
      cantidad = excluded.cantidad,
      reservada = MAX(reserva_vista.reservada, excluded.reservada),
      ultima_vez = excluded.ultima_vez,
      desaparecida = NULL
  `);
  const cerrar = base.prepare(
    "UPDATE reserva_vista SET desaparecida = ? WHERE desaparecida IS NULL AND ultima_vez < ?",
  );
  base.transaction(() => {
    for (const f of filas) {
      upsert.run({
        id: f.idMaterial,
        pedido: f.pedido?.trim() || null,
        of: f.of.trim(),
        material: (f.material ?? "").trim().replace(/\s+/g, " ") || "(material sin nombre)",
        cantidad: Number(f.cantidad) || 0,
        reservada: Number(f.reservada) || 0,
        ahora,
      });
    }
    cerrar.run(ahora, ahora);
  })();
}

/** Lo registrado de un pedido, por OF, y desde cuándo hay registro. */
export function reservasDePedido(pedido: string): ReservasPedido {
  const base = db();
  const filas = base
    .prepare(
      `SELECT of, material, cantidad, reservada, primera_vez AS desde, desaparecida AS hasta
       FROM reserva_vista WHERE pedido = ? ORDER BY of, primera_vez, material`,
    )
    .all(pedido) as ReservaVista[];
  const porOF: Record<string, ReservaVista[]> = {};
  for (const f of filas) (porOF[f.of] ??= []).push(f);
  const { desde } = base.prepare("SELECT MIN(primera_vez) AS desde FROM reserva_vista").get() as {
    desde: string | null;
  };
  return { porOF, registroDesde: desde };
}

// ─── La vuelta contra RPS ────────────────────────────────────────────────────

const CADA_MS = 10 * 60_000;
let temporizador: ReturnType<typeof setInterval> | null = null;

async function leerReservasRps(): Promise<FilaReservaRps[]> {
  const { getPool } = await import("./db");
  const pool = await getPool();
  // La tabla de reservas es pequeña (341 filas, 475 ms el 30/11/2026): se lee entera cada vez. El
  // pedido sale de la línea de venta de la OF; una OF sin línea de venta
  // (stock, interna) queda sin pedido y no se enseña en el Historial.
  const r = await pool.request().query<FilaReservaRps>(`
    SELECT m.IDMOMaterial AS idMaterial, mo.CodManufacturingOrder AS [of],
           CAST(m.Description AS varchar(300)) AS material, m.Quantity AS cantidad,
           SUM(r.Quantity) AS reservada, ped.pedido
    FROM dbo.STKStockReserve r
    JOIN dbo.CPRMOMaterial m ON m.IDMOMaterial = r.IDItem
    JOIN dbo.CPRMOTask t ON t.IDMOTask = m.IDMOTask
    JOIN dbo.CPRManufacturingOrder mo
      ON mo.IDManufacturingOrder = t.IDManufacturingOrder AND mo.CodCompany = '001'
    OUTER APPLY (
      SELECT TOP 1 o.CodOrder AS pedido
      FROM dbo.FACOrderLineSL l
      JOIN dbo.FACOrderSL o ON o.IDOrder = l.IDOrder AND o.CodCompany = '001'
      WHERE l.IDManufacturingOrder = mo.IDManufacturingOrder
    ) ped
    WHERE r.ItemType = 5
    GROUP BY m.IDMOMaterial, mo.CodManufacturingOrder, CAST(m.Description AS varchar(300)),
             m.Quantity, ped.pedido
  `);
  return r.recordset;
}

export async function fotografiarReservas(): Promise<number> {
  const filas = await leerReservasRps();
  aplicarFotoReservas(filas, new Date().toISOString());
  return filas.length;
}

/** Arranca el registro (instrumentation.ts, solo con datos de RPS). */
export function arrancarRegistroReservas(): void {
  if (temporizador) return;
  const vuelta = () =>
    void fotografiarReservas().catch((e) => {
      // Una vuelta fallida no cierra nada: la siguiente lo vuelve a intentar.
      console.warn("[coordina] registro de reservas:", (e as Error).message);
    });
  vuelta();
  temporizador = setInterval(vuelta, CADA_MS);
  temporizador.unref?.();
}

export function pararRegistroReservas(): void {
  if (temporizador) clearInterval(temporizador);
  temporizador = null;
}
