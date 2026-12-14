import type { SeccionId } from "./secciones";

// ─── Solicitudes de comerciales (vista TGM_WF_COORDINA de RPS) ───────────────
// Un comercial pide un boceto o una consulta y le llega a OT o a Diseño. Desde
// el 14/12/2026 la lista sale de la vista de David y no de los workflows (David:
// «a idea é usar métodos de ERP, non chamar a nada dos WF»): da igual que un
// workflow se quede abierto. Una solicitud es la ACTIVIDAD del comercial; el
// técnico la contesta creando la suya en RPS, como siempre.
//
// El estado sale de las actividades, sin calcular nada más (David, 14/12/2026):
//   - sin coger: el comercial tiene actividad y nadie ha creado la del técnico;
//   - cogida: la actividad del técnico existe, pero no está realizada;
//   - terminada: la del técnico tiene fecha de realización.
// «Cogida» sale poco y es normal: el técnico crea la suya y la cierra el mismo
// día (93 % en Diseño y 86 % en OT, medido el 14/12/2026).
//
// Solo desde 2025 (David, 14/12/2026): antes quedan cientos «sin coger» que se
// contestaron por otro lado.
//
// Solo lectura: coger y contestar se hace en RPS.

/** El rol de RPS al que llega cada sección. Compras usa la misma vista, pero no
 *  trabaja en Coordina. */
export const ROL_RPS: Partial<Record<SeccionId, string>> = { ot: "OT", diseno: "DISEÑO" };

/** Desde cuándo se enseñan (David, 14/12/2026). */
export const DESDE_SOLICITUDES = "2025-01-01";

export function seccionConSolicitudes(s: unknown): s is SeccionId {
  return typeof s === "string" && Object.hasOwn(ROL_RPS, s);
}

export type EstadoSolicitud = "sin_coger" | "cogida" | "terminada";

export const ESTADOS_SOLICITUD: Record<EstadoSolicitud, string> = {
  sin_coger: "Sin coger",
  cogida: "Cogidas",
  terminada: "Terminadas",
};

/** Una fila de la vista, con la oportunidad de la actividad del comercial. */
export interface FilaVista {
  rol: string;
  actividad: string;
  comercial: string | null;
  descripcionActividad: string | null;
  comentarioComercial: string | null;
  fechaCreacion: string;
  documento1: string | null;
  documento2: string | null;
  actividadTecnico: string | null;
  tecnico: string | null;
  comentarioTecnico: string | null;
  fechaRealizacion: string | null;
  documentoTecnico: string | null;
  /** La oportunidad de la actividad del comercial (su GUID): enlaza las seguidas. */
  idOportunidad: string | null;
  oportunidad: string | null;
  descripcionOportunidad: string | null;
  presupuesto: string | null;
}

export interface AdjuntoSolicitud {
  /** Número de adjunto: nunca la ruta, que no sale del servidor. */
  numero: 1 | 2;
  archivo: string;
}

export interface SolicitudRelacionada {
  id: string;
  tipo: string;
  fecha: string;
  estado: EstadoSolicitud;
  tecnico: string | null;
}

/** El documento que subió el técnico. Si su ruta no lleva extensión, `archivo`
 *  ya trae la que le corresponde por su contenido. */
export interface DocumentoTecnico {
  archivo: string;
}

export interface Solicitud {
  /** El código de la actividad del comercial. */
  id: string;
  rol: string;
  comercial: string;
  tipo: string;
  oportunidad: string | null;
  presupuesto: string | null;
  /** La descripción de la oportunidad: en RPS suele ser genérica. */
  descripcion: string;
  /** Qué pide, con las palabras del comercial. */
  comentario: string;
  /** La respuesta del técnico, si la hay. */
  respuesta: string | null;
  estado: EstadoSolicitud;
  tecnico: string | null;
  fecha: string;
  fechaRealizacion: string | null;
  /** La actividad del técnico, si la ha creado. */
  actividadTecnico: string | null;
  adjuntos: AdjuntoSolicitud[];
  documentoTecnico: DocumentoTecnico | null;
  /** Otras solicitudes de la misma oportunidad, de esta sección o de la otra. */
  relacionadas: SolicitudRelacionada[];
}

/** La extensión por los primeros bytes del fichero: algunos documentos del
 *  técnico se guardan sin ella, y sin extensión el visor no sabe qué es. */
export function extensionPorContenido(inicio: Uint8Array): string | null {
  const es = (...b: number[]) => b.every((x, i) => inicio[i] === x);
  if (es(0x25, 0x50, 0x44, 0x46)) return "pdf";
  if (es(0x89, 0x50, 0x4e, 0x47)) return "png";
  if (es(0xff, 0xd8, 0xff)) return "jpg";
  return null;
}

/** Los códigos de usuario de RPS, para leer: `IVAN.SANCHEZ` → «Ivan Sanchez». */
export function nombreUsuario(codigo: string | null): string | null {
  if (!codigo?.trim()) return null;
  return codigo
    .trim()
    .split(/[.\s_]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toLocaleUpperCase("es-ES") + p.slice(1).toLocaleLowerCase("es-ES"))
    .join(" ");
}

/** «Solicitud BOCETO GRÁFICO» → «BOCETO GRÁFICO»; «Revision solicitud …» →
 *  «REVISIÓN DE …». La vista pone la descripción de la actividad tal cual. */
export function tipoDe(descripcion: string | null): string {
  const d = (descripcion ?? "").trim();
  const revision = /^revisi[oó]n\s+solicitud\s+(.+)$/i.exec(d);
  if (revision) return `REVISIÓN DE ${revision[1]}`;
  return d.replace(/^solicitud\s+/i, "") || "Solicitud";
}

