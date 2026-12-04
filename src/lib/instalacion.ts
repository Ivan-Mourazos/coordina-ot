// ─── ¿Está instalado? (Belén, 04/12/2026) ────────────────────────────────────
// Client-safe. Ni la OF ni el albarán dicen si un trabajo se instaló: de 2.271
// tareas «INSTALACION» solo 115 están cerradas, y el albarán dice que salió,
// no que esté montado. Lo dice el aviso de tipo PM («PUESTA EN MARCHA») que
// reciben los instaladores: lo cierran en FINALIZADA (P9) con su fecha al
// volver, y si no se pudo, queda en «Trabajo no hecho», «Avisa cliente»…
// El aviso cuelga del pedido o, si se creó antes, de su oportunidad (como las
// fotos de la instalación): contando las dos, el 98 % de los pedidos con
// entrega INSTALAR del último año tienen el suyo (medido el 04/12/2026). La
// fecha de cierre coincide con la de la orden de trabajo en el 98 % de ellos.

/** Formas de entrega de la línea que llevan instalación en casa del cliente:
 *  INSTALAR (las dos que hay en RPS) e «INSTALACIÓN SIN COMPRA NI
 *  FABRICACIÓN PREVIA». Instalar en nave va por su lista («nave»). */
export const FORMAS_INSTALAR = ["001-02", "744e13d3-aa60-41e1-8018-2f98e24b9112", "001-06"] as const;

/** Estados del aviso PM en RPS (MANMaintenanceWarningStatus). */
const FINALIZADA = "P9";
const CREADO = "P0";
const DESCARTAR = "7";

export interface AvisoInstalacion {
  /** El código del aviso (MaintenanceWarningCode), el que buscan en RPS. */
  codigo: string;
  /** CodMaintenanceWarningStatus tal cual: P9, P0, 55, 10… */
  codEstado: string;
  /** La descripción del estado en RPS («TRABAJO NO HECHO. PEDIDO.»). */
  descripcion: string | null;
  /** yyyy-mm-dd */
  creado: string | null;
  /** yyyy-mm-dd: el día en que se cerró (el de la instalación, si FINALIZADA). */
  cerrado: string | null;
}

export type TonoInstalacion = "ok" | "aviso" | "error" | "neutro";

export interface EstadoInstalacion {
  /** Lo que se lee: «Instalado», «Por instalar», «Sin aviso»… o el estado
   *  de RPS («Trabajo no hecho. pedido»). */
  estado: string;
  /** El mismo, corto, para el recuadro de la cabecera («No hecho»). */
  corto: string;
  tono: TonoInstalacion;
  /** Día de la instalación (solo si «Instalado»). */
  instalado: string | null;
  /** El aviso que decide el estado; null si no hay. */
  aviso: AvisoInstalacion | null;
  /** Avisos PM del pedido, contando los descartados. */
  avisos: number;
}

export const ESTADO_INSTALADO = "Instalado";
export const ESTADO_POR_INSTALAR = "Por instalar";
export const ESTADO_SIN_AVISO = "Sin aviso";
export const ESTADO_DESCARTADO = "Descartado";

/** «NO FUE POR CAUSA TGM» → «No fue por causa TGM». */
function enFraseRps(s: string): string {
  const t = s.trim().replace(/\.+$/, "").toLocaleLowerCase("es");
  return (t.charAt(0).toLocaleUpperCase("es") + t.slice(1)).replace(/\btgm\b/g, "TGM");
}

/** Los que se quedaron a medias o no se hicieron, en corto (el 04/12/2026
 *  eran estos; uno nuevo sale con el texto de RPS). */
const CORTO: Record<string, string> = {
  "55": "No hecho",
  "10": "Avisa cliente",
  "3": "No fue por nosotros",
  "4": "No fue por el cliente",
  "1": "A medias",
  "2": "Sin éxito",
};

/** El texto de un aviso: los dos que más salen, con nombre propio; el resto
 *  (los que se quedaron a medias o no se hicieron), con el de RPS. */
export function textoEstadoAviso(a: AvisoInstalacion): { estado: string; corto: string; tono: TonoInstalacion } {
  const cod = a.codEstado.trim().toUpperCase();
  if (cod === FINALIZADA) return { estado: ESTADO_INSTALADO, corto: ESTADO_INSTALADO, tono: "ok" };
  if (cod === CREADO) return { estado: ESTADO_POR_INSTALAR, corto: ESTADO_POR_INSTALAR, tono: "aviso" };
  if (cod === DESCARTAR) return { estado: ESTADO_DESCARTADO, corto: ESTADO_DESCARTADO, tono: "neutro" };
  const estado = a.descripcion?.trim() ? enFraseRps(a.descripcion) : `Estado ${cod}`;
  return { estado, corto: CORTO[cod] ?? estado, tono: "error" };
}

const cerrada = (a: AvisoInstalacion) => a.codEstado.trim().toUpperCase() === FINALIZADA;
const descartada = (a: AvisoInstalacion) => a.codEstado.trim().toUpperCase() === DESCARTAR;
/** El más nuevo primero; el mismo día, el de código mayor (son correlativos). */
const masReciente = (x: AvisoInstalacion, y: AvisoInstalacion) =>
  String(y.creado ?? "").localeCompare(String(x.creado ?? "")) || y.codigo.localeCompare(x.codigo);

/** El estado de la instalación de un pedido con sus avisos PM. Un pedido
 *  puede tener varios (134 de ~2.800, medido el 04/12/2026): manda el ÚLTIMO
 *  que se creó. El aviso que se queda en «Trabajo no hecho» no se cierra
 *  cuando se vuelve con otro: de «no hecho → finalizada» hay 7, y mandando el
 *  abierto saldrían sin instalar. Los descartados, solo si no hay otro. Sin
 *  avisos, «Sin aviso». */
export function estadoInstalacion(avisos: readonly AvisoInstalacion[]): EstadoInstalacion {
  const validos = avisos.filter((a) => !descartada(a)).sort(masReciente);
  const aviso = validos[0] ?? [...avisos].sort(masReciente)[0] ?? null;
  if (!aviso) return { estado: ESTADO_SIN_AVISO, corto: ESTADO_SIN_AVISO, tono: "aviso", instalado: null, aviso: null, avisos: 0 };
  const { estado, corto, tono } = textoEstadoAviso(aviso);
  return { estado, corto, tono, instalado: cerrada(aviso) ? aviso.cerrado : null, aviso, avisos: avisos.length };
}
