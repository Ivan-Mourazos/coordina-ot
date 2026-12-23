import type { EstadoOF, OF, Prioridad, Rol } from "./types";

// ─── Prioridad del trabajo ───────────────────────────────────────────────────
// Escala real de OT: 1 = poca, 2 = normal, 3 = prioritario. Si es 3, la fecha de
// planificación se respeta al 100%. Colores: prioritario rojo, normal ámbar, poca
// gris. Se ordena de más prioritario (3) a menos (1) → usar `rank` descendente.
export interface PrioridadMeta {
  label: string;
  color: string; // sólido para el badge (Pxx)
  /** Letra sobre `color`. El ámbar de "Normal" es claro: en blanco se leía a
   *  2,5:1, así que lleva tinta oscura y conserva su color, que es lo que se
   *  reconoce. Los otros dos pasan de 4,5:1 en blanco. */
  tinta: string;
  rank: number; // 3 prioritario = más alto; para ordenar desc
}

export const PRIORIDAD: Record<Prioridad, PrioridadMeta> = {
  3: { label: "Prioritario", color: "#d23b3b", tinta: "#ffffff", rank: 3 },
  2: { label: "Normal", color: "#d39a1c", tinta: "#2b1d04", rank: 2 },
  1: { label: "Poca", color: "#6b7280", tinta: "#ffffff", rank: 1 },
};

/** El color del borde izquierdo de una fila según su prioridad (Iván,
 *  11/11/2026: «en las filas de los paneles no sale y debería. Algo sin ser
 *  cargante»). Urgente, lleno: tiene que verse sin leer. Normal, que es casi
 *  todo, apagado para no llenar el panel de ámbar; poca, casi nada. El rojo es
 *  el mismo que ya llevaban las urgentes.
 *  Desde el 10/12/2026, normal y poca van SIN raya (Iván, como ya en
 *  Pendientes): la normal es casi todo, y una raya dorada en casi todas las
 *  filas no decía nada. Así la urgente (y la parada, en ámbar, en PedidoLinea)
 *  salta a la vista. */
export function bordePrioridad(prioridad: Prioridad): string {
  if (prioridad === 3) return "var(--color-red-600)";
  return "transparent";
}

// Clases Tailwind literales (deben aparecer como texto para que se compilen).
export interface EstadoMeta {
  label: string;
  short: string;
  dot: string; // color sólido (badges, puntos)
  /** Color SOLO del borde izquierdo de la tarjeta. Antes teñía el marco
   *  entero y una columna de tarjetas devueltas era un muro de rojo. */
  borderIzq: string;
  chip: string; // fondo+texto para badge
  /** Solo el color del texto, sin fondo — mismo patrón que `RolMeta.texto`,
   *  para sitios donde el estado se dice como palabra suelta y una pastilla
   *  de más competiría con el resto de la fila. Antes de este campo, cada
   *  vista que necesitaba el cian de "aprobada" se lo inventaba por su
   *  cuenta: la Lista usaba `text-cyan-700 dark:text-cyan-300` y Revisiones
   *  `text-cyan-600 dark:text-cyan-400`, el mismo concepto en dos tonos. */
  texto: string;
  rank: number; // prioridad para elegir estado representativo de un grupo
}

export const ESTADO: Record<EstadoOF, EstadoMeta> = {
  pendiente: {
    label: "Pendiente",
    short: "Pend.",
    dot: "bg-progress-pending",
    borderIzq: "border-l-border",
    chip: "bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200",
    texto: "text-gray-600 dark:text-gray-300",
    rank: 1,
  },
  en_curso: {
    label: "En curso",
    short: "Curso",
    dot: "bg-emerald-600",
    borderIzq: "border-l-emerald-400",
    chip: "bg-emerald-700 text-white",
    texto: "text-emerald-700 dark:text-emerald-300",
    rank: 2,
  },
  aprobada: {
    label: "Aprobada",
    short: "OK",
    // Cian frío, no teal: en tema oscuro el teal se confundía con el
    // esmeralda de "en curso" (cuatro verdes compitiendo en pantalla).
    dot: "bg-cyan-600",
    borderIzq: "border-l-cyan-400",
    chip: "bg-cyan-700 text-white",
    texto: "text-cyan-700 dark:text-cyan-300",
    rank: 3,
  },
  en_revision: {
    label: "En revisión",
    short: "Revis.",
    dot: "bg-violet-600",
    borderIzq: "border-l-violet-400",
    chip: "bg-violet-600 text-white",
    texto: "text-violet-700 dark:text-violet-300",
    rank: 5,
  },
  por_revisar: {
    label: "Por revisar",
    short: "Por rev.",
    dot: "bg-amber-500",
    borderIzq: "border-l-amber-400",
    chip: "bg-amber-700 text-white",
    texto: "text-amber-700 dark:text-amber-300",
    rank: 6,
  },
  devuelta: {
    label: "Devuelta",
    short: "Devuelta",
    dot: "bg-red-600",
    borderIzq: "border-l-red-500",
    chip: "bg-red-600 text-white",
    texto: "text-red-700 dark:text-red-300",
    rank: 7,
  },
  anulada: {
    label: "Anulada",
    short: "Anul.",
    dot: "bg-progress-pending",
    borderIzq: "border-l-slate-300",
    chip: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
    texto: "text-slate-600 dark:text-slate-300",
    rank: 0,
  },
};

