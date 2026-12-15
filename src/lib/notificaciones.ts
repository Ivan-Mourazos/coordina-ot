import { pedidoParado } from "./fases-tablero";
import { SECCION_POR_DEFECTO, esSeccionId, type SeccionId } from "./secciones";
import type { OF, Pedido } from "./types";
import type { AvisoMovimiento } from "./avisos";
import { SECCIONES_MENCIONABLES, claveDestino, trocearTexto, type NotaPedido } from "./nota-pedido";

// ─── Avisos de la campana: uno por PEDIDO, no uno por OF ─────────────────────
// Mandar a revisar un pedido de cuatro OF encendía cuatro avisos idénticos,
// todos del mismo pedido y todos llevando al mismo sitio. La campana ponía "4"
// y el trabajo era uno. Aquí se agrupan por pedido y tipo.
//
// La excepción es la que tiene sentido en el taller: si de un pedido de cinco
// OF solo te tocan dos, eso NO es "el pedido", y el aviso tiene que decir
// cuáles son. Un solo aviso igualmente, pero nombrando las OF.

/** Los avisos que puede dar la campana.
 *
 *  Todos son HECHOS: algo que ha pasado y que no has provocado tú. Lo que
 *  tienes pendiente no va aquí —para eso están el tablero y Revisión—, y por
 *  eso se cayó "sin empezar": saltaba por cada OF asignada y sin tocar,
 *  incluidas las que te asignabas tú. */
export type NotifTipo =
  | "revisar"
  | "devuelta"
  | "recibida"
  | "cedida"
  | "revisarNueva"
  | "revisarQuitada"
  | "pedidoCompleto"
  // Una nota es de TODO EL EQUIPO, no de una persona: le importa a cualquiera
  // que vaya a tocar ese pedido. Los demás avisos nacieron personales ("te toca
  // a ti"), pero la regla de la campana —un hecho que no has provocado tú— vale
  // igual para este.
  | "notaNueva"
  // El parte re-escaneado es de QUIEN LLEVA EL PEDIDO, y solo del equipo entero
  // mientras no lo lleve nadie (ver `avisaParteNuevo`).
  | "parteNuevo"
  // Trabajo que apareció DESPUÉS de dar el pedido por terminado: RPS habilitó
  // una OF que antes no había que hacer. Es del equipo, como los dos de
  // arriba, y es el más fácil de perderse: el pedido ya estaba archivado en la
  // cabeza de todos.
  | "ofNueva"
  // Una OF que llegó a TU pedido después de cogerlo (no estaba en pantalla al
  // asignarlo) y sigue sin autor. Solo a quien lleva el pedido; la puede coger
  // cualquiera (ver `ofsLlegadasSinDueno`).
  | "ofLlegada"
  // El parte re-escaneado de un pedido que YA ESTÁ PASADO: fuera del tablero no
  // hay fila que lleve el distintivo, así que sin esto se quedaba en una nota
  // callada en el hilo. Mismo reparto que `parteNuevo` (ver `avisaPartePasado`).
  | "partePasado";

/** ¿Suena la campana por el parte re-escaneado de este pedido?
 *
 *  No mientras está PARADO (sin trabajo de OT y con algo detenido por
 *  Producción): no se puede tocar, y el aviso solo hacía ruido. Tampoco se
 *  pierde: el distintivo sigue hasta que alguien lo da por visto, así que en
 *  cuanto Producción lo libera la campana avisa, que es cuando importa.
 *
 *  Y solo A QUIEN LO LLEVA: si el pedido tiene autor, el aviso es suyo y de
 *  nadie más. Sonaba a todo el equipo, y a quien no lleva ese pedido le daba
 *  igual. Sin autor todavía sí es de todos, porque lo puede coger cualquiera.
 *  El distintivo de la fila no cambia: ese lo sigue viendo todo el mundo. */
export function avisaParteNuevo(p: Pedido, miId: string | null): boolean {
  if (p.scanCambiado !== true || pedidoParado(p)) return false;
  const autores = new Set(
    p.ofs.filter((o) => o.estado !== "anulada" && o.autorId !== null).map((o) => o.autorId),
  );
  return autores.size === 0 || (miId !== null && autores.has(miId));
}