/** Las rutas guardan la ruta de red tal cual, y `segmentosEnShare` espera la
 *  forma de los documentos de RPS, con `file://` delante. */
export function comoDocumentoRps(ruta: string): string {
  const limpia = ruta.trim();
  return limpia.startsWith("\\\\") ? `file://${limpia}` : limpia;
}

/** El nombre del fichero de una ruta de red. */
export const nombreDeRuta = (ruta: string): string => ruta.trim().split(/[\\/]/).pop() || ruta.trim();

export function estadoDe(f: Pick<FilaVista, "actividadTecnico" | "fechaRealizacion">): EstadoSolicitud {
  if (f.fechaRealizacion) return "terminada";
  if (f.actividadTecnico?.trim()) return "cogida";
  return "sin_coger";
}

const limpio = (t: string | null) => t?.trim() || null;

/** El presupuesto: el de la oportunidad, y si no lo tiene —casi nunca, medido
 *  el 14/12/2026—, el primer «PT» que escriban el comercial o el técnico
 *  («PT26004150-3 MONSTERS HOUSE»). Antes lo traía la etiqueta del workflow. */
export function presupuestoDe(f: Pick<FilaVista, "presupuesto" | "comentarioComercial" | "comentarioTecnico">): string | null {
  const propio = limpio(f.presupuesto);
  if (propio) return propio;
  for (const texto of [f.comentarioComercial, f.comentarioTecnico]) {
    const m = /\bPT\d{8}\b/i.exec(texto ?? "");
    if (m) return m[0].toUpperCase();
  }
  return null;
}

/** De filas de la vista a solicitudes del rol, lo más nuevo arriba. Las de la
 *  otra sección se usan solo para enlazar las de la misma oportunidad.
 *  `archivoDe` da el nombre con extensión del documento del técnico de una
 *  actividad, o null si no se pudo saber. */
export function componerSolicitudes(
  filas: readonly FilaVista[],
  rol: string,
  archivoDe: (actividad: string) => string | null = (a) => {
    const ruta = filas.find((x) => x.actividad.trim() === a)?.documentoTecnico;
    return ruta?.trim() ? nombreDeRuta(ruta) : null;
  },
): Solicitud[] {
  // La oportunidad de cada una, por su GUID: enlaza las seguidas y no sale a la pantalla.
  const oportunidadDe = new Map<Solicitud, string>();
  const porOportunidad = new Map<string, Solicitud[]>();
  const todas = filas.map((f) => {
    const s: Solicitud = {
      id: f.actividad.trim(),
      rol: f.rol,
      comercial: nombreUsuario(f.comercial) ?? "Sin comercial",
      tipo: tipoDe(f.descripcionActividad),
      oportunidad: limpio(f.oportunidad),
      presupuesto: presupuestoDe(f),
      descripcion: limpio(f.descripcionOportunidad) ?? "",
      comentario: limpio(f.comentarioComercial) ?? "",
      respuesta: limpio(f.comentarioTecnico),
      estado: estadoDe(f),
      tecnico: nombreUsuario(f.tecnico),
      fecha: f.fechaCreacion,
      fechaRealizacion: f.fechaRealizacion,
      actividadTecnico: limpio(f.actividadTecnico),
      adjuntos: ([[f.documento1, 1], [f.documento2, 2]] as const).flatMap(([ruta, numero]) =>
        limpio(ruta) ? [{ numero, archivo: nombreDeRuta(ruta!) }] : [],
      ),
      documentoTecnico: null,
      relacionadas: [],
    };
    if (limpio(f.documentoTecnico)) {
      const archivo = archivoDe(s.id);
      s.documentoTecnico = archivo ? { archivo } : null;
    }
    const opo = limpio(f.idOportunidad)?.toLowerCase();
    if (opo) {
      oportunidadDe.set(s, opo);
      const lista = porOportunidad.get(opo);
      if (lista) lista.push(s);
      else porOportunidad.set(opo, [s]);
    }
    return s;
  });

  const masNuevaPrimero = (a: Solicitud, b: Solicitud) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id);
  const delRol = todas.filter((s) => s.rol === rol).sort(masNuevaPrimero);
  for (const s of delRol) {
    const opo = oportunidadDe.get(s);
    if (!opo) continue;
    s.relacionadas = (porOportunidad.get(opo) ?? [])
      .filter((o) => o.id !== s.id)
      .sort(masNuevaPrimero)
      .map((o) => ({ id: o.id, tipo: o.tipo, fecha: o.fecha, estado: o.estado, tecnico: o.tecnico }));
  }
  return delRol;
}

/** Sin tildes ni mayúsculas, para buscar como se escribe. */
const llano = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** ¿Encaja con lo buscado? Todas las palabras tienen que estar, en cualquier
 *  campo: cliente y obra vienen en el texto del comercial, el presupuesto (PT…)
 *  en la oportunidad y en la respuesta del técnico. */
export function encaja(s: Solicitud, busqueda: string): boolean {
  const palabras = llano(busqueda).split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return true;
  const texto = llano(
    [s.descripcion, s.comentario, s.respuesta, s.comercial, s.tecnico, s.tipo, s.oportunidad, s.presupuesto, s.id, s.actividadTecnico, s.documentoTecnico?.archivo, ...s.adjuntos.map((a) => a.archivo)]
      .filter(Boolean)
      .join(" "),
  );
  return palabras.every((p) => texto.includes(p));
}

export const sinCoger = (solicitudes: readonly Solicitud[]): number =>
  solicitudes.filter((s) => s.estado === "sin_coger").length;
