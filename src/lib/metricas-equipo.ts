import type { MovimientoRegistrado } from "./metricas";
import { partesLocales, partirOfId } from "./bonos";
import { FESTIVOS } from "./horario-laboral";
import { COORDINA_EN_USO, fechaDelPase } from "./metricas-personales";

// ─── Métricas del equipo (para el supervisor de OT) ─────────────────────────
// Ver docs/superpowers/specs/2026-12-17-metricas-equipo-design.md. Aquí no hay
// E/S: entran filas de RPS y movimientos de Coordina, y salen las series.

export const JORNADA_MIN = 450;
export type Agrupar = "dia" | "semana" | "mes";
export interface FichajeDia { fecha: string; empleado: string; minutos: number }
export interface PaseEquipo { fecha: string; orden: string; empleado: string | null }
export interface IncidenciaEquipo { fecha: string; cierre: string | null; orden: string; minutos: number; familia: string; subfamilia: string | null; empleado: string | null }
// ─── Contrato con la vista (fijado el 21/12/2026; cambiarlo en los dos lados) ──
/** Un punto de la serie. `eficiencia` (min/OF) es null si no hubo OF o no
 *  hubo minutos fichados: «0 min/OF» se leería como rendimiento perfecto. */
export interface PuntoEquipo { clave: string; minutos: number; diasPersona: number; pctJornada: number | null; ofs: number; eficiencia: number | null; incidencias: number; minutosIncidencia: number }
export interface ResumenTecnico { empleado: string; minutos: number; diasPersona: number; pctJornada: number | null; ofs: number; eficiencia: number | null; incidencias: number; minutosIncidencia: number; pctIncidencias: number | null }
export interface FamiliaIncidencias { familia: string; n: number; minutos: number; subfamilias: { subfamilia: string; n: number; minutos: number }[] }
export interface MetricasEquipo {
  agrupar: Agrupar;
  periodo: { desde: string; hasta: string };
  /** El equipo = técnicos de OT (actuales e históricos). `general` y `total`
   *  NO incluyen `otros`: así minutos y OF son de las mismas personas y la
   *  eficiencia sale bien. La vista enseña `otros` aparte. */
  general: PuntoEquipo[];
  porTecnico: Record<string, PuntoEquipo[]>;
  total: ResumenTecnico;
  tecnicos: ResumenTecnico[];
  /** OF e incidencias de quien no es técnico de OT (Ángel, otra sección) o sin
   *  autor. `empleado: "otros"`, sin minutos: sus fichajes no se leen. */
  otros: ResumenTecnico;
  familias: FamiliaIncidencias[];
  /** Las incidencias del periodo, fechadas en el pase de la OF, para filtrar
   *  por familia/subfamilia y ver el detalle en la vista. */
  incidencias: IncidenciaEquipo[];
  /** Laborables de lunes a viernes que son festivo de empresa (YYYY-MM-DD). */
  festivos: string[];
}
/** `operarioId` null y `activo` false = técnico histórico que ya no está en
 *  Coordina (p. ej. quien se fue a principios de 2026). */
export interface TecnicoEquipo { empleado: string; operarioId: string | null; nombre: string; activo: boolean }
export interface RespuestaMetricasEquipo { metricas: MetricasEquipo; tecnicos: TecnicoEquipo[] }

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

/** Pases del periodo, fechas de todas las aprobaciones y autor de la última
 *  aprobación de cada orden en el histórico completo. */
export function finalizadasCoordina(
  historico: readonly MovimientoRegistrado[],
  periodo: { desde: string; hasta: string },
  codigoRps: (operarioId: string) => string | null,
): { pases: PaseEquipo[]; conRegistro: Set<string>; autores: Map<string, string | null>; aprobaciones: Map<string, string[]> } {
  const autores = new Map<string, string | null>();
  const aprobaciones = new Map<string, string[]>();
  const conRegistro = new Set<string>();
  const entregas = new Map<string, string | null>();
  const ultima = new Map<string, PaseEquipo>();
  for (const m of [...historico].sort((a, b) => a.at.localeCompare(b.at))) {
    const orden = ordenDe(m.ofId);
    if (ENTREGA.has(m.motivo)) entregas.set(orden, m.operarioId ?? null);
    if (APROBAR.has(m.motivo)) {
      const autor = entregas.get(orden) ?? null;
      conRegistro.add(orden);
      autores.set(orden, autor);
      const { fecha } = partesLocales(Date.parse(m.at));
      const fechas = aprobaciones.get(orden) ?? [];
      fechas.push(fecha);
      aprobaciones.set(orden, fechas);
      if (dentro(fecha, periodo)) ultima.set(orden, { fecha, orden, empleado: autor ? codigoRps(autor) : null });
    }
  }
  const pases = [...ultima.values()].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.orden.localeCompare(b.orden));
  return { pases, conRegistro, autores, aprobaciones };
}