/** ¿Suena la campana por el parte re-escaneado de un pedido ya pasado?
 *
 *  A quien llevaba sus OF cuando estaba vivo (`autores`, la última foto que se
 *  le vio en el tablero); si no las llevaba nadie, a todo el equipo de la
 *  lista. La misma regla que `avisaParteNuevo`, sin lo de «parado»: un pedido
 *  pasado ya no lo para Producción, lo tiene. */
export function avisaPartePasado(parte: { autores: readonly string[] }, miId: string | null): boolean {
  return parte.autores.length === 0 || (miId !== null && parte.autores.includes(miId));
}

/** Un aviso tal y como se detecta: mirando UNA OF. */
export interface AvisoSuelto {
  tipo: NotifTipo;
  pedido: Pedido;
  /** null solo en los avisos que son del pedido entero por naturaleza
   *  (`pedidoCompleto`), no de ninguna OF concreta. */
  of: OF | null;
  quien?: string;
  otro?: string;
  clave?: string;
  /** Lo que se enseña en la segunda línea cuando el aviso no habla de OF: el
   *  texto de la nota. Sin esto habría que meterlo en `otro`, que significa
   *  otra cosa (la otra persona de un traspaso). */
  texto?: string;
  /** Solo en `notaNueva`: por qué te llega («Iván te menciona»). Sustituye al
   *  rótulo genérico «Nota nueva». */
  motivo?: string;
  /** De qué lista es, SOLO si no es la que se está mirando (ver
   *  `avisosDeOtraSeccion`). Ausente = de la lista de delante, como siempre. */
  seccion?: SeccionId;
}

/** Un aviso ya agrupado: lo que se pinta. */
export interface NotifItem {
  tipo: NotifTipo;
  pedido: Pedido;
  /** Las OF afectadas. Vacío = el aviso no es de ninguna OF concreta. */
  ofs: OF[];
  /** Cubre TODAS las OF vivas del pedido, así que se puede hablar del pedido
   *  entero en vez de enumerar. */
  pedidoEntero: boolean;
  /** Cuántas OF vivas tiene el pedido, para poder decir "2 de 5". */
  totalOFs: number;
  quien?: string;
  otro?: string;
  clave?: string;
  /** Ver `AvisoSuelto.texto`. */
  texto?: string;
  /** Ver `AvisoSuelto.motivo`. */
  motivo?: string;
  /** Ver `AvisoSuelto.seccion`. */
  seccion?: SeccionId;
}

/** Las OTRAS secciones cuya campana le interesa a esta persona, mirando
 *  `seccionActual`: las suyas (principal y `tambienEn`) menos la de delante.
 *
 *  Vacío para quien está en una sola, que es todo el mundo menos Manuel: para
 *  ellos la campana no cambia ni pide nada más. */
export function seccionesVecinas(
  yo: { seccion?: SeccionId; tambienEn?: readonly SeccionId[] } | undefined,
  seccionActual: SeccionId,
): SeccionId[] {
  if (!yo?.tambienEn?.length) return [];
  const suyas = [yo.seccion ?? SECCION_POR_DEFECTO, ...yo.tambienEn];
  return [...new Set(suyas)].filter((s) => s !== seccionActual);
}

/** Los avisos que le tocan a `miId` en OTRA lista que no tiene delante.
 *
 *  Manuel entra en Impresión, pero Carrón y Smith le pasan trabajo en Diseño:
 *  con la campana mirando solo la lista de delante, se enteraba al cambiar de
 *  lista. Aquí van los que son trabajo SUYO —le piden revisar, se la han
 *  devuelto, le han pasado o quitado algo—; los del equipo (notas, parte
 *  re-escaneado, listo para pasar) se quedan en su lista, que para eso los ve
 *  quien la lleva.
 *
 *  Cada aviso lleva `seccion`, que es lo que lo rotula («Diseño · …») y lo
 *  que hace que al pulsarlo se cambie a esa lista. */
