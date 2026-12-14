import { leerDevolucion } from "./devolucion";
import { ESTADO_INSTALADO, estadoInstalacion, resumenInstalacion, type AvisoInstalacion } from "./instalacion";

export interface AccionRecorrido {
  fecha: string;
  motivo: "terminar_planteo" | "aprobar" | "aprobar_sin_revision" | "aprobar_corregida" | "devolver" |
    "completar" | "recuperar_pedido" | "devolver_al_historial";
  por: string | null;
  tareas: { ofId: string; observacion: string | null }[];
}

export interface HechosRecorrido {
  pedido: string;
  fechaPedido: string | null;
  ofs: { of: string; creada: string | null }[];
  fabricacion: { of: string; fin: string | null; cerrada: boolean; incoherente?: boolean }[];
  cierreOT: string | null;
  acciones: AccionRecorrido[];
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
type Tono = "neutro" | "normal" | "tarde" | "devuelta" | "recuperada";

export interface RegistroRecorrido {
  fecha: string | null;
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
  grupos: { numero: number; subtitulo: string; separador?: string; cancelacion?: string; registros: RegistroRecorrido[] }[];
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

const TEXTOS_PLANTEO = {
  terminar_planteo: "Planteada",
  aprobar: "Revisada y aprobada",
  aprobar_sin_revision: "Aprobada sin revisión",
  aprobar_corregida: "Corregida y aprobada",
  devolver: "Devuelta",
} as const;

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
  for (const a of hechos.acciones) {
    switch (a.motivo) {
      case "recuperar_pedido":
        actual = { numero: vueltas.length + 1, comienzo: a };
        vueltas.push(actual);
        cambiosVuelta.push({ fecha: a.fecha, numero: actual.numero });
        break;
      case "devolver_al_historial":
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
        poner("Pasado", {
          fecha: incoherente ? null : a.fecha, vuelta: actual.numero, referencia: listaOf(a),
          texto: "Pasado a Producción", por: a.por, completo: !incoherente,
          aviso: incoherente ? `Fecha incoherente en RPS (${diaRecorrido(a.fecha)})` : undefined,
        });
        break;
      }
      default:
        for (const tarea of a.tareas) {
          const referencia = ofDe(tarea.ofId);
          const incoherente = anteriorAOf(a.fecha, referencia);
          poner("Planteado", {
            fecha: incoherente ? null : a.fecha, vuelta: actual.numero, referencia,
            texto: TEXTOS_PLANTEO[a.motivo], por: a.por, devuelta: a.motivo === "devolver",
            completo: !incoherente && a.motivo !== "devolver",
            aviso: [incoherente && `Fecha incoherente en RPS (${diaRecorrido(a.fecha)})`,
              a.motivo === "devolver" && leerDevolucion(tarea.observacion).nota].filter(Boolean).join(" · ") || undefined,
          });
        }
    }
  }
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
      const grupo = rr.filter((r) => r.vuelta === v.numero).sort((a, b) => (a.fecha ?? "9999").localeCompare(b.fecha ?? "9999"));
      if (!grupo.length) continue;
      const fechas = grupo.flatMap((r) => r.fecha ? [r.fecha] : []);
      const desde = fechas[0];
      const hasta = fechas.at(-1);
      const ref = referenciasVuelta[v.numero - 2];
      const periodo = desde && hasta
        ? ` · ${diaRecorrido(desde)}${desde === hasta ? "" : ` → ${diaRecorrido(hasta)} (${dias(desde, hasta)} d)`}`
        : "";
      const plazo = hasta && metaFecha && v.numero === 1 && fase !== "Creado"
        ? hasta > metaFecha ? ` · +${dias(metaFecha, hasta)} d sobre la meta` : " · en meta" : "";
      grupos.push({
        numero: v.numero, subtitulo: `${v.numero}.ª vuelta${periodo}${plazo}`,
        separador: ref?.texto, cancelacion: ref?.cancelacion, registros: grupo,
      });
      if (desde && hasta && desde < hasta) {
        intervalosConTramo.push({ desde, hasta });
        const parte = (a: string, b: string, color: Tono) =>
          tramos.push({ vuelta: v.numero, x: pos(a), ancho: pos(b) - pos(a), tono: color });
        if (v.numero === 1 && fase !== "Creado" && metaFecha && desde <= metaFecha && metaFecha < hasta) {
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
    const primero = puntos[0]?.fecha;
    const ultimo = puntos.at(-1)?.fecha;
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
    if (largo <= duracion * 0.45 || largo <= (hueco?.dias ?? 0)) continue;
    if (intervalosConTramo.some((tramo) => tramo.desde < hasta && tramo.hasta > desde)) continue;
    hueco = { desde: pos(desde), hasta: pos(hasta), dias: largo };
  }
  const meses = new Intl.DateTimeFormat("es-ES", { month: "short", timeZone: "UTC" });
  const cruzaAnio = inicio.slice(0, 4) !== fin.slice(0, 4);
  const nMarcas = Math.min(duracion + 1, duracion <= 5 ? 4 : duracion <= 45 ? 6 : 7);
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
