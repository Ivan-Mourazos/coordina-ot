// ─── El equipo del Panel: tarjeta o «Libres» ─────────────────────────────────
// Cada compañero tenía su tarjeta aunque no llevara nada, y con cada persona
// nueva (Carlos, el día que impute) la fila crece con tarjetas vacías. Quien
// no tiene trabajo pasa a un nombre en la línea «Libres», junto al título del
// bloque: se sigue sabiendo quién está disponible —que es lo que dice una
// tarjeta vacía— sin gastar una tarjeta en decirlo.
//
// Qué es «tener trabajo» lo decide quien llama (`ocupado`), porque depende de
// cosas que solo sabe el tablero: sus OF como autor, sus revisiones pendientes
// y si tiene el reloj en marcha. Aquí solo se reparte, sin cambiar el orden.

export function partirEquipo<T extends { id: string }>(
  operarios: T[],
  ocupado: (id: string) => boolean,
): { conTrabajo: T[]; libres: T[] } {
  const conTrabajo: T[] = [];
  const libres: T[] = [];
  for (const o of operarios) (ocupado(o.id) ? conTrabajo : libres).push(o);
  return { conTrabajo, libres };
}

// ─── El anillo de carga de cada compañero ────────────────────────────────────
// Rodea el avatar en la tarjeta del Equipo (Iván, 02/12/2026: la barra de un
// bloque por pedido se veía «muy cuadrada» y la raya roja de los atrasados se
// leía como un subrayado). Por FUERA, sus pedidos repartidos por fase, en el
// orden de la sección; por DENTRO, lo que le toca revisar, que es trabajo de
// otros. Al pasar el ratón solo informa de cuántos hay de cada color; lo demás
// —también qué va fuera de fecha— está en su panel (Iván, 02/12/2026: las
// marcas de «tarde» en el anillo sobraban, mejor como dato al abrirlo).
//
// Cuenta PEDIDOS, como siempre: un pedido con varias OF es un pedido.

export interface ItemCarga {
  /** Id del pedido. */
  id: string;
  atrasado: boolean;
}

export interface TramoCarga {
  /** Id de la fase, o "revisar" para el anillo de dentro. */
  id: string;
  label: string;
  color: string;
  /** Cuántos pedidos. */
  n: number;
}

export interface CargaAnillo {
  /** Sus fases con algo, en el orden de la sección. */
  propios: TramoCarga[];
  /** Lo que le toca revisar; null si nada. */
  revisar: TramoCarga | null;
  /** Pedidos DISTINTOS de su panel —suyos y los que revisa—, el número del
   *  centro del anillo. El que plantea en una OF y revisa en otra, una vez. */
  total: number;
  /** Pedidos DISTINTOS fuera de fecha, para el panel: el que plantea en una
   *  OF y revisa en otra cuenta una vez, no dos. */
  tarde: number;
}

export function cargaDelAnillo({
  revisiones,
  grupos,
  colorRevisar,
}: {
  revisiones: ItemCarga[];
  grupos: { id: string; label: string; color: string; items: ItemCarga[] }[];
  colorRevisar: string;
}): CargaAnillo {
  const atrasados = new Set<string>();
  const todos = new Set<string>();
  const tramo = (id: string, label: string, color: string, items: ItemCarga[]): TramoCarga => {
    for (const it of items) {
      todos.add(it.id);
      if (it.atrasado) atrasados.add(it.id);
    }
    return { id, label, color, n: items.length };
  };
  const propios = grupos.filter((g) => g.items.length > 0).map((g) => tramo(g.id, g.label, g.color, g.items));
  const revisar = revisiones.length > 0 ? tramo("revisar", "Le toca revisar", colorRevisar, revisiones) : null;
  return { propios, revisar, total: todos.size, tarde: atrasados.size };
}

/** Ángulos (en grados, 0 arriba y en el sentido del reloj) de cada tramo de
 *  un anillo repartido según `ns`. Con un hueco entre tramos y un mínimo por
 *  tramo para que el de 1 entre 28 no se quede en un punto que no se puede
 *  señalar con el ratón. Un solo tramo ocupa la vuelta entera, sin hueco. */
export function arcosDelAnillo(
  ns: number[],
  { hueco, minimo }: { hueco: number; minimo: number },
): { desde: number; hasta: number }[] {
  const total = ns.reduce((s, n) => s + n, 0);
  if (total <= 0) return [];
  if (ns.length === 1) return [{ desde: 0, hasta: 360 }];
  const libre = 360 - hueco * ns.length;
  // Los pequeños suben al mínimo y lo que ganan se lo quitan, a prorrata, los
  // que pasan de él. Si ni así cabe (muchísimos tramos), todos iguales.
  const proporcional = ns.map((n) => (libre * n) / total);
  const pequenos = proporcional.filter((a) => a < minimo).length;
  let angulos: number[];
  if (minimo * ns.length >= libre) {
    angulos = ns.map(() => libre / ns.length);
  } else {
    const restoGrandes = libre - minimo * pequenos;
    const sumaGrandes = proporcional.filter((a) => a >= minimo).reduce((s, a) => s + a, 0);
    angulos = proporcional.map((a) => (a < minimo ? minimo : (a * restoGrandes) / sumaGrandes));
  }
  let a = hueco / 2;
  return angulos.map((ang) => {
    const arco = { desde: a, hasta: a + ang };
    a += ang + hueco;
    return arco;
  });
}