export function avisosDeOtraSeccion(
  todos: readonly Pedido[],
  seccion: SeccionId,
  miId: string,
  movimientos: readonly AvisoMovimiento[],
  nombre: (id: string | null) => string | undefined,
): AvisoSuelto[] {
  // Solo los pedidos vivos (`procesado`), igual que la campana de su propia
  // lista (que lee `procesados`). El tablero trae también los completados y
  // pendientes; sin este filtro un aviso de Diseño seguía sonando en Impresión
  // después de pasar el pedido a Producción. La regla vive aquí para que no
  // dependa de quién llame.
  const pedidos = todos.filter((p) => p.situacion === "procesado");
  const out: AvisoSuelto[] = [];
  for (const p of pedidos) {
    for (const of of p.ofs) {
      if (of.revisorId === miId && of.estado === "por_revisar")
        out.push({ pedido: p, of, tipo: "revisar", seccion });
      else if (of.autorId === miId && of.estado === "devuelta")
        // Quién la devolvió, del registro (fase 2, 27/11/2026).
        out.push({ pedido: p, of, tipo: "devuelta", seccion, quien: nombre(of.devolucion?.por ?? null) });
    }
  }
  for (const a of movimientos) {
    const pedido = pedidos.find((p) => p.ofs.some((o) => o.id === a.ofId));
    const of = pedido?.ofs.find((o) => o.id === a.ofId);
    if (!pedido || !of) continue; // no es de esta lista
    out.push({
      pedido,
      of,
      tipo: a.tipo,
      quien: nombre(a.quien),
      otro: nombre(a.otro),
      clave: a.clave,
      seccion,
    });
  }
  return out;
}

/** Las OF que cuentan para decidir si un aviso cubre "el pedido entero".
 *
 *  Sin las anuladas: OT ya dijo que no las hace, así que un pedido de cuatro
 *  con una anulada y las otras tres para ti SÍ es todo tu pedido. Si contaran,
 *  el aviso diría "3 de 4" y te mandaría a buscar una cuarta que no existe. */
const vivas = (p: Pedido): OF[] => p.ofs.filter((o) => o.estado !== "anulada");

/** Agrupa por pedido y tipo, conservando el orden de aparición: el primero que
 *  llega manda, que es el orden en que se detectaron y el que ya se veía.
 *
 *  `notaNueva` NO se agrupa: dos notas seguidas en el mismo pedido son dos
 *  recados distintos, cada uno con su texto, y juntarlos se comía el segundo
 *  —salía el primero y el otro no aparecía en ninguna parte—. Se separan por su
 *  `clave`, que lleva el id de la nota. El resto sí se agrupa: ahí lo que se
 *  junta son OF del mismo pedido bajo una misma noticia. */
export function agruparAvisos(sueltos: readonly AvisoSuelto[]): NotifItem[] {
  const porClave = new Map<string, NotifItem>();
  for (const a of sueltos) {
    // La sección va en la clave: un pedido puede estar en dos listas (parte
    // de diseño y parte de impresión) y sus avisos no son el mismo.
    const lista = a.seccion ? `${a.seccion}|` : "";
    const clave =
      a.tipo === "notaNueva"
        ? `${lista}${a.pedido.id}:${a.tipo}:${a.clave}`
        : `${lista}${a.pedido.id}:${a.tipo}`;
    const ya = porClave.get(clave);
    if (ya) {
      if (a.of) ya.ofs.push(a.of);
      continue;
    }
    porClave.set(clave, {
      tipo: a.tipo,
      pedido: a.pedido,
      ofs: a.of ? [a.of] : [],
      pedidoEntero: false, // se calcula al cerrar, con todas sus OF ya dentro
      totalOFs: vivas(a.pedido).length,
      quien: a.quien,
      otro: a.otro,
      clave: a.clave,
      texto: a.texto,
      ...(a.motivo ? { motivo: a.motivo } : {}),
      ...(a.seccion ? { seccion: a.seccion } : {}),
    });
  }

  return [...porClave.values()].map((item) => ({
    ...item,
    // Se compara por cantidad y no por conjunto porque las OF de un aviso
    // salen siempre del propio pedido y no se repiten: cada una se recorre una
    // vez. Cubrirlas todas es, por tanto, llegar a su número.
    pedidoEntero: item.ofs.length > 0 && item.ofs.length === item.totalOFs,
  }));
}

