# Métricas del equipo — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** una vista «Métricas del equipo», solo para supervisores, con el tiempo fichado, las OF finalizadas, la eficiencia y las incidencias de planteamiento de OT, en total y por técnico.

**Architecture:** las consultas a RPS (`metricas-equipo-fuentes.ts`) devuelven filas planas. Un módulo puro (`metricas-equipo.ts`) atribuye cada OF a su autor (Coordina antes que RPS) y agrupa por día, semana o mes. La ruta `/api/metricas-equipo`, protegida por rol, une las dos cosas. La vista `MetricasEquipoView` pinta cuatro pestañas con `MetricasGrafica`.

**Tech Stack:** Next.js (App Router; leer `node_modules/next/dist/docs/` antes de tocar rutas), React, TypeScript, `mssql`, `better-sqlite3` (estado-db), vitest, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-17-metricas-equipo-design.md`

## Global Constraints

- **Nada de commits ni push.** El coordinador integra y revisa el diff.
- No tocar `.env*`, `scripts/desplegar.sh` ni la base de datos (solo lectura).
- Parámetros SQL siempre con tipo: `sql.Date`, `sql.VarChar(n)`. Un texto sin tipo anula el índice.
- `CodCompany = '001'` en todas las tablas de RPS que lo tengan.
- Minutos de una imputación: `ExecutionTime` (minutos en TimeUnit 1 y 2); si supera el doble del reloj `(EndHour - StartHour) / 60`, el reloj (hay bonos con `ExecutionTime` en segundos).
- Incidencia = `CPRImputationMO.Unproductive = 1` con `CPRUnproductiveType.Description LIKE '%ERROR EN PLANTEAMIENTO%'`.
- Jornada = 450 min (`JORNADA_MIN`).
- Técnicos = `operariosDeSeccion("ot")` sin `"angel"` (supervisa y no plantea). Se identifican por su código de empleado de RPS (`codigoRpsDe`).
- Acceso: rol `supervisor` (`exigir(req, "supervisor")` cuando `loginActivo()`).
- Estilo: `docs/ESTILO-HEROUI.md`; solo tokens del tema, nada de colores sueltos.
- Textos de la interfaz en castellano, como habla el equipo; sin nombres de campos internos.
- Pruebas: `pnpm vitest run <ruta>`; tipos: `pnpm exec tsc --noEmit`; lint: `pnpm lint`.

## Mapa de archivos

| Archivo | Qué hace |
|---|---|
| Crear `src/lib/metricas-equipo.ts` | Tipos del contrato, atribución y cálculo puro |
| Crear `src/lib/__tests__/metricas-equipo.test.ts` | Pruebas del cálculo y de la atribución |
| Crear `src/lib/server/metricas-equipo-fuentes.ts` | Tres consultas a RPS con caché |
| Crear `scripts/verificar-metricas-equipo.test.ts` | Contraste opt-in contra RPS real (Excel de Ángel) |
| Crear `src/app/api/metricas-equipo/route.ts` | GET protegido; une RPS y Coordina |
| Crear `src/lib/__tests__/api-metricas-equipo.test.ts` | Pruebas de la ruta con fuentes simuladas |
| Modificar `src/components/MetricasGrafica.tsx` | Prop `etiqueta` para ejes de día o semana |
| Crear `src/components/MetricasEquipoView.tsx` | La vista con cuatro pestañas |
| Modificar `src/components/ViewSwitcher.tsx` | Vista `equipo`, solo con `conEquipo` |
| Modificar `src/components/Board.tsx` | Pinta la vista y pasa `conEquipo` |
| Modificar `src/components/Herramientas.tsx` | Entrada en Administración |

Reparto previsto: tareas 1–3 (núcleo) y tareas 4–5 (vista) por responsables distintos. El contrato (los tipos de la tarea 1) se fija primero.

---

### Task 1: contrato, atribución y cálculo (`metricas-equipo.ts`)

**Files:**
- Create: `src/lib/metricas-equipo.ts`
- Test: `src/lib/__tests__/metricas-equipo.test.ts`

**Interfaces:**
- Consumes: `MovimientoRegistrado`, `Periodo` de `src/lib/metricas.ts`; `partirOfId` de `src/lib/bonos.ts`; `COORDINA_EN_USO` de `src/lib/metricas-personales.ts`.
- Produces (lo usan las tareas 2, 3 y 4, con estos nombres exactos):

```ts
export const JORNADA_MIN = 450;
export type Agrupar = "dia" | "semana" | "mes";
export interface FichajeDia { fecha: string; empleado: string; minutos: number }
export interface PaseEquipo { fecha: string; orden: string; empleado: string | null }
export interface IncidenciaEquipo { fecha: string; orden: string; minutos: number; familia: string; subfamilia: string | null; empleado: string | null }
export interface PuntoEquipo { clave: string; minutos: number; diasPersona: number; pctJornada: number | null; ofs: number; eficiencia: number | null; incidencias: number; minutosIncidencia: number }
export interface ResumenTecnico { empleado: string; minutos: number; diasPersona: number; pctJornada: number | null; ofs: number; eficiencia: number | null; incidencias: number; minutosIncidencia: number; pctIncidencias: number | null }
export interface FamiliaIncidencias { familia: string; n: number; minutos: number; subfamilias: { subfamilia: string; n: number; minutos: number }[] }
export interface MetricasEquipo { agrupar: Agrupar; periodo: { desde: string; hasta: string }; general: PuntoEquipo[]; porTecnico: Record<string, PuntoEquipo[]>; total: ResumenTecnico; tecnicos: ResumenTecnico[]; familias: FamiliaIncidencias[] }
export interface RespuestaMetricasEquipo { metricas: MetricasEquipo; tecnicos: { empleado: string; operarioId: string }[] }
export function claveDe(fecha: string, agrupar: Agrupar): string;
export function finalizadasCoordina(historico: readonly MovimientoRegistrado[], periodo: { desde: string; hasta: string }, codigoRps: (operarioId: string) => string | null): { pases: PaseEquipo[]; conRegistro: Set<string>; autores: Map<string, string | null> };
export function unirPases(coordina: readonly PaseEquipo[], rps: readonly PaseEquipo[], conRegistro: ReadonlySet<string>): PaseEquipo[];
export function atribuirIncidencias(incidencias: readonly IncidenciaEquipo[], autores: ReadonlyMap<string, string | null>, codigoRps: (operarioId: string) => string | null): IncidenciaEquipo[];
export function calcularMetricasEquipo(e: { fichajes: readonly FichajeDia[]; pases: readonly PaseEquipo[]; incidencias: readonly IncidenciaEquipo[]; tecnicos: readonly string[]; periodo: { desde: string; hasta: string }; agrupar: Agrupar }): MetricasEquipo;
```

Reglas:
- `fecha` siempre `YYYY-MM-DD`. Una semana se identifica por su lunes (`2026-01-05`); un mes, por `YYYY-MM`.
- Los puntos de la gráfica salen de todos los días laborables (lunes a viernes) del periodo, más cualquier día con datos. Así un día sin fichar se ve como cero y no desaparece.
- `diasPersona` = pares distintos (día, empleado) con minutos > 0. `pctJornada = minutos / (450 × diasPersona) × 100`.
- `eficiencia = minutos / ofs` (null si `ofs = 0`). `pctIncidencias = incidencias / ofs × 100` (null si `ofs = 0`). Todo redondeado a 1 decimal.
- `incidencias` = órdenes distintas; `minutosIncidencia` = suma.
- `general` incluye pases e incidencias sin empleado; `porTecnico` y `tecnicos`, solo los de la lista `tecnicos`.
- Una orden cuenta una sola vez en el periodo: el día de su última aprobación (la de RPS solo si no tiene registro en Coordina y su fecha es anterior a `COORDINA_EN_USO`).

- [ ] **Step 1: escribir las pruebas (fallan)**

```ts
// src/lib/__tests__/metricas-equipo.test.ts
import { describe, expect, it } from "vitest";
import {
  atribuirIncidencias, calcularMetricasEquipo, claveDe, finalizadasCoordina, unirPases,
  type FichajeDia, type IncidenciaEquipo, type PaseEquipo,
} from "../metricas-equipo";
import type { MovimientoRegistrado } from "../metricas";

