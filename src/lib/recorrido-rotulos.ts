import { diaRecorrido, type FilaRecorrido } from "./recorrido-historial";

/** Ancho aproximado de un rótulo de 10 px en tabulares. */
export const anchoTexto = (texto: string) => texto.length * 5.6;

/** Lo mínimo que ocupa una barra de n tramos: 6 px cada uno y 3 de hueco.
 *  Con pocos días la barra se estira más allá de su fecha final, y los
 *  rótulos tienen que empezar después de lo que se ve, no de la fecha. */
export const anchoMinimoBarra = (tramos: number) => Math.max(1, tramos) * 6 + Math.max(0, tramos - 1) * 3;

export type RotuloColocado = {
  clave: string;
  lado: "izq" | "der";
  /** Borde de la barra o punto, en % del carril. */
  x: number;
  /** px desde ese borde (incluye lo que se estira la barra por su ancho mínimo). */
  margen: number;
  fechas: string;
  extra?: string;
  /** Lo que ocupa en px dentro del carril. */
  desde: number;
  hasta: number;
};

/** Respiro fuera del carril: a la derecha, el pr-2 del Gantt; a la
 *  izquierda, el hueco con la columna de nombres. */
const RESPIRO_DER = 6;
const RESPIRO_IZQ = 4;

/** Las fechas al lado de cada barra (inicio a la izquierda, fin a la derecha)
 *  o del punto. Se prueban, por orden, las variantes que dicen más; sale la
 *  primera que cabe en el carril y no pisa la vuelta anterior. Primero cae
 *  el «2 planteos» (sigue en el panel), luego la fecha de inicio; si ni la de fin cabe, no sale
 *  nada: todo sigue en el panel. Nunca se sale del recuadro. */
export function colocarRotulos(fila: FilaRecorrido, ancho: number): RotuloColocado[] {
  let ocupado = -Infinity;
  return fila.grupos.flatMap((g) => {
    if (!g.desde || !g.hasta || g.x0 === undefined || g.x1 === undefined) return [];
    const barra = g.desde < g.hasta;
    const margen = barra ? 5 : 7;
    const ini = diaRecorrido(g.desde);
    const fin = diaRecorrido(g.hasta);
    const x0 = g.x0 / 100 * ancho;
    const tramos = fila.tramos.filter((t) => t.vuelta === g.numero).length;
    // Fin visible: la barra nunca mide menos que sus tramos mínimos.
    const estirado = barra && tramos ? Math.max(0, x0 + anchoMinimoBarra(tramos) - g.x1 / 100 * ancho) : 0;
    const x1 = g.x1 / 100 * ancho + estirado;
    const medida = (fechas: string, extra?: string) => anchoTexto(extra ? `${fechas} · ${extra}` : fechas);
    const der = (fechas: string, extra?: string): RotuloColocado => ({
      clave: `${g.numero}-der`, lado: "der", x: g.x1!, margen: margen + estirado, fechas, extra,
      desde: x1 + margen, hasta: x1 + margen + medida(fechas, extra),
    });
    const izq = (fechas: string, extra?: string): RotuloColocado => ({
      clave: `${g.numero}-izq`, lado: "izq", x: g.x0!, margen, fechas, extra,
      desde: x0 - margen - medida(fechas, extra), hasta: x0 - margen,
    });
    const extra = g.extra;
    const rango = `${ini} → ${fin}`;
    // La fecha final sola nunca va a la izquierda: leída antes de la barra
    // parecería la de inicio.
    const variantes: RotuloColocado[][] = barra ? [
      [izq(ini), der(fin, extra)],
      [der(rango, extra)], [izq(rango, extra)],
      ...(extra ? [[izq(ini), der(fin)], [der(rango)], [izq(rango)]] : []),
      [der(fin)],
    ] : [
      [der(ini, extra)], [izq(ini, extra)],
      ...(extra ? [[der(ini)], [izq(ini)]] : []),
    ];
    // Sin medida (primer pintado) se usa la primera; luego, la primera que cabe.
    if (!ancho) return variantes[0];
    const cabe = (piezas: RotuloColocado[]) =>
      piezas.every((p) => p.desde >= -RESPIRO_IZQ && p.hasta <= ancho + RESPIRO_DER)
      && Math.min(...piezas.map((p) => p.desde)) >= ocupado + 4;
    const piezas = variantes.find(cabe);
    if (!piezas) return [];
    ocupado = Math.max(ocupado, ...piezas.map((p) => p.hasta));
    return piezas;
  });
}