// ─── Apagar un aviso DEDUCIDO al abrirlo ─────────────────────────────────────
// Los de movimiento se apagan al abrir el pedido: nacen de una fila del
// registro, se marca vista y no vuelve. Los deducidos no tienen dónde marcarse,
// porque no son un hecho pasado sino la foto de cómo está la OF ahora mismo:
// abrir el pedido no cambia que te siga tocando revisarlo, así que al render
// siguiente el aviso volvía a estar ahí. Para siempre, hasta cambiar de estado.
//
// Se apagan guardando la IDENTIDAD de lo que se abrió, y esa identidad NO puede
// ser `pedido + tipo` a secas: si mañana te mandan a revisar otra OF del mismo
// pedido sería "el mismo aviso" y no volvería a salir — te perderías trabajo
// nuevo por haber abierto el de ayer. Lo que hace única a una situación es de
// QUÉ OF se avisó, así que la identidad es `pedido + tipo + las OF concretas`.
// Cambiar ese conjunto es un hecho nuevo y vuelve a avisar.
//
// El estado de la OF queda fuera a propósito: "me toca revisar" cubre
// por_revisar y en_revision, y si el estado contara, ponerte a revisar lo que
// acabas de abrir lo encendería otra vez.
//
// Lo que cierra el círculo es PODAR: un descarte solo vive mientras siga
// existiendo el aviso que apaga. En cuanto deja de ser cierto —corriges la OF
// devuelta y se va del listado— el descarte se borra; si te la devuelven una
// segunda vez el aviso es nuevo y suena. Y de paso la lista guardada no crece
// sin fin: no puede tener más entradas que avisos vivos.

/** Los avisos que se deducen mirando la OF, los únicos que hay que descartar a
 *  mano. Los de movimiento ya se apagan por su `clave` contra el servidor. */
const DEDUCIDOS: ReadonlySet<NotifTipo> = new Set<NotifTipo>([
  "revisar",
  "devuelta",
  "pedidoCompleto",
  // Sale de mirar el pedido (`reabiertoPor`), no de una fila del registro, así
  // que tampoco tiene dónde marcarse. Su identidad lleva las OF concretas: si
  // mañana habilitan OTRA, vuelve a sonar.
  "ofNueva",
  // Igual que la de arriba: sale de mirar el pedido (`ofsLlegadas`).
  "ofLlegada",
  // La nota de un compañero no es un movimiento (no hay fila del registro que
  // marcar) y tampoco se apagaba sola, así que se quedaba encendida hasta que
  // la nota dejaba de contar como reciente: leías el recado y la campana
  // seguía con el punto puesto durante días.
  "notaNueva",
  // Solo se apagaba con "Ya lo he visto", que lo apaga para TODOS: quien quería
  // quitárselo de encima se lo quitaba también a quien sí le importaba. Ahora
  // cada uno lo quita de su campana y el distintivo del pedido se queda.
  "parteNuevo",
  // Igual que el de arriba, para los pedidos ya pasados.
  "partePasado",
]);

export const esDescartable = (item: NotifItem): boolean => DEDUCIDOS.has(item.tipo);

/** La situación que apaga un descarte, sin decir de qué lista es. */
function situacionAviso(item: NotifItem): string {
  // Una nota no va por OF sino por pedido, así que "las OF concretas" no la
  // distingue de la siguiente: sin el id de la nota, apagar el recado de hoy
  // apagaría también el de mañana. Su `clave` (`nota:<id>`) sí es única.
  // El parte re-escaneado, igual: su `clave` lleva la marca del escaneo, así que
  // quitar el aviso de hoy no se traga el de un re-escaneo posterior.
  //
  // La nota, además, SIN el pedido: su id ya es único, y el pedido cambia de id
  // al pasar a Producción (sale del tablero y la nota se cuelga de
  // `pedidoFueraDelTablero`). Con él dentro, la nota ya leída volvía a sonar.
  if (item.tipo === "notaNueva") return `${item.tipo}:${item.clave ?? ""}`;
  if (item.tipo === "parteNuevo" || item.tipo === "partePasado")
    return `${item.pedido.id}:${item.tipo}:${item.clave ?? ""}`;
  const ofs = item.ofs
    .map((o) => o.id)
    .sort()
    .join(",");
  return `${item.pedido.id}:${item.tipo}:${ofs}`;
}