export function unirPases(coordina: readonly PaseEquipo[], rps: readonly PaseEquipo[], conRegistro: ReadonlySet<string>): PaseEquipo[] {
  return [...coordina, ...rps.filter((p) => p.fecha < COORDINA_EN_USO && !conRegistro.has(p.orden))];
}

export function atribuirIncidencias(
  incidencias: readonly IncidenciaEquipo[],
  autores: ReadonlyMap<string, string | null>,
  aprobaciones: ReadonlyMap<string, readonly string[]>,
  codigoRps: (operarioId: string) => string | null,
): IncidenciaEquipo[] {
  return incidencias.map((i) => {
    const autor = autores.get(i.orden);
    const empleado = autor != null ? codigoRps(autor) : i.empleado;
    const fecha = fechaDelPase(aprobaciones.get(i.orden) ?? (i.cierre ? [i.cierre] : []), i.fecha);
    return { ...i, fecha, empleado };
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
  const minutosRedondeados = un(minutos);
  const diasPersona = new Set(f.filter((x) => x.minutos > 0).map((x) => `${x.fecha}|${x.empleado}`)).size;
  const ofs = new Set(p.map((x) => x.orden)).size;
  const incid = new Set(i.map((x) => x.orden)).size;
  return {
    clave,
    minutos: minutosRedondeados,
    diasPersona,
    pctJornada: diasPersona ? un((minutos / (JORNADA_MIN * diasPersona)) * 100) : null,
    ofs,
    eficiencia: ofs && minutosRedondeados !== 0 ? un(minutos / ofs) : null,
    incidencias: incid,
    minutosIncidencia: un(i.reduce((s, x) => s + x.minutos, 0)),
    pctIncidencias: ofs ? un((incid / ofs) * 100) : null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const sinPct = ({ pctIncidencias, ...p }: PuntoConPct): PuntoEquipo => p;
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const sinClave = (empleado: string, { clave, ...r }: PuntoConPct): ResumenTecnico => ({ empleado, ...r });

export function calcularMetricasEquipo(e: {
  fichajes: readonly FichajeDia[]; pases: readonly PaseEquipo[]; incidencias: readonly IncidenciaEquipo[];
  tecnicos: readonly string[]; periodo: { desde: string; hasta: string }; agrupar: Agrupar;
}): MetricasEquipo {
  const { periodo, agrupar } = e;
  const codigos = new Set(e.tecnicos);
  const esTecnico = (x: { empleado: string | null }) => x.empleado !== null && codigos.has(x.empleado);
  const fichajes = e.fichajes.filter((x) => dentro(x.fecha, periodo));
  const fichajesEquipo = fichajes.filter(esTecnico);
  // Una orden, una vez: el día de su última finalización en el periodo.
  const ultimo = new Map<string, PaseEquipo>();
  for (const p of e.pases) if (dentro(p.fecha, periodo) && (!ultimo.has(p.orden) || ultimo.get(p.orden)!.fecha < p.fecha)) ultimo.set(p.orden, p);
  const pases = [...ultimo.values()];
  const incidencias = e.incidencias.filter((x) => dentro(x.fecha, periodo));
  const pasesEquipo = pases.filter(esTecnico);
  const incidenciasEquipo = incidencias.filter(esTecnico);

  const dias = new Set<string>();
  const festivos: string[] = [];
  for (let d = periodo.desde; d <= periodo.hasta; d = sumar(d, 1)) {
    if (diaSemana(d) % 6 !== 0) {
      dias.add(d);
      if (FESTIVOS.has(d)) festivos.push(d);
    }
    if (d === periodo.hasta) break;
  }
  for (const x of [...fichajes, ...pases, ...incidencias]) dias.add(x.fecha);
  const claves = [...new Set([...dias].sort().map((d) => claveDe(d, agrupar)))];

  const general = puntos(claves, agrupar, fichajesEquipo, pasesEquipo, incidenciasEquipo);
  const porTecnico: Record<string, PuntoConPct[]> = {};
  const tecnicos: ResumenTecnico[] = [];
  for (const t of codigos) {
    const f = fichajesEquipo.filter((x) => x.empleado === t);
    const p = pasesEquipo.filter((x) => x.empleado === t);
    const i = incidenciasEquipo.filter((x) => x.empleado === t);
    porTecnico[t] = puntos(claves, agrupar, f, p, i);
    tecnicos.push(sinClave(t, resumen(t, f, p, i)));
  }
  const total = sinClave("equipo", resumen("equipo", fichajesEquipo, pasesEquipo, incidenciasEquipo));
  const otros = sinClave("otros", resumen("otros", [], pases.filter((x) => !esTecnico(x)), incidencias.filter((x) => !esTecnico(x))));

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
    total,
    tecnicos,
    otros,
    familias,
    incidencias,
    festivos,
  };
}