const cod = (id: string) => ({ alberto: "10", jaime: "120", tamara: "170" } as Record<string, string>)[id] ?? null;
const mov = (at: string, motivo: string, ofId: string, operarioId: string): MovimientoRegistrado => ({ at, motivo, ofId, operarioId, observacion: null });

describe("claveDe", () => {
  it("agrupa por día, por el lunes de la semana y por mes", () => {
    expect(claveDe("2026-01-07", "dia")).toBe("2026-01-07");
    expect(claveDe("2026-01-07", "semana")).toBe("2026-01-05");
    expect(claveDe("2026-01-11", "semana")).toBe("2026-01-05");
    expect(claveDe("2026-01-12", "semana")).toBe("2026-01-12");
    expect(claveDe("2026-01-07", "mes")).toBe("2026-01");
  });
});

describe("finalizadasCoordina", () => {
  it("la OF es de quien la entregó, no de quien la aprobó, y cuenta una vez", () => {
    const historico = [
      mov("2026-09-01T08:00:00Z", "terminar_planteo", "0230001:5", "jaime"),
      mov("2026-09-02T08:00:00Z", "aprobar", "0230001:5", "tamara"),
      // segunda tarea de OT de la misma orden, aprobada otro día
      mov("2026-09-03T08:00:00Z", "terminar_planteo", "0230001:02", "jaime"),
      mov("2026-09-04T08:00:00Z", "aprobar_corregida", "0230001:02", "tamara"),
      // dada por buena por el propio autor
      mov("2026-09-05T08:00:00Z", "aprobar_sin_revision", "0230002:5", "alberto"),
      // fuera del periodo
      mov("2026-10-01T08:00:00Z", "aprobar", "0230003:5", "tamara"),
    ];
    const r = finalizadasCoordina(historico, { desde: "2026-09-01", hasta: "2026-09-30" }, cod);
    expect(r.pases).toEqual([
      { fecha: "2026-09-04", orden: "0230001", empleado: "120" },
      { fecha: "2026-09-05", orden: "0230002", empleado: "10" },
    ]);
    expect([...r.conRegistro].sort()).toEqual(["0230001", "0230002", "0230003"]); // registro en Coordina, aunque fuera del periodo
    expect(r.autores.get("0230001")).toBe("jaime");
  });
});

describe("unirPases", () => {
  it("RPS solo cuenta lo anterior a Coordina y sin registro en Coordina", () => {
    const coordina: PaseEquipo[] = [{ fecha: "2026-09-04", orden: "A", empleado: "120" }];
    const rps: PaseEquipo[] = [
      { fecha: "2026-08-20", orden: "A", empleado: "10" }, // tiene registro: fuera
      { fecha: "2026-08-21", orden: "B", empleado: "10" }, // vale
      { fecha: "2026-09-02", orden: "C", empleado: "10" }, // después de COORDINA_EN_USO: fuera
    ];
    expect(unirPases(coordina, rps, new Set(["A"]))).toEqual([
      { fecha: "2026-09-04", orden: "A", empleado: "120" },
      { fecha: "2026-08-21", orden: "B", empleado: "10" },
    ]);
  });
});

describe("atribuirIncidencias", () => {
  it("manda el autor de Coordina; sin registro, el de RPS", () => {
    const inc: IncidenciaEquipo[] = [
      { fecha: "2026-09-10", orden: "A", minutos: 30, familia: "TOLDO FACHADA", subfamilia: "REPARACIONES", empleado: "10" },
      { fecha: "2026-08-10", orden: "B", minutos: 12, familia: "SUMINISTRO", subfamilia: null, empleado: "170" },
    ];
    const r = atribuirIncidencias(inc, new Map([["A", "jaime"]]), cod);
    expect(r.map((i) => i.empleado)).toEqual(["120", "170"]);
  });
});

describe("calcularMetricasEquipo", () => {
  const periodo = { desde: "2026-01-05", hasta: "2026-01-09" }; // lunes a viernes
  const fichajes: FichajeDia[] = [
    { fecha: "2026-01-07", empleado: "10", minutos: 192 },
    { fecha: "2026-01-07", empleado: "120", minutos: 187 },
    { fecha: "2026-01-08", empleado: "10", minutos: 71 },
  ];
  const pases: PaseEquipo[] = [
    { fecha: "2026-01-07", orden: "A", empleado: "10" },
    { fecha: "2026-01-07", orden: "B", empleado: "120" },
    { fecha: "2026-01-07", orden: "C", empleado: null },
  ];
  const incidencias: IncidenciaEquipo[] = [
    { fecha: "2026-01-08", orden: "A", minutos: 30, familia: "TOLDO FACHADA", subfamilia: "REPARACIONES", empleado: "10" },
    { fecha: "2026-01-08", orden: "A", minutos: 10, familia: "TOLDO FACHADA", subfamilia: "REPARACIONES", empleado: "10" },
    { fecha: "2026-01-09", orden: "D", minutos: 5, familia: "SUMINISTRO", subfamilia: null, empleado: null },
  ];
  const r = calcularMetricasEquipo({ fichajes, pases, incidencias, tecnicos: ["10", "120"], periodo, agrupar: "dia" });

  it("pinta todos los laborables, también los vacíos", () => {
    expect(r.general.map((p) => p.clave)).toEqual(["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09"]);
    expect(r.general[0]).toMatchObject({ minutos: 0, ofs: 0, eficiencia: null, pctJornada: null });
  });

  it("el % de jornada cuenta solo a quien fichó ese día", () => {
    const dia7 = r.general[2];
    expect(dia7).toMatchObject({ minutos: 379, diasPersona: 2, ofs: 3 });
    expect(dia7.pctJornada).toBe(42.1); // 379 / 900
    expect(dia7.eficiencia).toBe(126.3); // 379 / 3
  });

  it("una incidencia con dos bonos es una OF y suma sus minutos", () => {
    expect(r.general[3]).toMatchObject({ incidencias: 1, minutosIncidencia: 40 });
  });

  it("por técnico y el resumen", () => {
    expect(r.porTecnico["10"][2]).toMatchObject({ minutos: 192, ofs: 1, pctJornada: 42.7, eficiencia: 192 });
    const alberto = r.tecnicos.find((t) => t.empleado === "10")!;
    expect(alberto).toMatchObject({ minutos: 263, ofs: 1, incidencias: 1, minutosIncidencia: 40, pctIncidencias: 100 });
    expect(r.total).toMatchObject({ empleado: "equipo", ofs: 3, incidencias: 2, minutosIncidencia: 45 });
  });

  it("familias con subfamilias, ordenadas por número", () => {
    expect(r.familias).toEqual([
      { familia: "SUMINISTRO", n: 1, minutos: 5, subfamilias: [{ subfamilia: "Sin subfamilia", n: 1, minutos: 5 }] },
      { familia: "TOLDO FACHADA", n: 1, minutos: 40, subfamilias: [{ subfamilia: "REPARACIONES", n: 1, minutos: 40 }] },
    ].sort((a, b) => b.n - a.n || b.minutos - a.minutos || a.familia.localeCompare(b.familia)));
  });

  it("por semana junta los días", () => {
    const s = calcularMetricasEquipo({ fichajes, pases, incidencias, tecnicos: ["10", "120"], periodo, agrupar: "semana" });
    expect(s.general).toHaveLength(1);
    expect(s.general[0]).toMatchObject({ clave: "2026-01-05", minutos: 450, diasPersona: 3, ofs: 3, incidencias: 2 });
    expect(s.general[0].pctJornada).toBe(33.3); // 450 / 1350
  });
});
```

- [ ] **Step 2: comprobar que fallan**

Run: `pnpm vitest run src/lib/__tests__/metricas-equipo.test.ts`
Expected: FAIL, «Failed to resolve import "../metricas-equipo"».

- [ ] **Step 3: implementar**

```ts
// src/lib/metricas-equipo.ts
import type { MovimientoRegistrado } from "./metricas";
import { partirOfId } from "./bonos";
import { COORDINA_EN_USO } from "./metricas-personales";

