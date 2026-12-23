import { leerDevolucion } from "./devolucion";
import { ESTADO_INSTALADO, estadoInstalacion, resumenInstalacion, type AvisoInstalacion } from "./instalacion";
import type { Rol } from "./types";

export interface AccionRecorrido {
  fecha: string;
  /** Hora de la oficina (HH:MM), para leer el tramo. */
  hora?: string;
  /** Instante exacto (ms): mide los tramos sin el redondeo del minuto. */
  ms?: number;
  motivo: "terminar_planteo" | "aprobar" | "aprobar_sin_revision" | "aprobar_corregida" | "devolver" |
    "empezar_planteo" | "retomar" | "fichar" | "recuperar_planteo" | "recuperar_aprobada" | "reabrir" |
    "volver_a_plantear" | "cerrar_en_rps" |
    "completar" | "recuperar_pedido" | "devolver_al_historial";
  por: string | null;
  /** `estado`: en el que queda la OF. Los apuntes sin él lo toman de la acción. */
  tareas: { ofId: string; observacion: string | null; estado?: string }[];
}

/** Un momento, en día y hora de la oficina. `ms` es el instante exacto. */
export interface Instante { fecha: string; hora?: string; ms?: number }

/** Un rato de reloj en una OF. Sin `hasta`: sigue corriendo. */
export interface FichajeRecorrido { of: string; rol: Rol; desde: Instante; hasta: Instante | null }

export interface HechosRecorrido {
  pedido: string;
  fechaPedido: string | null;
  ofs: { of: string; creada: string | null }[];
  fabricacion: { of: string; fin: string | null; cerrada: boolean; incoherente?: boolean }[];
  cierreOT: string | null;
  acciones: AccionRecorrido[];
  fichajes: FichajeRecorrido[];
  entrega: {
    lineas: { id: string; of: string | null; cantidad: number; pendiente: boolean }[];
    albaranes: { id: string; codigo: string; fecha: string | null; lineas: { id: string; cantidad: number }[] }[];
  } | null;
  instalacion: { linea: string; of: string | null; aviso: AvisoInstalacion | null }[];
  comprometida: string | null;
  solicitada: string | null;
}

const FASES = ["Creado", "Planteado", "Pasado", "Fabricado", "Entregado", "Instalado"] as const;
type Fase = typeof FASES[number];
type Tono = "neutro" | "normal" | "tarde" | "devuelta" | "recuperada" | "planteo" | "revision" | "vacio";

export interface RegistroRecorrido {
  fecha: string | null;
  /** Solo en Planteado: la línea es un tramo de planteo o de revisión, o una
   *  nota (lo que dijo el revisor al devolver, o una reapertura). */
  tramo?: "planteo" | "revision" | "nota";
  /** El intervalo del tramo, ya escrito: «09/12 09:25 → 09:34». */
  cuando?: string;
  /** Nota de una reapertura: vuelta atrás tras aprobar. */
  vuelve?: boolean;
  vuelta: number;
  referencia: string;
  texto: string;
  aviso?: string;
  por?: string | null;
  completo?: boolean;
  hueco?: boolean;
  devuelta?: boolean;
}

export interface PuntoRecorrido {
  fecha: string;
  x: number;
  tono: Tono;
  grande: boolean;
  hueco: boolean;
  registros: RegistroRecorrido[];
}

interface Vuelta {
  numero: number;
  comienzo?: AccionRecorrido;
  cancelacion?: AccionRecorrido;
}

export interface FilaRecorrido {
  fase: Fase;
  titulo: string;
  resumen: string;
  estado?: string;
  /** `desde`/`hasta` y sus posiciones: los días que rotulan la barra (o el
   *  punto, si coinciden). `extra` va tras la fecha final: «2 planteos». */
  grupos: {
    numero: number; subtitulo: string; separador?: string; cancelacion?: string; registros: RegistroRecorrido[];
    desde?: string; hasta?: string; x0?: number; x1?: number; extra?: string;
  }[];
  puntos: PuntoRecorrido[];
  tramos: { vuelta: number; x: number; ancho: number; tono: Tono }[];
}

