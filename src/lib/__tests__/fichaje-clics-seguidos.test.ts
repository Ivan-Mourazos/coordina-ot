import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bonosDe, claveBonoRps, type FilaBono } from "../bonos";
import { fichar, pausar, type Fichaje } from "../fichaje";

// Dos clics casi a la vez perdían tiempo sin avisar (31/12/2026):
//  · en el mismo SEGUNDO, el bono bueno tenía la misma clave que el de
//    duración cero de antes y se tomaba por repetido;
//  · en el mismo MILISEGUNDO, los dos tramos compartían `inicio`: se guardaba
//    uno y la marca de la cola contaba dos.
let dir: string;
let fichajeDb: typeof import("../server/fichaje-db");
let outbox: typeof import("../server/olanet-outbox");
let estadoDb: typeof import("../server/estado-db");
let COD: Readonly<Record<string, string>>;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "coordina-clics-"));
  process.env.COORDINA_DB_PATH = path.join(dir, "test.db");
  estadoDb = await import("../server/estado-db");
  fichajeDb = await import("../server/fichaje-db");
  outbox = await import("../server/olanet-outbox");
  COD = (await import("../server/operarios")).COD_RPS_POR_OPERARIO;
});

afterAll(() => {
  delete process.env.COORDINA_DB_PATH;
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows mantiene abierto el handle del WAL; limpieza best effort.
  }
});

beforeEach(() => {
  estadoDb.getDb().exec("DELETE FROM fichaje_intervalo; DELETE FROM olanet_pendiente; DELETE FROM olanet_watermark;");
});

/** Lo que hace POST /api/fichaje con cada clic. Lista vacía = pausar. */
function clic(ofIds: string[], ahora: string) {
  const f = fichajeDb.leerFichaje("carron");
  const nuevo = ofIds.length ? fichar(f, ofIds, "plantear", "carron", ahora) : pausar(f, ahora);
  fichajeDb.guardarFichaje("carron", nuevo);
  outbox.encolarFichaje("carron", nuevo.intervalos);
}

const segundos = (b: FilaBono) => b.horafin - b.horaini;
const enCola = () =>
  outbox.leerCola().filter((e) => e.tipo === "bono").map((e) => e.datos as FilaBono);
const deLosTramos = () => bonosDe(fichajeDb.leerFichaje("carron").intervalos, COD);

/** Todo el tiempo fichado está en la cola, con su duración entera. */
function todoEnCola() {
  const cola = new Map(enCola().map((b) => [claveBonoRps(b), segundos(b)]));
  for (const b of deLosTramos()) expect(cola.get(claveBonoRps(b))).toBe(segundos(b));
}

describe("clics seguidos al fichar", () => {
  it("en el mismo segundo no se pierde el tramo bueno", () => {
    clic(["0231001:6", "0231002:6"], "2026-12-01T08:00:00.100Z");
    clic(["0231001:6"], "2026-12-01T08:00:00.700Z");
    clic([], "2026-12-01T08:10:00.000Z");
    todoEnCola();
    expect(enCola().map(segundos)).toEqual([600]);
  });

  it("en el mismo milisegundo tampoco", () => {
    clic(["0231001:6"], "2026-12-01T08:00:00.100Z");
    clic(["0231001:6", "0231002:6"], "2026-12-01T08:00:00.100Z");
    clic([], "2026-12-01T08:10:00.000Z");
    todoEnCola();
    expect(enCola().reduce((n, b) => n + segundos(b), 0)).toBe(600);
  });

  it("si el reloj del servidor va hacia atrás, los tramos siguen en orden", () => {
    const uno: Fichaje = fichar({ intervalos: [] }, ["0231001:6"], "plantear", "carron", "2026-12-01T08:00:05.000Z");
    const dos = fichar(uno, ["0231002:6"], "plantear", "carron", "2026-12-01T08:00:03.000Z");
    expect(dos.intervalos.map((i) => [i.inicio, i.fin])).toEqual([
      ["2026-12-01T08:00:05.000Z", "2026-12-01T08:00:05.001Z"],
      ["2026-12-01T08:00:05.001Z", null],
    ]);
  });
});