// ─── Métricas del equipo (para el supervisor de OT) ─────────────────────────
// Ver docs/superpowers/specs/2026-12-17-metricas-equipo-design.md. Aquí no hay
// E/S: entran filas de RPS y movimientos de Coordina, y salen las series.

export const JORNADA_MIN = 450;
export type Agrupar = "dia" | "semana" | "mes";
export interface FichajeDia { fecha: string; empleado: string; minutos: number }
export interface PaseEquipo { fecha: string; orden: string; empleado: string | null }
export interface IncidenciaEquipo { fecha: string; orden: string; minutos: number; familia: string; subfamilia: string | null; empleado: string | null }
export interface PuntoEquipo { clave: string; minutos: number; diasPersona: number; pctJornada: number | null; ofs: number; eficiencia: number | null; incidencias: number; minutosIncidencia: number }
export interface ResumenTecnico { empleado: string; minutos: number; diasPersona: number; pctJornada: number | null; ofs: number; eficiencia: number | null; incidencias: number; minutosIncidencia: number; pctIncidencias: number | null }
export interface FamiliaIncidencias { familia: string; n: number; minutos: number; subfamilias: { subfamilia: string; n: number; minutos: number }[] }
export interface MetricasEquipo { agrupar: Agrupar; periodo: { desde: string; hasta: string }; general: PuntoEquipo[]; porTecnico: Record<string, PuntoEquipo[]>; total: ResumenTecnico; tecnicos: ResumenTecnico[]; familias: FamiliaIncidencias[] }
export interface RespuestaMetricasEquipo { metricas: MetricasEquipo; tecnicos: { empleado: string; operarioId: string }[] }

const APROBAR = new Set(["aprobar", "aprobar_corregida", "aprobar_sin_revision"]);
const ENTREGA = new Set(["terminar_planteo", "aprobar_sin_revision"]);
const ordenDe = (ofId: string) => partirOfId(ofId)?.of ?? ofId;
const un = (n: number) => Math.round(n * 10) / 10;
const dentro = (fecha: string, p: { desde: string; hasta: string }) => fecha >= p.desde && fecha <= p.hasta;

/** El día de la semana en UTC de un `YYYY-MM-DD` (0 = domingo). */
const diaSemana = (fecha: string) => new Date(`${fecha}T12:00:00Z`).getUTCDay();
const sumar = (fecha: string, dias: number) => {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

export function claveDe(fecha: string, agrupar: Agrupar): string {
  if (agrupar === "mes") return fecha.slice(0, 7);
  if (agrupar === "semana") return sumar(fecha, -((diaSemana(fecha) + 6) % 7));
  return fecha;
}

/** Las OF finalizadas en Coordina dentro del periodo, cada una de su autor
 *  (quien la entregó por última vez), y el autor de cada orden con registro,
 *  que también decide de quién es una incidencia. */
export function finalizadasCoordina(
  historico: readonly MovimientoRegistrado[],
  periodo: { desde: string; hasta: string },
  codigoRps: (operarioId: string) => string | null,
): { pases: PaseEquipo[]; conRegistro: Set<string>; autores: Map<string, string | null> } {
  const autores = new Map<string, string | null>();
  const conRegistro = new Set<string>();
  const ultima = new Map<string, string>();
  for (const m of [...historico].sort((a, b) => a.at.localeCompare(b.at))) {
    const orden = ordenDe(m.ofId);
    if (ENTREGA.has(m.motivo)) { autores.set(orden, m.operarioId ?? null); conRegistro.add(orden); }
    if (APROBAR.has(m.motivo)) {
      conRegistro.add(orden);
      const fecha = m.at.slice(0, 10);
      if (dentro(fecha, periodo)) ultima.set(orden, fecha);
    }
  }
  const pases = [...ultima].map(([orden, fecha]) => {
    const autor = autores.get(orden);
    return { fecha, orden, empleado: autor ? codigoRps(autor) : null };
  }).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.orden.localeCompare(b.orden));
  return { pases, conRegistro, autores };
}

export function unirPases(coordina: readonly PaseEquipo[], rps: readonly PaseEquipo[], conRegistro: ReadonlySet<string>): PaseEquipo[] {
  return [...coordina, ...rps.filter((p) => p.fecha < COORDINA_EN_USO && !conRegistro.has(p.orden))];
}

export function atribuirIncidencias(
  incidencias: readonly IncidenciaEquipo[],
  autores: ReadonlyMap<string, string | null>,
  codigoRps: (operarioId: string) => string | null,
): IncidenciaEquipo[] {
  return incidencias.map((i) => {
    if (!autores.has(i.orden)) return i;
    const autor = autores.get(i.orden);
    return { ...i, empleado: autor ? codigoRps(autor) : null };
  });
}

type PuntoConPct = PuntoEquipo & { pctIncidencias: number | null };

function puntos(
  claves: readonly string[], agrupar: Agrupar,
  fichajes: readonly FichajeDia[], pases: readonly PaseEquipo[], incidencias: readonly IncidenciaEquipo[],
): PuntoConPct[] {
  return claves.map((clave) => {
    const f = fichajes.filter((x) => claveDe(x.fecha, agrupar) === clave);
    const p = pases.filter((x) => claveDe(x.fecha, agrupar) === clave);
    const i = incidencias.filter((x) => claveDe(x.fecha, agrupar) === clave);
    return resumen(clave, f, p, i);
  });
}