const DIA = 86_400_000;
const numeroDia = (fecha: string) => Date.parse(fecha) / DIA;
const dias = (a: string, b: string) => numeroDia(b) - numeroDia(a);
export const diaRecorrido = (fecha: string) => `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
const fechaDeDia = (dia: number) => new Date(dia * DIA).toISOString().slice(0, 10);
const ofDe = (ofId: string) => ofId.split(":")[0];
const listaOf = (accion: AccionRecorrido) => [...new Set(accion.tareas.map((t) => ofDe(t.ofId)))].join(", ");
const por = (accion: AccionRecorrido) => accion.por ? ` por ${accion.por}` : "";
const textoRecuperacion = (accion: AccionRecorrido) => {
  const ofs = listaOf(accion);
  return `↺ Recuperado ${diaRecorrido(accion.fecha)}${por(accion)}${ofs ? ` · rectificar ${ofs}` : ""}`;
};

// ── Planteado: tramos de planteo y de revisión ─────────────────────────────
// Iván, 14/12/2026: un apunte por acción repetía «Planteada» y no se leía.
// Ahora cada OF es una sucesión de tramos (planteo → revisión → planteo…), con
// su inicio y su fin. Cada apunte del log guarda el estado en que queda la
// OF; los antiguos sin él lo toman de la acción.

type Motivo = AccionRecorrido["motivo"];
type Etapa = "planteo" | "revision";
interface TramoPlanteo {
  tipo: Etapa; of: string; vuelta: number;
  /** null: el log no guarda cuándo empezó (planteos de antes del log). */
  desde: Instante | null;
  /** null: sigue abierto. */
  hasta: Instante | null;
  texto: string; aprobada?: boolean; devuelta?: boolean; nota?: string;
  /** Lo abrió el revisor al devolver: ese día el autor aún no hizo nada. */
  trasDevolver?: boolean;
}
interface NotaPlanteo { tipo: "nota"; of: string; vuelta: number; en: Instante; texto: string }
type LineaPlanteo = TramoPlanteo | NotaPlanteo;

const ESTADO_TRAS: Partial<Record<Motivo, string>> = {
  empezar_planteo: "en_curso", retomar: "en_curso", recuperar_planteo: "en_curso",
  recuperar_aprobada: "en_curso", volver_a_plantear: "en_curso",
  terminar_planteo: "por_revisar", reabrir: "en_revision", devolver: "devuelta",
  aprobar: "aprobada", aprobar_sin_revision: "aprobada", aprobar_corregida: "aprobada", cerrar_en_rps: "aprobada",
};
// Devuelta cuenta como planteo: la OF está otra vez en manos de su autor.
const ETAPA_DE: Partial<Record<string, Etapa>> = {
  en_curso: "planteo", devuelta: "planteo", por_revisar: "revision", en_revision: "revision",
};
/** Lo que da por bueno un planteo sin pasar (otra vez) por revisión. */
const CIERRA_PLANTEO: Partial<Record<Motivo, string>> = {
  aprobar_sin_revision: "sin revisión", aprobar_corregida: "dada por corregida", cerrar_en_rps: "terminada en RPS",
};
const REABRE: Partial<Record<Motivo, string>> = {
  recuperar_aprobada: "Reabierta para corregir", reabrir: "Revisión reabierta", volver_a_plantear: "Vuelta a plantear",
};
/** Menos de un minuto: recuperar y volver a pasar. No cuenta como tramo. */
const TRAMO_MINIMO = 1;

const minutos = (i: Instante) => {
  if (i.ms !== undefined) return i.ms / 60_000;
  const [h, m] = (i.hora ?? "00:00").split(":").map(Number);
  return numeroDia(i.fecha) * 1440 + h * 60 + m;
};
const momento = (i: Instante) => `${diaRecorrido(i.fecha)}${i.hora ? ` ${i.hora}` : ""}`;
function cuando({ desde, hasta }: Pick<TramoPlanteo, "desde" | "hasta">) {
  if (!hasta) return `${momento(desde!)} → sigue`;
  if (!desde) return `→ ${momento(hasta)}`;
  if (desde.fecha !== hasta.fecha) return `${momento(desde)} → ${momento(hasta)}`;
  if (!desde.hora || !hasta.hora) return diaRecorrido(desde.fecha);
  return `${momento(desde)} → ${hasta.hora}`;
}

function seguirPlanteo() {
  const porOf = new Map<string, { abierto: TramoPlanteo | null; lineas: LineaPlanteo[] }>();
  return {
    paso(a: AccionRecorrido, vuelta: number) {
      const en: Instante = { fecha: a.fecha, ...(a.hora ? { hora: a.hora } : {}), ...(a.ms !== undefined ? { ms: a.ms } : {}) };
      for (const t of a.tareas) {
        const estado = t.estado ?? ESTADO_TRAS[a.motivo];
        if (!estado) continue;
        const etapa = ETAPA_DE[estado] ?? null;
        const of = ofDe(t.ofId);
        const s = porOf.get(of) ?? { abierto: null, lineas: [] };
        porOf.set(of, s);
        if (s.abierto && s.abierto.tipo === etapa) continue;
        const reabre = REABRE[a.motivo];
        if (reabre && !s.abierto) s.lineas.push({ tipo: "nota", of, vuelta, en, texto: `↩ ${reabre} el ${momento(en)}${por(a)}` });
        // Lo que cierra un tramo que el log no vio empezar.
        let cerrado = s.abierto;
        if (!cerrado) {
          const tipo: Etapa | null = a.motivo === "terminar_planteo" || CIERRA_PLANTEO[a.motivo] ? "planteo"
            : a.motivo === "aprobar" || a.motivo === "devolver" ? "revision" : null;
          if (tipo) s.lineas.push(cerrado = { tipo, of, vuelta, desde: null, hasta: null, texto: "" });
        }
        if (cerrado) {
          cerrado.hasta = en;
          if (cerrado.tipo === "planteo") {
            if (a.motivo === "terminar_planteo" || CIERRA_PLANTEO[a.motivo]) {
              cerrado.texto = [a.por, CIERRA_PLANTEO[a.motivo]].filter(Boolean).join(" · ");
            }
            cerrado.aprobada = !!CIERRA_PLANTEO[a.motivo];
          } else if (a.motivo === "aprobar") {
            Object.assign(cerrado, { texto: `aprobada${por(a)}`, aprobada: true });
          } else if (a.motivo === "devolver") {
            Object.assign(cerrado, { texto: `devuelta${por(a)}`, devuelta: true, nota: leerDevolucion(t.observacion).nota || undefined });
          } else if (a.motivo === "recuperar_planteo") cerrado.texto = `la recuperó${por(a)} antes de revisarla`;
        }
        // El planteo lleva a su autor (tras devolver, no a quien la devolvió); la
        // revisión, a quien la cierra.
        s.abierto = etapa ? { tipo: etapa, of, vuelta, desde: en, hasta: null, texto: etapa === "planteo" && a.motivo !== "devolver" ? a.por ?? "" : "",
            ...(a.motivo === "devolver" ? { trasDevolver: true } : {}) } : null;
        if (s.abierto) s.lineas.push(s.abierto);
      }
    },
    /** Al pasar o devolver el pedido al Historial no queda nada a medias. */
    cerrar(a: AccionRecorrido) {
      for (const s of porOf.values()) {
        if (s.abierto) s.abierto.hasta = { fecha: a.fecha, ...(a.hora ? { hora: a.hora } : {}), ...(a.ms !== undefined ? { ms: a.ms } : {}) };
        s.abierto = null;
      }
    },
    /** Por OF: sin los tramos de menos de un minuto, y juntando los que quedan
     *  pegados (recuperar y volver a pasar al momento es la misma revisión). */
    lineas(): LineaPlanteo[][] {
      return [...porOf.values()].map(({ lineas }) => {
        const juntas: LineaPlanteo[] = [];
        for (const l of lineas) {
          if (l.tipo !== "nota" && l.desde && l.hasta && (l.desde.hora || l.desde.ms !== undefined)
            && minutos(l.hasta) - minutos(l.desde) < TRAMO_MINIMO) continue;
          const previa = juntas.at(-1);
          if (previa && previa.tipo !== "nota" && l.tipo === previa.tipo && l.vuelta === previa.vuelta
            && previa.hasta && l.desde && Math.abs(minutos(l.desde) - minutos(previa.hasta)) < TRAMO_MINIMO) {
            Object.assign(previa, { hasta: l.hasta, texto: l.texto || previa.texto, aprobada: l.aprobada, devuelta: l.devuelta, nota: l.nota });
          } else juntas.push(l);
        }
        return juntas;
      });
    },
  };
}

/** Lo fichado dentro de un tramo: misma OF, mismo rol y mientras duró. */
function fichajesDe(t: TramoPlanteo, fichajes: readonly FichajeRecorrido[]) {
  const rol = t.tipo === "planteo" ? "plantear" : "revisar";
  const desde = t.desde ? minutos(t.desde) : -Infinity;
  const hasta = t.hasta ? minutos(t.hasta) : Infinity;
  return fichajes
    .filter((f) => f.of === t.of && f.rol === rol && minutos(f.desde) < hasta && (f.hasta ? minutos(f.hasta) : Infinity) > desde)
    .sort((a, b) => minutos(a.desde) - minutos(b.desde));
}

/** Los días que se trabajó en un tramo (Iván, 23/12/2026): los que se fichó.
 *  La espera no cuenta: mandado a revisar el 22 y revisado el 23 es revisión
 *  solo del 23. Sin fichajes quedan los días en que alguien hizo algo: al
 *  empezar y al terminar el planteo, y al resolver la revisión. */
function diasTrabajados(t: TramoPlanteo, fichajes: readonly FichajeRecorrido[], hoy: string): string[] {
  if (fichajes.length) return [...new Set(fichajes.flatMap((f) => {
    const primero = numeroDia(f.desde.fecha);
    const ultimo = Math.max(primero, numeroDia((f.hasta ?? t.hasta)?.fecha ?? hoy));
    return Array.from({ length: ultimo - primero + 1 }, (_, i) => fechaDeDia(primero + i));
  }))];
  if (t.tipo === "revision") return t.hasta && (t.aprobada || t.devuelta) ? [t.hasta.fecha] : [];
  return [...new Set([!t.trasDevolver && t.desde?.fecha, t.hasta?.fecha].filter((f): f is string => !!f))];
}

/** El intervalo que se lee en el panel: el fichado, si lo hay. */
function cuandoTrabajado(t: TramoPlanteo, fichajes: readonly FichajeRecorrido[]) {
  if (fichajes.length) return cuando({ desde: fichajes[0].desde, hasta: t.hasta && (fichajes.at(-1)!.hasta ?? t.hasta) });
  return t.tipo === "revision" && t.hasta && (t.aprobada || t.devuelta) ? momento(t.hasta) : cuando(t);
}

/** Lo que pinta la barra: días seguidos de la misma etapa, juntos. Si un día
 *  hubo planteo y revisión, van uno detrás de otro. */
function partesPlanteo(trabajo: { tipo: Etapa; dias: string[] }[]) {
  const etapasPorDia = new Map<string, Set<Etapa>>();
  for (const { tipo, dias } of trabajo) for (const d of dias) etapasPorDia.set(d, (etapasPorDia.get(d) ?? new Set()).add(tipo));
  const partes: { tono: Etapa; desde: string; hasta: string }[] = [];
  for (const [dia, etapas] of [...etapasPorDia].sort(([a], [b]) => a.localeCompare(b))) {
    for (const tono of (["planteo", "revision"] as const).filter((e) => etapas.has(e))) {
      const previa = partes.at(-1);
      if (previa?.tono === tono && dias(previa.hasta, dia) <= 1) previa.hasta = dia;
      else partes.push({ tono, desde: dia, hasta: dia });
    }
  }
  return partes;
}

export function calcularRecorrido(hechos: HechosRecorrido, hoy: string) {
  const metaFecha = hechos.comprometida ?? hechos.solicitada;
  const vueltas: Vuelta[] = [{ numero: 1 }];
  const registros = new Map(FASES.map((fase) => [fase, [] as RegistroRecorrido[]]));
  const poner = (fase: Fase, registro: RegistroRecorrido) => registros.get(fase)!.push(registro);
  const creadaPorOf = new Map(hechos.ofs.map((o) => [o.of, o.creada]));
  const anteriorAOf = (fecha: string | null, of: string | null) => {
    const creada = of ? creadaPorOf.get(of) : null;
    return !!(fecha && creada && fecha < creada);
  };
  const pases = new Map<number, string>();
  const avisosDeFecha = (fecha: string | null, vuelta: number) => {
    if (!fecha) return undefined;
    const pase = pases.get(vuelta);
    const avisos: string[] = [];
    if (pase && fecha < pase) avisos.push(`antes del pase (${diaRecorrido(pase)})`);
    if (metaFecha && fecha === metaFecha) avisos.push("día de la meta");
    if (metaFecha && fecha > metaFecha) avisos.push(`+${dias(metaFecha, fecha)} d sobre la meta`);
    return avisos.join(" · ") || undefined;
  };

  // El log conserva el orden intradía. RPS solo aporta el día: los hechos de
  // ese día se colocan tras los movimientos de CoordinaOT.
  const cambiosVuelta: { fecha: string; numero: number }[] = [];
  let actual = vueltas[0];
  let ultimaPasada = actual;
  const planteo = seguirPlanteo();
  for (const a of hechos.acciones) {
    switch (a.motivo) {
      case "recuperar_pedido":
        actual = { numero: vueltas.length + 1, comienzo: a };
        vueltas.push(actual);
        cambiosVuelta.push({ fecha: a.fecha, numero: actual.numero });
        planteo.paso(a, actual.numero);
        break;
      case "devolver_al_historial":
        planteo.cerrar(a);
        if (actual !== ultimaPasada) {
          actual.cancelacion = a;
          actual = ultimaPasada;
          cambiosVuelta.push({ fecha: a.fecha, numero: actual.numero });
        }
        break;
      case "completar": {
        const incoherente = a.tareas.some((t) => anteriorAOf(a.fecha, ofDe(t.ofId)));
        if (!incoherente && !pases.has(actual.numero)) pases.set(actual.numero, a.fecha);
        ultimaPasada = actual;
        planteo.cerrar(a);
        poner("Pasado", {
          fecha: incoherente ? null : a.fecha, vuelta: actual.numero, referencia: listaOf(a),
          texto: "Pasado a Producción", por: a.por, completo: !incoherente,
          aviso: incoherente ? `Fecha incoherente en RPS (${diaRecorrido(a.fecha)})` : undefined,
        });
        break;
      }
      default:
        planteo.paso(a, actual.numero);
    }
  }
  // Una línea por tramo, OF a OF. La barra sale de los tramos con fecha
  // coherente; el panel los enseña todos.
  type TramoTrabajado = TramoPlanteo & { dias: string[] };
  const tramosPorVuelta = new Map<number, TramoTrabajado[][]>();
  for (const lineas of planteo.lineas()) {
    const validos = new Map<number, TramoTrabajado[]>();
    for (const l of lineas) {
      if (l.tipo === "nota") {
        poner("Planteado", { fecha: l.en.fecha, vuelta: l.vuelta, referencia: l.of, tramo: "nota", texto: l.texto, vuelve: true });
        continue;
      }
      const fichado = fichajesDe(l, hechos.fichajes);
      const trabajados = diasTrabajados(l, fichado, hoy);
      const inicio = trabajados[0] ?? (l.desde ?? l.hasta)!.fecha;
      const incoherente = anteriorAOf((l.hasta ?? l.desde)!.fecha, l.of);
      poner("Planteado", {
        fecha: incoherente ? null : inicio, vuelta: l.vuelta, referencia: l.of, tramo: l.tipo, cuando: cuandoTrabajado(l, fichado),
        texto: l.texto || (l.hasta ? "" : l.tipo === "planteo" ? "planteando" : fichado.length ? "en revisión" : "esperando revisión"),
        devuelta: l.devuelta, completo: !incoherente && !!l.aprobada,
        aviso: incoherente ? `Fecha incoherente en RPS (${diaRecorrido(l.hasta?.fecha ?? inicio)})` : undefined,
      });
      if (l.nota) poner("Planteado", { fecha: incoherente ? null : inicio, vuelta: l.vuelta, referencia: l.of, tramo: "nota", texto: `«${l.nota}»` });
      if (!incoherente) validos.set(l.vuelta, [...validos.get(l.vuelta) ?? [], { ...l, dias: trabajados }]);
    }
    for (const [vuelta, tramos] of validos) tramosPorVuelta.set(vuelta, [...tramosPorVuelta.get(vuelta) ?? [], tramos]);
  }
  const rangosPlanteo = new Map([...tramosPorVuelta].map(([vuelta, porOf]) => {
    const tramos = porOf.flat();
    // Nada trabajado aún (solo espera): el día en que se abrió el tramo.
    const partes = partesPlanteo(tramos.some((t) => t.dias.length) ? tramos
      : [{ tipo: tramos[0].tipo, dias: [(tramos[0].desde ?? tramos[0].hasta)!.fecha] }]);
    const planteos = Math.max(...porOf.map((ts) => ts.filter((t) => t.tipo === "planteo").length));
    const devoluciones = tramos.filter((t) => t.devuelta).length;
    return [vuelta, { desde: partes[0].desde, hasta: partes.at(-1)!.hasta, partes, planteos, devoluciones }];
  }));
  if (!registros.get("Pasado")!.some((r) => r.vuelta === 1) && hechos.cierreOT) {
    const candidato = hechos.cierreOT;
    // RPS puede reflejar el cierre de un replanteo posterior.
    if (!vueltas[1]?.comienzo || candidato < vueltas[1].comienzo.fecha) {
      pases.set(1, candidato);
      poner("Pasado", { fecha: candidato, vuelta: 1, referencia: "", texto: "Cierre de OT en RPS", completo: true });
    }
  }
  const vueltaDe = (fecha: string | null) => fecha
    ? cambiosVuelta.findLast((cambio) => cambio.fecha <= fecha)?.numero ?? 1
    : actual.numero;

  for (const of of hechos.ofs.length ? hechos.ofs : [{ of: "", creada: null }]) {
    const fecha = of.creada ?? hechos.fechaPedido;
    if (fecha || of.of) poner("Creado", {
      fecha, vuelta: vueltaDe(fecha), referencia: of.of, completo: !!fecha,
      texto: of.creada ? "Creada" : fecha ? "Fecha del pedido en RPS" : "Sin fecha de creación",
    });
  }
  let fabricadasConFecha = 0;
  for (const of of hechos.fabricacion) {
    const incoherente = anteriorAOf(of.fin, of.of);
    const fecha = incoherente ? null : of.fin;
    const vuelta = vueltaDe(of.fin);
    if (fecha) fabricadasConFecha++;
    poner("Fabricado", {
      fecha, vuelta, referencia: of.of, texto: of.fin || of.cerrada ? "Finalizada" : "Pendiente",
      completo: !!fecha,
      aviso: incoherente || of.incoherente ? "Fecha incoherente en RPS"
        : fecha ? avisosDeFecha(fecha, vuelta) : of.cerrada ? "cerrada sin fecha" : "sin fecha de cierre en RPS",
    });
  }
  const estadoFabricacion = fabricadasConFecha < hechos.fabricacion.length
    ? `${fabricadasConFecha} de ${hechos.fabricacion.length} con fecha` : undefined;

  let totalPrimera: string | null = null;
  let estadoEntrega: string | undefined;
  const entrega = hechos.entrega;
  if (entrega?.lineas.length) {
    const porId = new Map(entrega.lineas.map((l) => [l.id, l]));
    const conAlbaran = new Set(entrega.albaranes.flatMap((a) => a.lineas.map((l) => l.id)));
    const cantidades = new Map<string, number>();
    const cantidadesPorVuelta = new Map<number, Map<string, number>>();
    const completadas = new Set<number>();
    for (const a of [...entrega.albaranes].sort((a, b) => (a.fecha ?? "").localeCompare(b.fecha ?? ""))) {
      const vuelta = vueltaDe(a.fecha);
      const rectificadas = new Set(vueltas[vuelta - 1].comienzo?.tareas.map((t) => ofDe(t.ofId)));
      const remitidas = cantidadesPorVuelta.get(vuelta) ?? new Map(cantidades);
      if (!cantidadesPorVuelta.has(vuelta)) {
        for (const l of entrega.lineas) if (l.of && rectificadas.has(l.of)) remitidas.delete(l.id);
        cantidadesPorVuelta.set(vuelta, remitidas);
      }
      const incoherentes = new Set<string>();
      const referencias = new Set<string>();
      let coherente = false;
      for (const l of a.lineas) {
        const linea = porId.get(l.id);
        if (!linea) continue;
        if (anteriorAOf(a.fecha, linea.of)) {
          incoherentes.add(linea.of ?? l.id);
          continue;
        }
        coherente = true;
        if (linea.of) referencias.add(linea.of);
        if (a.fecha) {
          cantidades.set(l.id, (cantidades.get(l.id) ?? 0) + l.cantidad);
          remitidas.set(l.id, (remitidas.get(l.id) ?? 0) + l.cantidad);
        }
      }
      const exigidas = entrega.lineas.filter((l) => {
        const creada = l.of ? creadaPorOf.get(l.of) : null;
        const siguienteRecuperacion = vueltas[vuelta]?.comienzo?.fecha;
        return !creada || !siguienteRecuperacion || creada < siguienteRecuperacion;
      });
      const total = a.fecha !== null && exigidas.length > 0
        && exigidas.every((l) => (remitidas.get(l.id) ?? 0) + 1e-8 >= l.cantidad);
      const completaAqui = coherente && total && !completadas.has(vuelta) && (vuelta === 1 || rectificadas.size > 0);
      if (completaAqui) completadas.add(vuelta);
      if (completaAqui && vuelta === 1) totalPrimera ??= a.fecha;
      poner("Entregado", {
        fecha: coherente ? a.fecha : null, vuelta, referencia: a.codigo,
        texto: completaAqui ? "Entrega total" : "Albarán parcial",
        completo: completaAqui, hueco: !completaAqui,
        aviso: [
          referencias.size && `OF ${[...referencias].join(", ")}`,
          incoherentes.size && `Fecha incoherente en RPS (${[...incoherentes].join(", ")})`,
          !a.fecha && "sin fecha de albarán",
          coherente && avisosDeFecha(a.fecha, vuelta),
        ].filter(Boolean).join(" · ") || undefined,
      });
    }
    const sinAlbaran = entrega.lineas.filter((l) => !l.pendiente && !conAlbaran.has(l.id));
    for (const l of sinAlbaran) poner("Entregado", {
      fecha: null, vuelta: actual.numero, referencia: l.of ?? "", texto: "Línea cerrada", aviso: "sin albarán",
    });
    const pendientes = entrega.lineas.filter((l) => l.pendiente);
    estadoEntrega = pendientes.length ? conAlbaran.size ? "Entrega parcial" : "Pendiente de entrega"
      : sinAlbaran.length ? "Cerrado sin albarán" : completadas.size ? "Entrega total" : "Sin fecha de entrega total";
    if (pendientes.length) poner("Entregado", {
      fecha: null, vuelta: actual.numero, referencia: "",
      texto: `${pendientes.length} ${pendientes.length === 1 ? "línea pendiente" : "líneas pendientes"}`,
    });
  }

  const avisosConOF = new Set(hechos.instalacion.flatMap(({ of, aviso }) => of && aviso?.codigo ? [aviso.codigo] : []));
  const paresRegistrados = new Set<string>();
  const lineasInstalacion = hechos.instalacion.filter(({ of, aviso }) => {
    if (!aviso?.codigo) return true;
    // Los accesorios comparten el aviso de la OF y no son otra instalación.
    if (!of && avisosConOF.has(aviso.codigo)) return false;
    const par = JSON.stringify([aviso.codigo, of]);
    if (paresRegistrados.has(par)) return false;
    paresRegistrados.add(par);
    return true;
  });
  const avisosInstalacion = lineasInstalacion.map(({ of, linea, aviso }) => ({
    of, linea, estado: estadoInstalacion(aviso ? [aviso] : []),
  }));
  const instalaciones = avisosInstalacion.map(({ of, linea, estado }) => ({
    of: of ?? linea,
    instalacion: anteriorAOf(estado.instalado, of)
      ? { ...estado, instalado: null, estado: "Fecha incoherente en RPS", tono: "error" as const }
      : estado,
  }));
  const resumenInst = resumenInstalacion(instalaciones);
  const instalada = instalaciones.every((i) => i.instalacion.estado === ESTADO_INSTALADO);
  for (const { of, estado } of avisosInstalacion) {
    const fecha = estado.instalado;
    const vuelta = vueltaDe(fecha);
    const incoherente = anteriorAOf(fecha, of);
    poner("Instalado", {
      fecha: incoherente ? null : fecha, vuelta,
      referencia: [of, estado.aviso?.codigo].filter(Boolean).join(" · "),
      texto: estado.estado, completo: instalada && !!fecha && !incoherente,
      aviso: incoherente ? "Fecha incoherente en RPS" : estado.estado === ESTADO_INSTALADO && !fecha
        ? "cerrada sin fecha" : avisosDeFecha(fecha, vuelta),
    });
  }

  const abierta = actual !== ultimaPasada || (entrega?.lineas.some((l) => l.pendiente) ?? false) || !instalada;
  const referenciasVuelta = vueltas.slice(1).map((v) => ({
    numero: v.numero, fecha: v.comienzo!.fecha, texto: textoRecuperacion(v.comienzo!),
    cancelacion: v.cancelacion ? `Devuelto al Historial ${diaRecorrido(v.cancelacion.fecha)}${por(v.cancelacion)}` : undefined,
  }));
  const actividad = [...new Set([
    ...[...registros.values()].flatMap((rr) => rr.flatMap((r) => r.fecha ? [r.fecha] : [])),
    ...referenciasVuelta.flatMap((v) => [v.fecha, vueltas[v.numero - 1].cancelacion?.fecha ?? v.fecha]),
    // Un tramo puede durar más días que el de su línea.
    ...[...rangosPlanteo.values()].flatMap((r) => r.partes.flatMap((p) => [p.desde, p.hasta])),
  ])].sort();
  const escala = [...actividad, ...(metaFecha ? [metaFecha] : []), ...(abierta ? [hoy] : [])].sort();
  const inicio = escala[0] ?? hoy;
  const fin = escala.at(-1) ?? inicio;
  const duracion = dias(inicio, fin);
  const pos = (fecha: string) => duracion ? dias(inicio, fecha) / duracion * 100 : 50;
  const tono = (fase: Fase, vuelta: number, fecha: string): Tono => {
    if (vuelta > 1) return "recuperada";
    if (fase === "Creado") return "neutro";
    return metaFecha && fecha > metaFecha ? "tarde" : "normal";
  };
  const filas: FilaRecorrido[] = [];
  const intervalosConTramo: { desde: string; hasta: string }[] = [];
  for (const [fase, rr] of registros) {
    if (!rr.length) continue;
    const porDia = new Map<string, RegistroRecorrido[]>();
    const tramos: FilaRecorrido["tramos"] = [];
    const grupos: FilaRecorrido["grupos"] = [];
    for (const v of vueltas) {
      // Planteado va OF a OF y en orden de tramos: no se reordena por fecha.
      const grupo = rr.filter((r) => r.vuelta === v.numero);
      if (fase !== "Planteado") grupo.sort((a, b) => (a.fecha ?? "9999").localeCompare(b.fecha ?? "9999"));
      if (!grupo.length) continue;
      const fechas = grupo.flatMap((r) => r.fecha ? [r.fecha] : []).sort();
      const rango = fase === "Planteado" ? rangosPlanteo.get(v.numero) : undefined;
      const desde = rango?.desde ?? fechas[0];
      const hasta = rango?.hasta ?? fechas.at(-1);
      const ref = referenciasVuelta[v.numero - 2];
      const periodo = desde && hasta
        ? ` · ${diaRecorrido(desde)}${desde === hasta ? "" : ` → ${diaRecorrido(hasta)} (${dias(desde, hasta)} d)`}`
        : "";
      const plazo = hasta && metaFecha && v.numero === 1 && fase !== "Creado"
        ? hasta > metaFecha ? ` · +${dias(metaFecha, hasta)} d sobre la meta` : " · en meta" : "";
      const cuentas = rango ? [
        rango.planteos > 1 && `${rango.planteos} planteos`,
        rango.devoluciones && `${rango.devoluciones} ${rango.devoluciones === 1 ? "devolución" : "devoluciones"}`,
      ].filter(Boolean).join(" · ") : "";
      grupos.push({
        numero: v.numero, subtitulo: `${v.numero}.ª vuelta${periodo}${plazo}${cuentas ? ` · ${cuentas}` : ""}`,
        separador: ref?.texto, cancelacion: ref?.cancelacion, registros: grupo,
        ...(desde && hasta ? { desde, hasta, x0: pos(desde), x1: pos(hasta) } : {}),
        ...(rango && rango.planteos > 1 ? { extra: `${rango.planteos} planteos` } : {}),
      });
      if (desde && hasta && desde < hasta) {
        intervalosConTramo.push(...(rango?.partes ?? [{ desde, hasta }]));
        const parte = (a: string, b: string, color: Tono) =>
          tramos.push({ vuelta: v.numero, x: pos(a), ancho: pos(b) - pos(a), tono: color });
        if (rango) {
          // Cada etapa en sus días: un día suelto no tiene largo y sale como
          // una marca (ancho mínimo). Entre medias, el carril vacío.
          rango.partes.forEach((p, i) => {
            const previa = rango.partes[i - 1];
            if (previa && previa.hasta < p.desde) parte(previa.hasta, p.desde, "vacio");
            parte(p.desde, p.hasta, p.tono);
          });
        } else if (v.numero === 1 && fase !== "Creado" && metaFecha && desde <= metaFecha && metaFecha < hasta) {
          if (desde < metaFecha) parte(desde, metaFecha, tono(fase, v.numero, desde));
          parte(metaFecha, hasta, "tarde");
        } else parte(desde, hasta, tono(fase, v.numero, hasta));
      }
      for (const r of grupo) {
        if (!r.fecha) continue;
        const lista = porDia.get(r.fecha) ?? [];
        lista.push(r);
        porDia.set(r.fecha, lista);
      }
    }
    const puntos = [...porDia].sort(([a], [b]) => a.localeCompare(b)).map(([fecha, registros]): PuntoRecorrido => {
      const vuelta = registros.at(-1)!.vuelta;
      const mismaVuelta = rr.filter((r) => r.fecha && r.vuelta === vuelta);
      const incompleta = fase === "Fabricado" && estadoFabricacion !== undefined;
      const grande = !incompleta && registros.some((r) => r.completo)
        && (fase === "Entregado" || fase === "Pasado" || mismaVuelta.every((r) => r.fecha! <= fecha));
      const color = tono(fase, vuelta, fecha);
      return {
        fecha, x: pos(fecha), registros, grande,
        tono: color !== "recuperada" && registros.some((r) => r.devuelta) ? "devuelta" : color,
        hueco: color === "recuperada" || registros.every((r) => r.hueco),
      };
    });
    const refs = new Set(rr.map((r) => r.referencia).filter(Boolean));
    const unidad = fase === "Entregado" ? "albarán" : "OF";
    const cuenta = fase === "Entregado" ? entrega?.albaranes.length ?? 0
      : fase === "Pasado" || fase === "Instalado" ? 0 : refs.size;
    const primero = grupos.flatMap((g) => g.desde ? [g.desde] : []).sort()[0];
    const ultimo = grupos.flatMap((g) => g.hasta ? [g.hasta] : []).sort().at(-1);
    filas.push({
      fase, titulo: `${fase}${cuenta ? ` (${cuenta} ${cuenta > 1 && unidad === "albarán" ? "albaranes" : unidad})` : ""}`,
      resumen: [primero && ultimo ? [diaRecorrido(primero), ...(ultimo !== primero ? [diaRecorrido(ultimo)] : [])].join("–") : "",
        grupos.length > 1 ? `${grupos.length} vueltas` : ""].filter(Boolean).join(" · "),
      estado: fase === "Fabricado" ? estadoFabricacion
        : fase === "Instalado" ? resumenInst?.corto : fase === "Entregado" ? estadoEntrega : undefined,
      grupos, tramos, puntos,
    });
  }

  let hueco: { desde: number; hasta: number; dias: number } | null = null;
  const limitesHueco = abierta && actividad.length && hoy > actividad.at(-1)! ? [...actividad, hoy] : actividad;
  for (let i = 1; i < limitesHueco.length; i++) {
    const desde = limitesHueco[i - 1];
    const hasta = limitesHueco[i];
    const largo = dias(desde, hasta);
    // Dos días seguidos no dejan ninguno en medio.
    if (largo <= 1 || largo <= duracion * 0.45 || largo <= (hueco?.dias ?? 0)) continue;
    if (intervalosConTramo.some((tramo) => tramo.desde < hasta && tramo.hasta > desde)) continue;
    hueco = { desde: pos(desde), hasta: pos(hasta), dias: largo };
  }
  const meses = new Intl.DateTimeFormat("es-ES", { month: "short", timeZone: "UTC" });
  const cruzaAnio = inicio.slice(0, 4) !== fin.slice(0, 4);
  // Hasta una semana, una marca por día: con 4 marcas para 5 días el redondeo
  // saltaba fechas sueltas (11, 13, 14, 16) y el eje parecía torcido.
  const nMarcas = duracion <= 7 ? duracion + 1 : duracion <= 45 ? 6 : 7;
  const marcas = Array.from({ length: nMarcas }, (_, i) => {
    const fecha = fechaDeDia(numeroDia(inicio) + (duracion ? Math.round(i * duracion / (nMarcas - 1)) : 0));
    const etiqueta = duracion > 45
      ? `${Number(fecha.slice(8))} ${meses.format(new Date(fecha)).replace(".", "")}`
      : diaRecorrido(fecha);
    return { fecha, x: pos(fecha), etiqueta: cruzaAnio ? `${etiqueta} ${fecha.slice(0, 4)}` : etiqueta };
  });
  const diferencia = totalPrimera && metaFecha ? dias(metaFecha, totalPrimera) : null;
  const veredicto = diferencia === null ? null : diferencia > 0
    ? { tarde: true, texto: `${diferencia} d tarde (meta ${diaRecorrido(metaFecha!)})` }
    : { tarde: false, texto: diferencia ? `En plazo · ${-diferencia} d antes` : "En plazo · día de la meta" };
  return {
    filas, marcas: escala.length ? marcas : [], hueco, veredicto,
    meta: metaFecha ? {
      x: pos(metaFecha), texto: `Meta ${hechos.comprometida ? "comprometida" : "solicitada"} ${diaRecorrido(metaFecha)}`,
      tarde: filas.some((f) => f.fase !== "Creado" && f.puntos.some((p) => p.tono === "tarde")),
    } : null,
    hoy: abierta ? pos(hoy) : null,
    recuperaciones: referenciasVuelta.map((r) => ({ ...r, x: pos(r.fecha) })),
  };
}
