import { SECCIONES_MENCIONABLES, claveDestino, type NotaPedido } from "./nota-pedido";
import { instanteAviso } from "./notas-vistas";

// ─── La campana de notas de Belén ────────────────────────────────────────────
// Un aviso por PEDIDO con cuántas notas nuevas trae, no uno por nota. Qué notas
// quedan por leer lo lleva notas-vistas.ts, igual que en el tablero; hasta el
// 27/12/2026 era una marca «desde» en este navegador.

export interface AvisoPedido {
  pedido: string;
  /** Las notas nuevas del pedido, la más reciente primero. */
  notas: NotaPedido[];
}

/** Las notas por leer, juntas por pedido; el pedido con la nota más reciente,
 *  arriba. */
export function avisosPorPedido(notas: readonly NotaPedido[]): AvisoPedido[] {
  const nuevas = [...notas].sort((a, b) => Date.parse(instanteAviso(b)) - Date.parse(instanteAviso(a)));
  const porPedido = new Map<string, NotaPedido[]>();
  for (const n of nuevas) porPedido.set(n.pedido, [...(porPedido.get(n.pedido) ?? []), n]);
  return [...porPedido].map(([pedido, delPedido]) => ({ pedido, notas: delPedido }));
}

/** El color del aviso, con el mismo orden que `motivoAviso`: te nombran o te
 *  responden a ti (ámbar, como la mención de una persona), nombran a una
 *  sección tuya (azul, como la mención de una sección) o la nota es solo para
 *  ti o los tuyos (verde azulado, como «Nota nueva» en la campana de OT). */
export type TonoAviso = "persona" | "seccion" | "para";

/** Qué hizo quien escribe, para leerlo como frase detrás de su nombre:
 *  «Ángel te menciona en AR.26.05720». Mismo orden que `motivoAviso`. */
export function resumenAviso(
  nota: Pick<NotaPedido, "menciones" | "respondeA">,
  misDestinos: readonly string[],
): { tono: TonoAviso; accion: string } {
  const mios = new Set(misDestinos);
  const nombradas = nota.menciones.filter((d) => mios.has(claveDestino(d)));
  if (nombradas.some((d) => d.tipo === "persona")) return { tono: "persona", accion: "te menciona" };
  if (nota.respondeA && mios.has(`persona:${nota.respondeA}`)) return { tono: "persona", accion: "te responde" };
  const seccion = nombradas.find((d) => d.tipo === "seccion");
  if (seccion) {
    const nombre = SECCIONES_MENCIONABLES.find((s) => s.id === seccion.id)?.nombre ?? seccion.id;
    return { tono: "seccion", accion: `menciona a ${nombre}` };
  }
  return { tono: "para", accion: "te deja una nota" };
}