/** Qué situación concreta es este aviso, Y EN QUÉ LISTA. Las OF van ordenadas
 *  para que el orden en que se recorra el pedido no invente una situación
 *  distinta.
 *
 *  La sección va delante porque la poda de `aplicarDescartes` juzga cada
 *  descarte contra los avisos que tiene delante, y el tablero que se está
 *  mirando es el de UNA lista: sin ella, mirar Diseño Gráfico un momento
 *  declaraba caducados todos los descartes de Oficina Técnica —sus pedidos no
 *  estaban a la vista— y al volver renacían los avisos ya atendidos. */
/*  `seccion` NO tiene valor por defecto a propósito, aunque sería cómodo: con
 *  uno, un `items.map(identidadAviso)` le cuela el ÍNDICE del array como
 *  sección y las identidades salen con un "0:" delante que no apaga nada.
 *  Pasó al escribir esto. Siendo obligatorio, el compilador lo canta. */
export function identidadAviso(item: NotifItem, seccion: SeccionId): string {
  // Un aviso de otra lista (ver `avisosDeOtraSeccion`) es de SU lista: así la
  // poda de la de delante no lo toca, y al cambiar a ella sigue apagado.
  return `${item.seccion ?? seccion}:${situacionAviso(item)}`;
}

/** De qué lista es un descarte guardado, y qué situación apaga.
 *
 *  Lo guardado SIN sección es de Oficina Técnica: son los descartes que ya
 *  están en el navegador de todos, escritos cuando la web era solo de OT. Es la
 *  misma regla que `SECCION_POR_DEFECTO` aplica en el resto del proyecto. */
function partesDescarte(clave: string): { seccion: SeccionId; situacion: string } {
  const corte = clave.indexOf(":");
  const cabeza = corte < 0 ? "" : clave.slice(0, corte);
  return esSeccionId(cabeza)
    ? { seccion: cabeza, situacion: sinPedidoSiEsNota(clave.slice(corte + 1)) }
    : { seccion: SECCION_POR_DEFECTO, situacion: sinPedidoSiEsNota(clave) };
}

/** Los descartes de nota guardados antes del 01/12/2026 llevan el id del
 *  pedido delante (`<pedido>:notaNueva:nota:<id>`); se leen sin él para que
 *  sigan apagando la misma nota. */
function sinPedidoSiEsNota(situacion: string): string {
  const i = situacion.indexOf("notaNueva:");
  return i > 0 ? situacion.slice(i) : situacion;
}

/** Los descartes que deja abrir un pedido: sus avisos deducidos, todos.
 *
 *  Abrir el pedido ES haber visto sus avisos, se abra por donde se abra. Los de
 *  movimiento se apagan contra el servidor por su `clave`; estos no tienen
 *  dónde marcarse, así que se apagan igual que cuando se pulsan en la campana:
 *  guardando su identidad.
 *
 *  TODOS los del pedido, y no el que se haya pulsado: el detalle enseña sus OF
 *  y sus notas de una vez. Es la diferencia con pulsar una entrada de la
 *  campana, que apaga solo esa porque solo se ha atendido esa. */
export function descartesDePedido(
  items: readonly NotifItem[],
  pedidoId: string,
  seccion: SeccionId,
): string[] {
  return items
    .filter((i) => i.pedido.id === pedidoId && esDescartable(i))
    .map((i) => identidadAviso(i, seccion));
}

export interface AvisosTrasDescartes {
  /** Lo que se pinta en la campana. */
  visibles: NotifItem[];
  /** Los descartes que siguen apagando algo. El resto sobra: su situación ya no
   *  existe, y guardarlo solo serviría para tragarse el aviso si vuelve. */
  vigentes: string[];
}