function resumen(clave: string, f: readonly FichajeDia[], p: readonly PaseEquipo[], i: readonly IncidenciaEquipo[]): PuntoConPct {
  const minutos = f.reduce((s, x) => s + x.minutos, 0);
  const diasPersona = new Set(f.filter((x) => x.minutos > 0).map((x) => `${x.fecha}|${x.empleado}`)).size;
  const ofs = new Set(p.map((x) => x.orden)).size;
  const incid = new Set(i.map((x) => x.orden)).size;
  return {
    clave,
    minutos: un(minutos),
    diasPersona,
    pctJornada: diasPersona ? un((minutos / (JORNADA_MIN * diasPersona)) * 100) : null,
    ofs,
    eficiencia: ofs ? un(minutos / ofs) : null,
    incidencias: incid,
    minutosIncidencia: un(i.reduce((s, x) => s + x.minutos, 0)),
    pctIncidencias: ofs ? un((incid / ofs) * 100) : null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const sinPct = ({ pctIncidencias, ...p }: PuntoConPct): PuntoEquipo => p;

export function calcularMetricasEquipo(e: {
  fichajes: readonly FichajeDia[]; pases: readonly PaseEquipo[]; incidencias: readonly IncidenciaEquipo[];
  tecnicos: readonly string[]; periodo: { desde: string; hasta: string }; agrupar: Agrupar;
}): MetricasEquipo {
  const { periodo, agrupar } = e;
  const fichajes = e.fichajes.filter((x) => dentro(x.fecha, periodo));
  // Una orden, una vez: el día de su última finalización en el periodo.
  const ultimo = new Map<string, PaseEquipo>();
  for (const p of e.pases) if (dentro(p.fecha, periodo) && (!ultimo.has(p.orden) || ultimo.get(p.orden)!.fecha < p.fecha)) ultimo.set(p.orden, p);
  const pases = [...ultimo.values()];
  const incidencias = e.incidencias.filter((x) => dentro(x.fecha, periodo));

  const dias = new Set<string>();
  for (let d = periodo.desde; d <= periodo.hasta; d = sumar(d, 1)) if (diaSemana(d) % 6 !== 0) dias.add(d);
  for (const x of [...fichajes, ...pases, ...incidencias]) dias.add(x.fecha);
  const claves = [...new Set([...dias].sort().map((d) => claveDe(d, agrupar)))];

  const general = puntos(claves, agrupar, fichajes, pases, incidencias);
  const porTecnico: Record<string, PuntoConPct[]> = {};
  const tecnicos: ResumenTecnico[] = [];
  for (const t of e.tecnicos) {
    const f = fichajes.filter((x) => x.empleado === t);
    const p = pases.filter((x) => x.empleado === t);
    const i = incidencias.filter((x) => x.empleado === t);
    porTecnico[t] = puntos(claves, agrupar, f, p, i);
    const { clave: _, ...r } = resumen(t, f, p, i);
    tecnicos.push({ empleado: t, ...r });
  }
  const { clave: _c, ...tot } = resumen("equipo", fichajes, pases, incidencias);

  const porFamilia = new Map<string, Map<string, { ordenes: Set<string>; minutos: number }>>();
  for (const i of incidencias) {
    const subs = porFamilia.get(i.familia) ?? new Map();
    porFamilia.set(i.familia, subs);
    const nombre = i.subfamilia?.trim() || "Sin subfamilia";
    const s = subs.get(nombre) ?? { ordenes: new Set<string>(), minutos: 0 };
    s.ordenes.add(i.orden);
    s.minutos += i.minutos;
    subs.set(nombre, s);
  }
  const orden = <T extends { n: number; minutos: number }>(a: T, b: T, na: string, nb: string) => b.n - a.n || b.minutos - a.minutos || na.localeCompare(nb);
  const familias = [...porFamilia].map(([familia, subs]) => {
    const subfamilias = [...subs].map(([subfamilia, s]) => ({ subfamilia, n: s.ordenes.size, minutos: un(s.minutos) }))
      .sort((a, b) => orden(a, b, a.subfamilia, b.subfamilia));
    const ordenes = new Set([...subs.values()].flatMap((s) => [...s.ordenes]));
    return { familia, n: ordenes.size, minutos: un([...subs.values()].reduce((s, x) => s + x.minutos, 0)), subfamilias };
  }).sort((a, b) => orden(a, b, a.familia, b.familia));

  return {
    agrupar,
    periodo,
    general: general.map(sinPct),
    porTecnico: Object.fromEntries(Object.entries(porTecnico).map(([k, v]) => [k, v.map(sinPct)])),
    total: { empleado: "equipo", ...tot },
    tecnicos,
    familias,
  };
}
```

Nota: `puntos()` devuelve `PuntoConPct` y `sinPct` quita `pctIncidencias` de las series, que no lo llevan. Si el lint protesta por las variables de descarte (`clave: _`), usar el mismo patrón con `eslint-disable-next-line` que en `sinPct`.

- [ ] **Step 4: comprobar que pasan, más tipos y lint**

Run: `pnpm vitest run src/lib/__tests__/metricas-equipo.test.ts && pnpm exec tsc --noEmit && pnpm lint src/lib/metricas-equipo.ts`
Expected: PASS, sin errores de tipos ni de lint. Si alguna cifra esperada de la prueba no cuadra con la regla del spec, manda el spec: avisar al coordinador en vez de cambiar la prueba.

---

### Task 2: consultas a RPS (`metricas-equipo-fuentes.ts`)

**Files:**
- Create: `src/lib/server/metricas-equipo-fuentes.ts`
- Create: `scripts/verificar-metricas-equipo.test.ts`

**Interfaces:**
- Consumes: `FichajeDia`, `PaseEquipo`, `IncidenciaEquipo` (tarea 1); `getPool` (`./db`); `cacheConDisco` (`./cache-disco`); `catalogo` (`./metricas-fuentes`, ya exportado: une `pf` = `GENProductFamily` y `sf` = `GENProductSubFamily`); `SECCIONES`, `recursosSql` (`../secciones`); `COORDINA_EN_USO`.
- Produces:

```ts
export async function leerFichajesEquipo(periodo: { desde: string; hasta: string }, empleados: readonly string[]): Promise<FichajeDia[]>;
export async function leerPasesRpsEquipo(periodo: { desde: string; hasta: string }): Promise<PaseEquipo[]>;
export async function leerIncidenciasEquipo(periodo: { desde: string; hasta: string }): Promise<IncidenciaEquipo[]>;
```

Las tres: si `process.env.DATASOURCE !== "rps"` devuelven `[]`. Caché `cacheConDisco(nombre, 30 * 60_000)` con clave `${desde}|${hasta}` (más los empleados en la de fichajes) y disco `{ clave: periodo.desde, maxEdadMs: 24 * 3_600_000 }`.

- [ ] **Step 1: escribir el módulo**

```ts
// src/lib/server/metricas-equipo-fuentes.ts
import sql from "mssql";
import { getPool } from "./db";
import { cacheConDisco } from "./cache-disco";
import { catalogo } from "./metricas-fuentes";
import { SECCIONES, recursosSql } from "../secciones";
import { COORDINA_EN_USO } from "../metricas-personales";
import { sumarDias } from "../fechas";
import type { FichajeDia, IncidenciaEquipo, PaseEquipo } from "../metricas-equipo";

// ─── RPS para Métricas del equipo ────────────────────────────────────────────
// Ver docs/superpowers/specs/2026-12-17-metricas-equipo-design.md.
// Minutos: ver MINUTOS. Alberto el 07/01/2026 da 192 min, como el Excel de Ángel.

const MEDIA_HORA = 30 * 60_000;
const DIA = 24 * 3_600_000;
// ExecutionTime, en minutos en las dos unidades (TimeUnit 1 y 2 coinciden de
// media con el reloj, comprobado el 17/12/2026): es lo que da el Excel de
// Ángel (Alberto, 07/01/2026: 192 min). Pero algunos bonos lo traen en
// SEGUNDOS (uno de «47 h» que eran 47 min, 15/05/2026): si pasa del doble de
// lo que marca el reloj (StartHour/EndHour, en segundos), manda el reloj.
const RELOJ = "(i.EndHour - i.StartHour) / 60.0";
const MINUTOS = `CASE WHEN i.EndHour > i.StartHour AND i.ExecutionTime > 2 * ${RELOJ} + 1 THEN ${RELOJ} ELSE i.ExecutionTime END`;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const recursosOt = () => recursosSql(SECCIONES.ot);
/** Quien fichó el último bono no improductivo de OT en la orden: el que la
 *  cierra. OLANET no guarda quién cerró las de OT (comprobado el 17/12/2026). */
const ultimoBonoOt = (idOrden: string) => `
  OUTER APPLY (SELECT TOP 1 RTRIM(e2.CodEmployee) AS autor
    FROM dbo.CPRMOTask t2
    JOIN dbo.CPRMOResourceMachine rm ON rm.IDMOTask = t2.IDMOTask AND rm.CodMOResourceMachine IN (${recursosOt()})
    JOIN dbo.CPRImputationMO i2 ON i2.IDMOTask = t2.IDMOTask AND i2.CodCompany = '001' AND i2.Unproductive = 0 AND i2.ResourceType = 1
    JOIN dbo.GENEmployee e2 ON e2.IDEmployee = i2.IDEmployeeMachineTool
    WHERE t2.IDManufacturingOrder = ${idOrden}
    ORDER BY i2.ImputationDate DESC, i2.EndHour DESC) ult`;

const fichajesGuardados = cacheConDisco<FichajeDia[]>("metricas-equipo-fichajes", MEDIA_HORA);
const pasesGuardados = cacheConDisco<PaseEquipo[]>("metricas-equipo-pases", MEDIA_HORA);
const incidenciasGuardadas = cacheConDisco<IncidenciaEquipo[]>("metricas-equipo-incidencias", MEDIA_HORA);

export async function leerFichajesEquipo(periodo: { desde: string; hasta: string }, empleados: readonly string[]): Promise<FichajeDia[]> {
  if (process.env.DATASOURCE !== "rps" || !empleados.length) return [];
  const clave = `${periodo.desde}|${periodo.hasta}|${[...empleados].sort().join(",")}`;
  return fichajesGuardados(clave, async () => {
    const req = (await getPool()).request().input("desde", sql.Date, periodo.desde).input("hasta", sql.Date, periodo.hasta);
    const marcas = empleados.map((e, j) => { req.input(`e${j}`, sql.VarChar(20), e); return `@e${j}`; });
    const r = await req.query<{ fecha: Date; empleado: string; minutos: number }>(`
      SELECT CONVERT(date, i.ImputationDate) AS fecha, RTRIM(e.CodEmployee) AS empleado, SUM(${MINUTOS}) AS minutos
      FROM dbo.CPRImputationMO i
      JOIN dbo.GENEmployee e ON e.IDEmployee = i.IDEmployeeMachineTool
      WHERE i.CodCompany = '001' AND i.Unproductive = 0 AND i.ResourceType = 1
        AND e.CodEmployee IN (${marcas.join(",")})
        AND i.ImputationDate >= @desde AND i.ImputationDate < DATEADD(day, 1, @hasta)
        -- Solo tareas de OT: el Excel de cada técnico trae TODO lo que fichó, y
        -- en enero de 2026 Adrián estuvo soldando en el taller (132 h y ninguna
        -- OF planteada). Eso no es tiempo de Oficina Técnica.
        AND EXISTS (SELECT 1 FROM dbo.CPRMOResourceMachine rm
          WHERE rm.IDMOTask = i.IDMOTask AND rm.CodMOResourceMachine IN (${recursosOt()}))
      GROUP BY CONVERT(date, i.ImputationDate), e.CodEmployee`);
    return r.recordset.map((f) => ({ fecha: iso(f.fecha), empleado: f.empleado, minutos: Number(f.minutos) || 0 }));
  }, { clave: periodo.desde, maxEdadMs: DIA });
}

/** Las OF que OT cerró en RPS antes de Coordina. Mismo criterio de cierre que
 *  `leerPasesRps` (metricas-fuentes.ts): fase finalizada en OLANET,
 *  RealEndDate o, sin ninguno, el último fichaje. Autor: el último bono. */
export async function leerPasesRpsEquipo(periodo: { desde: string; hasta: string }): Promise<PaseEquipo[]> {
  if (process.env.DATASOURCE !== "rps" || periodo.desde >= COORDINA_EN_USO) return [];
  const hasta = periodo.hasta < COORDINA_EN_USO ? periodo.hasta : sumarDias(COORDINA_EN_USO, -1);
  return pasesGuardados(`${periodo.desde}|${hasta}`, async () => {
    const req = (await getPool()).request().input("desde", sql.Date, periodo.desde).input("hasta", sql.Date, hasta);
    const r = await req.query<{ fecha: Date; orden: string; autor: string | null }>(`
      WITH Recursos AS (
        SELECT DISTINCT IDMOTask FROM dbo.CPRMOResourceMachine WHERE CodMOResourceMachine IN (${recursosOt()})
      ), FinFase AS (
        SELECT orden, fase, MAX(fecha_cambio) AS fin FROM dbo.tgm_estadosof_olanet WHERE idestadoof = 3 GROUP BY orden, fase
      ), Tareas AS (
        SELECT t.IDMOTask, t.IDManufacturingOrder,
               COALESCE(f.fin, CASE WHEN t.RealEndDate > '2000-01-01' THEN t.RealEndDate END) AS cierre
        FROM dbo.CPRMOTask t
        JOIN Recursos r ON r.IDMOTask = t.IDMOTask
        JOIN dbo.CPRManufacturingOrder m ON m.IDManufacturingOrder = t.IDManufacturingOrder AND m.CodCompany = '001'
        LEFT JOIN FinFase f ON f.orden = m.CodManufacturingOrder AND f.fase = t.CodMOTask
        WHERE COALESCE(t.Description, '') NOT LIKE 'PLANTEAR EN TALLER%'
      ), Fichado AS (
        SELECT i.IDMOTask, MAX(i.ImputationDate) AS ultimo
        FROM dbo.CPRImputationMO i JOIN Tareas ta ON ta.IDMOTask = i.IDMOTask AND ta.cierre IS NULL
        WHERE i.CodCompany = '001' AND i.Unproductive = 0 AND i.ImputationDate >= @desde
        GROUP BY i.IDMOTask
      ), Cierres AS (
        SELECT ta.IDManufacturingOrder, MAX(COALESCE(ta.cierre, fi.ultimo)) AS fin
        FROM Tareas ta LEFT JOIN Fichado fi ON fi.IDMOTask = ta.IDMOTask
        GROUP BY ta.IDManufacturingOrder
      )
      SELECT CONVERT(date, c.fin) AS fecha, RTRIM(mo.CodManufacturingOrder) AS orden, ult.autor
      FROM Cierres c
      JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = c.IDManufacturingOrder
      ${ultimoBonoOt("mo.IDManufacturingOrder")}
      WHERE c.fin >= @desde AND c.fin < DATEADD(day, 1, @hasta)`);
    return r.recordset.map((f) => ({ fecha: iso(f.fecha), orden: f.orden, empleado: f.autor?.trim() || null }));
  }, { clave: periodo.desde, maxEdadMs: DIA });
}

/** Errores de planteamiento: una fila por orden y día, con los minutos que
 *  perdió el taller, la familia y la subfamilia de RPS, y el autor por el
 *  último bono de OT (la ruta lo cambia por el de Coordina si lo hay). */
export async function leerIncidenciasEquipo(periodo: { desde: string; hasta: string }): Promise<IncidenciaEquipo[]> {
  if (process.env.DATASOURCE !== "rps") return [];
  return incidenciasGuardadas(`${periodo.desde}|${periodo.hasta}`, async () => {
    const req = (await getPool()).request().input("desde", sql.Date, periodo.desde).input("hasta", sql.Date, periodo.hasta);
    const r = await req.query<{ fecha: Date; orden: string; minutos: number; familia: string | null; subfamilia: string | null; autor: string | null }>(`
      WITH Inc AS (
        SELECT CONVERT(date, i.ImputationDate) AS fecha, i.IDManufacturingOrder, SUM(${MINUTOS}) AS minutos
        FROM dbo.CPRImputationMO i
        JOIN dbo.CPRUnproductiveType unpr ON unpr.IDUnproductiveType = i.IDUnproductiveType
        -- ResourceType 1 = la persona: RPS apunta el mismo bono también a la
        -- máquina, y sin esto los minutos salían el doble (17/12/2026).
        WHERE i.CodCompany = '001' AND i.Unproductive = 1 AND i.ResourceType = 1
          AND unpr.Description LIKE '%ERROR EN PLANTEAMIENTO%'
          AND i.ImputationDate >= @desde AND i.ImputationDate < DATEADD(day, 1, @hasta)
        GROUP BY CONVERT(date, i.ImputationDate), i.IDManufacturingOrder
      )
      SELECT inc.fecha, RTRIM(mo.CodManufacturingOrder) AS orden, inc.minutos,
             RTRIM(pf.Description) AS familia, RTRIM(sf.Description) AS subfamilia, ult.autor
      FROM Inc inc
      JOIN dbo.CPRManufacturingOrder mo ON mo.IDManufacturingOrder = inc.IDManufacturingOrder AND mo.CodCompany = '001'
      ${catalogo}
      ${ultimoBonoOt("mo.IDManufacturingOrder")}`);
    return r.recordset.map((f) => ({
      fecha: iso(f.fecha), orden: f.orden, minutos: Number(f.minutos) || 0,
      familia: f.familia?.replace(/\s*\(VENTAS\)\s*$/i, "").trim() || "Sin familia",
      subfamilia: f.subfamilia?.replace(/\s*\(VENTAS\)\s*$/i, "").trim() || null,
      empleado: f.autor?.trim() || null,
    }));
  }, { clave: periodo.desde, maxEdadMs: DIA });
}
```

Antes de dar por buena la consulta de incidencias, comprobar que `CPRImputationMO` tiene `IDManufacturingOrder`. Se usa en `vista-belen-listas-db.ts:861`. Si no existiera, unir por `CPRMOTask.IDManufacturingOrder`.

- [ ] **Step 2: contraste opt-in contra RPS real**

```ts
// scripts/verificar-metricas-equipo.test.ts
import { afterAll, expect, test } from "vitest";
import { getPool } from "../src/lib/server/db";
import { leerFichajesEquipo, leerIncidenciasEquipo, leerPasesRpsEquipo } from "../src/lib/server/metricas-equipo-fuentes";

// Solo lectura. Opt-in:
// VALIDAR_RPS_EQUIPO=1 DATASOURCE=rps node --env-file=.env.local node_modules/vitest/vitest.mjs run scripts/verificar-metricas-equipo.test.ts
const ACTIVO = process.env.VALIDAR_RPS_EQUIPO === "1";
afterAll(async () => { if (ACTIVO) await (await getPool()).close(); });

test.runIf(ACTIVO)("cuadra con el Excel de Ángel", async () => {
  const dia = { desde: "2026-01-07", hasta: "2026-01-07" };
  const f = await leerFichajesEquipo(dia, ["10", "120", "170", "187", "195"]);
  const de = (e: string) => f.find((x) => x.empleado === e)?.minutos;
  expect(de("10")).toBe(192);
  expect(de("120")).toBe(187);
  expect(de("170")).toBe(107);
  // Adrián estaba en el taller en enero: su Excel trae 438 min de soldar,
  // que no son de OT y no cuentan.
  expect(de("187") ?? 0).toBe(0);
  const pases = await leerPasesRpsEquipo({ desde: "2026-03-01", hasta: "2026-03-31" });
  expect(pases.length).toBeGreaterThan(150);
  expect(pases.filter((p) => p.empleado).length / pases.length).toBeGreaterThan(0.9);
  const inc = await leerIncidenciasEquipo({ desde: "2026-06-01", hasta: "2026-06-30" });
  expect(inc.length).toBeGreaterThan(0);
  expect(inc.every((i) => i.minutos >= 0 && i.familia)).toBe(true);
  console.log({ pases: pases.length, incidencias: inc.length, ejemplo: inc[0] });
}, 300_000);
```

- [ ] **Step 3: tipos, lint y contraste**

Run: `pnpm exec tsc --noEmit && pnpm lint src/lib/server/metricas-equipo-fuentes.ts`
Expected: sin errores.

El contraste contra RPS lo ejecuta el coordinador, que tiene acceso a la red de la empresa. Un trabajador aislado no tiene `.env.local` y no debe ejecutarlo.

---

### Task 3: ruta `/api/metricas-equipo`

**Files:**
- Create: `src/app/api/metricas-equipo/route.ts`
- Test: `src/lib/__tests__/api-metricas-equipo.test.ts`

**Interfaces:**
- Consumes: tarea 1 (`finalizadasCoordina`, `unirPases`, `atribuirIncidencias`, `calcularMetricasEquipo`, `RespuestaMetricasEquipo`, `Agrupar`); tarea 2 (las tres `leer…`); `leerMovimientosMetricas` (`@/lib/server/estado-db`); `operariosDeSeccion`, `codigoRpsDe` (`@/lib/server/operarios`); `exigir`, `loginActivo`, `soloConSesion` (`@/lib/server/sesion`); `hoyISO` (`@/lib/types`).
- Produces: `GET /api/metricas-equipo?desde=YYYY-MM-DD&hasta=YYYY-MM-DD&agrupar=dia|semana|mes` → `200 RespuestaMetricasEquipo` · `401/403` sin sesión o sin rol · `400` con fechas malas · `503 { error }` si RPS no contesta.

- [ ] **Step 1: pruebas (fallan)**

```ts
// src/lib/__tests__/api-metricas-equipo.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const f = vi.hoisted(() => ({ fichajes: vi.fn(), pases: vi.fn(), incidencias: vi.fn(), movimientos: vi.fn(), login: true, roles: ["supervisor"] as string[] }));
vi.mock("../server/metricas-equipo-fuentes", () => ({ leerFichajesEquipo: f.fichajes, leerPasesRpsEquipo: f.pases, leerIncidenciasEquipo: f.incidencias }));
vi.mock("../server/estado-db", () => ({ leerMovimientosMetricas: f.movimientos }));
vi.mock("../server/sesion", () => ({
  loginActivo: () => f.login,
  soloConSesion: () => null,
  exigir: (_req: Request, rol?: string) => (rol && !f.roles.includes(rol) ? NextResponse.json({ error: "no" }, { status: 403 }) : { id: "angel", roles: f.roles }),
}));
import { GET } from "@/app/api/metricas-equipo/route";

beforeEach(() => {
  vi.clearAllMocks();
  f.login = true;
  f.roles = ["supervisor"];
  f.fichajes.mockResolvedValue([{ fecha: "2026-09-02", empleado: "120", minutos: 200 }]);
  f.pases.mockResolvedValue([]);
  f.incidencias.mockResolvedValue([{ fecha: "2026-09-03", orden: "0230001", minutos: 30, familia: "TOLDO FACHADA", subfamilia: null, empleado: "10" }]);
  f.movimientos.mockReturnValue([
    { at: "2026-09-01T08:00:00Z", motivo: "terminar_planteo", ofId: "0230001:5", operarioId: "jaime", observacion: null },
    { at: "2026-09-02T09:00:00Z", motivo: "aprobar", ofId: "0230001:5", operarioId: "tamara", observacion: null },
  ]);
});

const pedir = (q: string) => GET(new Request(`http://localhost/api/metricas-equipo?${q}`));

describe("/api/metricas-equipo", () => {
  it("403 a quien no es supervisor", async () => {
    f.roles = ["tecnico"];
    expect((await pedir("desde=2026-09-01&hasta=2026-09-30")).status).toBe(403);
  });

  it("400 con fechas malas", async () => {
    expect((await pedir("desde=ayer&hasta=2026-09-30")).status).toBe(400);
    expect((await pedir("desde=2026-10-01&hasta=2026-09-30")).status).toBe(400);
  });

  it("atribuye al autor de Coordina y la incidencia también", async () => {
    const r = await pedir("desde=2026-09-01&hasta=2026-09-30&agrupar=mes");
    expect(r.status).toBe(200);
    const d = await r.json();
    const jaime = d.metricas.tecnicos.find((t: { empleado: string }) => t.empleado === "120");
    expect(jaime).toMatchObject({ minutos: 200, ofs: 1, incidencias: 1, pctIncidencias: 100 });
    expect(d.metricas.general.map((p: { clave: string }) => p.clave)).toEqual(["2026-09"]);
    // Ángel no sale entre los técnicos
    expect(d.tecnicos.map((t: { operarioId: string }) => t.operarioId)).not.toContain("angel");
    expect(f.fichajes).toHaveBeenCalledWith({ desde: "2026-09-01", hasta: "2026-09-30" }, expect.arrayContaining(["10", "120", "170", "187", "195"]));
  });

  it("503 si RPS no contesta", async () => {
    f.fichajes.mockRejectedValue(new Error("timeout"));
    expect((await pedir("desde=2026-09-01&hasta=2026-09-30")).status).toBe(503);
  });
});
```

- [ ] **Step 2: comprobar que fallan**

Run: `pnpm vitest run src/lib/__tests__/api-metricas-equipo.test.ts`
Expected: FAIL (no existe la ruta).

- [ ] **Step 3: implementar**

```ts
// src/app/api/metricas-equipo/route.ts
import { NextResponse } from "next/server";
import { atribuirIncidencias, calcularMetricasEquipo, finalizadasCoordina, unirPases, type Agrupar, type RespuestaMetricasEquipo } from "@/lib/metricas-equipo";
import { leerFichajesEquipo, leerIncidenciasEquipo, leerPasesRpsEquipo } from "@/lib/server/metricas-equipo-fuentes";
import { leerMovimientosMetricas } from "@/lib/server/estado-db";
import { codigoRpsDe, operariosDeSeccion } from "@/lib/server/operarios";
import { exigir, loginActivo, soloConSesion } from "@/lib/server/sesion";
import { hoyISO } from "@/lib/types";

// ─── /api/metricas-equipo ────────────────────────────────────────────────────
// Solo supervisores: compara a cada técnico con sus compañeros. Ver
// docs/superpowers/specs/2026-12-17-metricas-equipo-design.md.

export const dynamic = "force-dynamic";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** Ángel supervisa y no plantea: sus tiempos casi a cero no dicen nada. */
const NO_PLANTEAN = new Set(["angel"]);

export async function GET(req: Request) {
  if (loginActivo()) {
    const yo = exigir(req, "supervisor");
    if (yo instanceof NextResponse) return yo;
  } else {
    const corte = soloConSesion(req);
    if (corte) return corte;
  }

  const q = new URL(req.url).searchParams;
  const hoy = hoyISO();
  const desde = q.get("desde") ?? `${hoy.slice(0, 7)}-01`;
  const hasta = q.get("hasta") ?? hoy;
  if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta)
    return NextResponse.json({ error: "Periodo no válido" }, { status: 400 });
  const pedida = q.get("agrupar");
  const agrupar: Agrupar = pedida === "semana" || pedida === "mes" ? pedida : "dia";
  const periodo = { desde, hasta };

  const tecnicos = operariosDeSeccion("ot")
    .filter((id) => !NO_PLANTEAN.has(id))
    .map((operarioId) => ({ operarioId, empleado: codigoRpsDe(operarioId) }))
    .filter((t): t is { operarioId: string; empleado: string } => !!t.empleado);
  const codigos = tecnicos.map((t) => t.empleado);

  try {
    const [fichajes, pasesRps, incidenciasRps] = await Promise.all([
      leerFichajesEquipo(periodo, codigos),
      leerPasesRpsEquipo(periodo),
      leerIncidenciasEquipo(periodo),
    ]);
    // El histórico entero hasta el final del periodo: el autor de una OF puede
    // haberla entregado antes de que empiece.
    const finExclusivo = new Date(`${hasta}T00:00:00.000Z`);
    finExclusivo.setUTCDate(finExclusivo.getUTCDate() + 1);
    const historico = leerMovimientosMetricas(undefined, finExclusivo.toISOString(), "ot");
    const coordina = finalizadasCoordina(historico, periodo, codigoRpsDe);
    const metricas = calcularMetricasEquipo({
      fichajes,
      pases: unirPases(coordina.pases, pasesRps, coordina.conRegistro),
      incidencias: atribuirIncidencias(incidenciasRps, coordina.autores, codigoRpsDe),
      tecnicos: codigos,
      periodo,
      agrupar,
    });
    const cuerpo: RespuestaMetricasEquipo = { metricas, tecnicos };
    return NextResponse.json(cuerpo, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[metricas-equipo] RPS no contesta:", (e as Error).message);
    return NextResponse.json({ error: "RPS no contesta ahora mismo" }, { status: 503 });
  }
}
```

- [ ] **Step 4: comprobar que pasa**

Run: `pnpm vitest run src/lib/__tests__/api-metricas-equipo.test.ts src/lib/__tests__/metricas-equipo.test.ts && pnpm exec tsc --noEmit && pnpm lint src/app/api/metricas-equipo`
Expected: PASS.

---

### Task 4: eje de la gráfica por día o semana (`MetricasGrafica`)

**Files:**
- Modify: `src/components/MetricasGrafica.tsx:22-23,60-69,149,157,161,168`
- Test: `src/lib/__tests__/metricas-grafica-eje.test.ts` (ya existe: añadir un caso)

**Interfaces:**
- Produces: la prop opcional `etiqueta?: (clave: string, largo: boolean) => string`. Sin ella se comporta como hoy: `nombreMes`. `clave` es lo que vaya en `puntos[].mes`.

- [ ] **Step 1: leer la prueba existente** `src/lib/__tests__/metricas-grafica-eje.test.ts` y añadir un caso con la misma forma de renderizado que ya use. El caso: con `etiqueta={(c) => c.slice(8)}` y puntos `2026-01-07` y `2026-01-08`, el eje muestra «07» y «08». Si la prueba existente no renderiza componentes, no añadirla; la verificación de la tarea 5 en el navegador cubre esto.

- [ ] **Step 2: implementar**: añadir `etiqueta` a las props y sustituir las cuatro llamadas a `nombreMes(...)`:
  - línea 149 (aria-label): `${etiquetaDe(p.mes, true)}` en lugar de `${p.mes}`;
  - línea 157: `etiquetaDe(p.mes, false)`;
  - líneas 161 y 168: `etiquetaDe(filaActiva.mes, true)`.

```tsx
// dentro de MetricasGrafica, tras leer las props:
const etiquetaDe = (clave: string, largo: boolean) => etiqueta ? etiqueta(clave, largo) : nombreMes(clave, largo || variosAnios, largo);
```

(`variosAnios` ya existe en la línea 100; declarar `etiquetaDe` después de ella.)

- [ ] **Step 3:** `pnpm vitest run src/lib/__tests__/metricas-grafica-eje.test.ts && pnpm exec tsc --noEmit`. Expected: PASS. Métricas de siempre no cambia: no pasa `etiqueta`.

---

### Task 5: la vista y sus entradas

**Files:**
- Create: `src/components/MetricasEquipoView.tsx`
- Modify: `src/components/ViewSwitcher.tsx` (tipo `Vista`, `OPCIONES`, `GRUPO`, prop `conEquipo`)
- Modify: `src/components/Board.tsx` (render de la vista; `conEquipo` en `<ViewSwitcher>`; `onVerEquipo` en `<Herramientas>`)
- Modify: `src/components/Herramientas.tsx` (entrada en Administración)

**Interfaces:**
- Consumes: `RespuestaMetricasEquipo`, `PuntoEquipo`, `ResumenTecnico`, `Agrupar` (tarea 1); `MetricasGrafica` con `etiqueta` (tarea 4); `GET /api/metricas-equipo` (tarea 3); `Operario` (`@/lib/types`; tiene `id` y `nombre`).
- Produces: `export function MetricasEquipoView({ operarios }: { operarios: Operario[] })`.

- [ ] **Step 1: la vista**

Estructura (HeroUI, como `MetricasView`; reutilizar las clases de `Panel` de `MetricasView.tsx:462-464` copiándolas, sin exportar nada de allí):
- Cabecera: título «Métricas del equipo», `<input type="date">` desde y hasta (por defecto, del día 1 del mes en curso a hoy), y un selector de tres botones Día / Semana / Mes (`role="radiogroup"`, con `aria-checked`).
- Pestañas (`role="tablist"`): «General», «Por operario», «Incidencias», «Incidencias por operario».
- Carga: `fetch(\`/api/metricas-equipo?desde=${desde}&hasta=${hasta}&agrupar=${agrupar}\`)` en un efecto con `AbortController`. Mientras carga, `aria-busy` y opacidad baja; con error (503), un mensaje: «RPS no contesta ahora mismo. Vuelve a probar en un rato.»
- Nombre de un técnico: `operarios.find((o) => o.id === operarioId)?.nombre ?? operarioId`, usando `respuesta.tecnicos` para pasar de código de empleado a `operarioId`.
- Etiqueta del eje: `dia` → `07/01`; `semana` → `sem. 05/01`; `mes` → `ene 26` (con `largo`: «miércoles 7 de enero de 2026», «semana del 5 de enero», «enero de 2026»).

Contenido por pestaña:
1. **General**: cuatro cifras arriba (horas fichadas `total.minutos / 60`, % de jornada, OF finalizadas, minutos por OF). Debajo, tres `MetricasGrafica` (o una con tres series si las escalas lo permiten; minutos y OF no comparten escala, así que van en tres): «Horas fichadas» (`minutos / 60`, 1 decimal), «OF finalizadas», «Minutos por OF». `puntos = general.map((p) => ({ mes: p.clave, valores: [valor] }))`.
2. **Por operario**: casillas con los técnicos (todos marcados al principio). Tres gráficas con una serie por técnico marcado (`porTecnico[codigo]`). Colores: `var(--serie-1)` … si existen en el tema. Si no, los `var(--fase-*-relleno)` que ya usa `MetricasView.tsx:27-35`. Nada de hex sueltos.
3. **Incidencias**: dos gráficas («OF con incidencia», «Minutos de incidencia») sobre `general`. Al lado, el ranking de `familias`: cada familia es un `<details>` con su `n` y sus minutos, y dentro sus subfamilias.
4. **Incidencias por operario**: una tabla con Técnico, OF finalizadas, OF con incidencia, % y minutos, una fila por `tecnicos[]` y otra final con el `total` del equipo. Cifras con `tabular-nums`; `—` cuando sea `null`.

Ayuda breve bajo el título, con `title` en las cifras:
- «Minutos por OF = tiempo fichado ÷ OF finalizadas. Cuanto menos, mejor.»
- «% de jornada sobre 7,5 h por técnico que fichó ese día.»
- «Incidencia = error de planteamiento apuntado por el taller.»

- [ ] **Step 2: entradas**

`ViewSwitcher.tsx`:
```ts
// tipo Vista: añadir | "equipo"
// OPCIONES, justo después de metricas:
{ id: "equipo", label: "Equipo" },
// GRUPO: equipo: 2
// props: conEquipo = false, y en el filtro: (id !== "equipo" || conEquipo) &&
// añadir conEquipo a la lista de dependencias del efecto de la línea 98
```

`Board.tsx`:
```tsx
const esSupervisor = !!sesion?.roles.includes("supervisor");
// en <ViewSwitcher … conEquipo={esSupervisor} />
// junto al bloque de vista === "metricas":
{vista === "equipo" && esSupervisor && (
  <div className="min-h-0 flex-1 p-4 bajo:p-3">
    <MetricasEquipoView operarios={operarios} />
  </div>
)}
// en <Herramientas … onVerEquipo={esSupervisor ? () => setVista("equipo") : undefined} />
```
Si `sesion` es `null` (login apagado, desarrollo), usar los roles que use Board para `puedeVerComoDireccion`. Buscar cómo obtiene `sesion` y seguir ese patrón. Si `?v=equipo` llega a quien no es supervisor, añadir `equipo` donde Board corrige vistas no permitidas (líneas 687-706: ahí cambia `casa` por `lista` cuando no toca).

`Herramientas.tsx`, dentro de `<Plegable titulo="Administración">`, tras «Ver la lista de»:
```tsx
{esSupervisor && onVerEquipo && (
  <button type="button" onClick={() => { onVerEquipo(); setOpen(false); }}
    title="Tiempo fichado, OF finalizadas e incidencias de cada técnico."
    className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs font-semibold text-text hover:bg-surface-2">
    Métricas del equipo
  </button>
)}
```
con la prop `onVerEquipo?: () => void` documentada.

- [ ] **Step 3: verificación**

Run: `pnpm exec tsc --noEmit && pnpm lint && pnpm vitest run`
Expected: todo en verde (salvo los fallos que ya existieran antes; anotarlos).

En el navegador lo comprueba el coordinador (`pnpm dev` con `DATASOURCE=mock`, que devuelve listas vacías): las cuatro pestañas, el selector de periodo, Día/Semana/Mes, tema claro y oscuro, y que un técnico no ve ni la pestaña ni la entrada. Con datos reales, contra RPS.

---

## Integración (coordinador)

1. Revisar el diff de cada trabajador contra este plan y el spec.
2. Integrar en local sin commit.
3. `pnpm vitest run && pnpm exec tsc --noEmit && pnpm lint`.
4. Contraste con RPS real: `VALIDAR_RPS_EQUIPO=1 DATASOURCE=rps node --env-file=.env.local node_modules/vitest/vitest.mjs run scripts/verificar-metricas-equipo.test.ts`.
5. Comprobar la vista en el navegador con datos reales: Alberto el 07/01/2026 = 192 min.
6. Borrar `.tmp-angel/`.
7. Pedir a Iván el visto bueno antes de hacer commit. El mensaje llevará `Novedad[ot]: nuevo | …`, porque es una función nueva para el supervisor.