// Código de color por ROL de fichaje, usado en toda la app: quien PLANTEA va
// en esmeralda (= "en curso"), quien REVISA va en violeta (= "en revisión").
// Mismo par de colores en tarjetas, chips, cabecera y drawer para que "quién
// está fichando y con qué rol" se lea igual en todas partes.
export interface RolMeta {
  label: string; // "Planteando" / "Revisando"
  color: string; // sólido para dots/anillos
  relleno: string; // barra opaca, adaptada al tema y a la pista de vidrio
  chip: string; // clases del badge (fondo tintado + texto)
  /** Solo el color del texto, sin fondo. Para sitios densos donde 40 badges
   *  seguidos son 40 pastillas compitiendo: el color dice de que rol se habla
   *  igual de bien sin caja alrededor. */
  texto: string;
  solido: string; // variante sólida para botones de acción del rol
}

export const ROL: Record<Rol, RolMeta> = {
  plantear: {
    label: "Planteando",
    color: "#059669",
    relleno: "var(--fase-planteando-relleno)",
    chip: "bg-emerald-600/12 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300",
    texto: "text-emerald-800 dark:text-emerald-300",
    solido: "bg-emerald-700 text-white hover:bg-emerald-800",
  },
  revisar: {
    label: "Revisando",
    color: "#7c3aed",
    relleno: "var(--fase-revision-relleno)",
    chip: "bg-violet-600/12 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300",
    texto: "text-violet-700 dark:text-violet-300",
    solido: "bg-violet-600 text-white hover:bg-violet-700",
  },
};

export const ESTADOS_ORDEN: EstadoOF[] = [
  "anulada",
  "pendiente",
  "en_curso",
  "por_revisar",
  "en_revision",
  "aprobada",
  "devuelta",
];

/** Estado "más relevante" de un conjunto de OFs (mayor rank manda). */
export function estadoRepresentativo(ofs: OF[]): EstadoOF {
  let best: EstadoOF = "pendiente";
  for (const of of ofs) {
    if (ESTADO[of.estado].rank > ESTADO[best].rank) best = of.estado;
  }
  return best;
}

/** Duración en horas, minutos y segundos, omitiendo lo que valga cero.
 *
 *  Los segundos solo aparecen si los hay, así que un tiempo estimado en
 *  minutos redondos («1h 55m») se lee limpio, y un fichaje recién empezado
 *  («45s») da señal de que está corriendo en vez de un «0h» desconcertante.
 *
 *  Se redondea a segundos PRIMERO: los minutos de un fichaje en curso se
 *  derivan de milisegundos y llegan fraccionarios; sin esto salía en pantalla
 *  «5166666666666m». */
export function fmtMin(min: number): string {
  const totalSeg = Math.round(min * 60);
  if (totalSeg <= 0) return "0m";
  const h = Math.floor(totalSeg / 3600);
  const m = Math.floor((totalSeg % 3600) / 60);
  const s = totalSeg % 60;
  const partes: string[] = [];
  if (h) partes.push(`${h}h`);
  if (m) partes.push(`${m}m`);
  if (s) partes.push(`${s}s`);
  return partes.join(" ");
}

/** `fmtMin` de minuto en minuto, sin segundos: "1h 59m", no "1h 59m 32s".
 *
 *  Para los tiempos que se ven CORRER (los adelanta lib/tiempo-vivo.ts): con
 *  segundos cambiaban cada pocos y, al lado del reloj de quien ficha, parecían
 *  otra cuenta distinta (Iván, 23/09 y 16/10/2026). Hacia abajo, para no decir
 *  un minuto que aún no se ha cumplido. El reloj al segundo es `RelojVivo`. */
export function fmtMinEnteros(min: number): string {
  return fmtMin(Math.floor(min + 1e-9));
}

/** Etiqueta de un botón que actúa sobre 1..n OF a la vez: singular a secas,
 *  plural con "las N" delante del resto. `resto` es lo que va DESPUÉS del
 *  número ("a revisión" en "Pasar las 3 a revisión"); sin él, el verbo solo
 *  ("Aprobar las 3" / "Aprobar").
 *
 *  Es el mismo ternario que se repetía suelto en Drawer y RevisionView —y
 *  exactamente el sitio donde ya se coló un "Aprobar las 1" (con una sola OF,
 *  el número no dice nada que el verbo no diga ya)—. Un solo sitio que lo
 *  calcula bien es un solo sitio que puede volver a estar mal. */
export function etiquetaCantidad(verbo: string, n: number, resto?: string): string {
  const cola = resto ? ` ${resto}` : "";
  return n > 1 ? `${verbo} las ${n}${cola}` : `${verbo}${cola}`;
}