export function aplicarDescartes(
  items: readonly NotifItem[],
  descartados: readonly string[],
  seccion: SeccionId = SECCION_POR_DEFECTO,
  espectador = false,
): AvisosTrasDescartes {
  // Dirección no calcula avisos personales: su lista vacía no significa que
  // hayan caducado. Conservamos los descartes hasta volver a la vista propia.
  if (espectador) return { visibles: [], vigentes: [...descartados] };
  // Normalizados: lo viejo viene sin sección y aquí ya se sabe de quién es.
  const fuera = new Set(
    descartados.map((d) => {
      const p = partesDescarte(d);
      return `${p.seccion}:${p.situacion}`;
    }),
  );
  // Solo cuentan los deducidos: un descarte no debe sobrevivir agarrado a un
  // aviso de movimiento que casualmente sea del mismo pedido.
  const vivas = new Set(items.filter(esDescartable).map((i) => identidadAviso(i, seccion)));
  return {
    visibles: items.filter((i) => !esDescartable(i) || !fuera.has(identidadAviso(i, seccion))),
    // Los de OTRA lista no se juzgan desde aquí: sus avisos no están delante,
    // así que "ya no apaga nada" sería mentira. Solo se poda lo de la lista que
    // se está mirando.
    vigentes: descartados.filter((d) => {
      const p = partesDescarte(d);
      return p.seccion !== seccion || vivas.has(`${p.seccion}:${p.situacion}`);
    }),
  };
}

// ─── Por qué te llega una nota (16/11/2026) ──────────────────────────────────
// La campana ya no suena por cualquier nota: solo por las que van contigo. El
// servidor decide cuáles (leerAvisosNotas) y manda también tus destinos; aquí
// se cuenta el porqué, de lo más personal a lo menos: que te nombren a ti,
// que nombren a una sección tuya, o que la nota sea solo para ti / los tuyos.

/** «Iván te menciona», «Iván menciona a Producción» o «Nota para ti de Iván». */
export function motivoAviso(
  nota: Pick<NotaPedido, "menciones" | "para" | "respondeA">,
  misDestinos: readonly string[],
  autor: string,
): string {
  const mios = new Set(misDestinos);
  const nombradas = nota.menciones.filter((d) => mios.has(claveDestino(d)));
  if (nombradas.some((d) => d.tipo === "persona")) return `${autor} te menciona`;
  if (nota.respondeA && mios.has(`persona:${nota.respondeA}`)) return `${autor} te responde`;
  const seccion = nombradas.find((d) => d.tipo === "seccion");
  if (seccion) {
    const nombre = SECCIONES_MENCIONABLES.find((s) => s.id === seccion.id)?.nombre ?? seccion.id;
    return `${autor} menciona a ${nombre}`;
  }
  return `Nota para ti de ${autor}`;
}

/** El texto de una nota para una línea de aviso: las menciones como «@Iván» o
 *  «@Producción» en vez del token guardado. */
export function textoLlano(texto: string, nombrePersona: (id: string) => string | null | undefined): string {
  return trocearTexto(texto)
    .map((t) => {
      if (t.tipo === "texto") return t.texto;
      const d = t.destino;
      if (d.tipo === "persona") return `@${nombrePersona(d.id) ?? d.id}`;
      return `@${SECCIONES_MENCIONABLES.find((s) => s.id === d.id)?.nombre ?? d.id}`;
    })
    .join("");
}

const FUERA = "fuera:";

/** Un pedido que ya no está en el tablero (pasado a Producción), solo para
 *  que su aviso de nota tenga dónde colgarse: código y nada más. Al pulsarlo
 *  se abre el panel del Historial por código (ver `esPedidoFueraDelTablero`). */
export function pedidoFueraDelTablero(codigo: string): Pedido {
  return { id: `${FUERA}${codigo}`, codigo, cliente: "Fuera del tablero", ofs: [] } as unknown as Pedido;
}

export const esPedidoFueraDelTablero = (p: Pick<Pedido, "id">): boolean => p.id.startsWith(FUERA);
