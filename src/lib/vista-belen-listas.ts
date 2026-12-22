// ─── Vista de Belén: las listas de comprobación ──────────────────────────────
// Client-safe. Cada lista es una hoja de sus Excels con macros, convertida en
// una tabla de su pantalla. La pantalla no sabe nada de cada una: pinta las
// columnas que se declaran aquí, y al pinchar una fila abre su pedido.
//
// Añadir una lista = una entrada en LISTAS_BELEN (aquí) + su consulta en
// server/vista-belen-listas-db.ts. Nada más.
//
// Solo pedidos AR (Belén, 09/11/2026: «de SA y BE no los reviso»), salvo el
// desfase de unidades, que desde el 10/11/2026 trae también las delegaciones
// (SA y BE). El buscador de pedidos encuentra cualquier serie.

export type IdLista =
  | "bultos-subidos"
  | "finalizadas-bultos"
  | "desfase"
  | "fechas-comprometidas"
  | "varias-maquinas"
  | "sin-descripcion"
  | "sin-tiempos"
  | "tareas-horas"
  | "tiempos-sin-subir"
  | "delimitacion"
  | "detenidas-material"
  | "compras-pendientes"
  | "tp-cot"
  | "sin-gestionar"
  | "con-oe"
  | "incidencias"
  | "tiempos-abiertos"
  | "transporte"
  | "nave"
  | "instalaciones";

/** Cómo se pinta el valor. `of` y `pedido` van en negrita y monoespaciado;
 *  `fecha` espera ISO (yyyy-mm-dd) y sale dd/mm/aa; `numero` alineado a la
 *  derecha. */
export type TipoColumna = "texto" | "numero" | "fecha" | "of" | "pedido" | "estado";

export interface ColumnaLista {
  clave: string;
  titulo: string;
  tipo?: TipoColumna;
  /** Texto LARGO (cliente, artículo, tarea…): estas columnas se reparten el
   *  ancho que sobra. Sin él, texto corto de ancho fijo. La tabla no tiene
   *  scroll (Iván, 12/11/2026): ver anchoColumna en ListaBelen. */
  largo?: true;
  /** Campo de la fila que se enseña, en gris, cuando esta columna viene
   *  vacía: en «Pedidos con OE», «Hoja almacén» donde no hay OF. */
  siVacia?: string;
  /** Campo que se enseña en gris en una segunda línea, dentro de la misma
   *  celda: para lo que acompaña al dato y no cabe como columna (la tabla no
   *  tiene scroll). El buscador también lo encuentra. */
  debajo?: string;
}

export interface DefLista {
  id: IdLista;
  /** Corto: es la etiqueta del selector, y cabe en un monitor pequeño. */
  label: string;
  /** Una frase: qué sale en la lista. */
  explica: string;
  /** De qué pedidos sale. Sin esto, «Solo pedidos AR.». */
  alcance?: string;
  columnas: ColumnaLista[];
  /** Un desplegable para quedarse con un valor de esta columna (p. ej. el
   *  problema: «Sin tiempo» u «8 h o más»). Salen los valores que haya. */
  filtro?: { clave: string; titulo: string };
  /** Un segundo desplegable, igual que el primero (Belén, 25/11/2026: el
   *  almacén en «recoge/instala en nave»). La columna no tiene por qué verse. */
  filtro2?: { clave: string; titulo: string };
  /** Qué quiere decir una fila en amarillo, si la lista las tiene. */
  amarillo?: string;
  /** La consulta trae también SA y BE, pero de entrada solo se ven las de AR:
   *  una casilla («Ver delegaciones», apagada) enseña el resto (Iván,
   *  14/11/2026). */
  delegaciones?: true;
}

/** Una fila. `of` y `pedido` son obligatorios (null si no hay) porque de ellos
 *  depende poder abrir el pedido al pinchar. `clave` la hace única.
 *  `amarilla: 1` la pinta en amarillo (ver DefLista.amarillo). */
export type FilaLista = {
  clave: string;
  of: string | null;
  pedido: string | null;
} & Record<string, string | number | null>;

const COLUMNAS_TAREA: ColumnaLista[] = [
  { clave: "prioridad", titulo: "Prio.", tipo: "numero" },
  { clave: "of", titulo: "OF", tipo: "of" },
  { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
  { clave: "cliente", titulo: "Cliente", largo: true },
  { clave: "tarea", titulo: "Tarea pendiente", largo: true },
  { clave: "maquina", titulo: "Máquina" },
  { clave: "situacion", titulo: "Situación", tipo: "estado" },
  { clave: "fechaSolicitada", titulo: "Solicitada", tipo: "fecha" },
];
/** Las de tiempo previsto: «Horas» con un decimal, para que ordene como
 *  número. Sin la situación de la OF: no cabía a 1366 px y para un tiempo mal
 *  puesto no importa. */
const COLUMNAS_TIEMPO: ColumnaLista[] = [
  { clave: "prioridad", titulo: "Prio.", tipo: "numero" },
  { clave: "of", titulo: "OF", tipo: "of" },
  { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
  { clave: "cliente", titulo: "Cliente", largo: true },
  { clave: "tarea", titulo: "Tarea", largo: true },
  { clave: "maquina", titulo: "Máquina" },
  { clave: "horas", titulo: "Horas", tipo: "numero" },
  { clave: "fechaSolicitada", titulo: "Solicitada", tipo: "fecha" },
];

export const LISTAS_BELEN: readonly DefLista[] = [
  // Belén (10/11/2026): antes eran dos listas, «1 tarea sin finalizar» y
  // «Pendientes con bultos subidos». Las dos eran lo mismo —bultos subidos y
  // algo sin acabar— y solo cambiaba cuántas tareas quedaban.
  {
    id: "bultos-subidos",
    label: "Bultos subidos, tareas pendientes",
    explica: "OF con todas sus unidades subidas y alguna operación sin fichar o interrumpida.",
    columnas: COLUMNAS_TAREA,
  },
  {
    // Su hoja «Tare finalizadas bultos pendien» (Belén, 20/11/2026): lo
    // contrario de la de arriba. La operación que sube el producto ya está
    // hecha, pero las unidades no se subieron (o no todas).
    id: "finalizadas-bultos",
    label: "Tareas finalizadas, bultos pendientes",
    explica: "OF sin finalizar cuya operación de subir bultos ya está acabada, pero con unidades todavía por subir.",
    columnas: [
      { clave: "prioridad", titulo: "Prio.", tipo: "numero" },
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "tarea", titulo: "Tarea finalizada", largo: true },
      { clave: "maquina", titulo: "Máquina" },
      { clave: "cantidadOF", titulo: "Unid. OF", tipo: "numero" },
      { clave: "cantidadSubida", titulo: "Subidas", tipo: "numero" },
      { clave: "situacion", titulo: "Situación", tipo: "estado" },
      { clave: "fechaSolicitada", titulo: "Solicitada", tipo: "fecha" },
    ],
  },
  {
    id: "desfase",
    label: "Desfase de unidades",
    explica: "OF con unidades subidas que no coinciden con las que hay que fabricar.",
    alcance: "Pedidos AR y delegaciones (SA y BE).",
    columnas: [
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "articulo", titulo: "Artículo", largo: true },
      { clave: "cantidadOF", titulo: "Unid. OF", tipo: "numero" },
      { clave: "cantidadSubida", titulo: "Subidas", tipo: "numero" },
      { clave: "diferencia", titulo: "Difer.", tipo: "numero" },
      { clave: "formaEntrega", titulo: "Forma de entrega" },
      { clave: "fechaFabricacion", titulo: "F. fabricación", tipo: "fecha" },
      { clave: "fechaExigida", titulo: "F. exigida", tipo: "fecha" },
    ],
  },
  {
    id: "fechas-comprometidas",
    label: "Fechas comprometidas",
    explica: "OF con fecha dada por Producción, sin bultos subidos y con el pedido sin entregar ni cumplimentar. Por fecha.",
    columnas: [
      { clave: "fechaComprometida", titulo: "F. compro.", tipo: "fecha" },
      { clave: "prioridad", titulo: "Prio.", tipo: "numero" },
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "articulo", titulo: "Artículo", largo: true },
      { clave: "formaEntrega", titulo: "Forma de entrega" },
      { clave: "situacion", titulo: "Situación", tipo: "estado" },
    ],
  },
  {
    id: "varias-maquinas",
    label: "Varias máquinas en una operación",
    explica: "Operaciones de OF abiertas que tienen asignada más de una máquina.",
    columnas: [
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "tarea", titulo: "Operación", largo: true },
      { clave: "maquinas", titulo: "Máquinas", largo: true },
    ],
  },
  {
    id: "sin-descripcion",
    label: "OF sin descripción",
    explica: "OF abiertas cuya descripción falta o solo contiene espacios.",
    columnas: [
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "cantidad", titulo: "Unidades", tipo: "numero" },
      { clave: "fechaInicio", titulo: "F. inicio prevista", tipo: "fecha" },
      { clave: "referencia", titulo: "Referencia", largo: true },
    ],
  },

  // ── Belén, 12/11/2026: ocho más, casi todas hojas de sus Excels
  // («comprobaciones_planificador» y «carga_por_maquina_datos_planificador»).
  {
    // Belén, 14/11/2026: «Tiempo previsto 0 u 8 h» no la convencía. Ahora,
    // solo las OF a las que no se les ha puesto tiempo en ninguna tarea.
    id: "sin-tiempos",
    label: "OF sin tiempos",
    // Belén, 03/12/2026: también las que tienen alguna operación sin tiempo.
    explica: "OF en marcha con alguna operación sin tiempo previsto (o ninguna con tiempo).",
    alcance: "Pedidos AR; con «Ver delegaciones», también SA y BE.",
    delegaciones: true,
    columnas: [
      { clave: "prioridad", titulo: "Prio.", tipo: "numero" },
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "articulo", titulo: "Artículo", largo: true },
      { clave: "operaciones", titulo: "Operac.", tipo: "numero" },
      { clave: "sinTiempo", titulo: "Sin tiempo", largo: true },
      { clave: "situacion", titulo: "Situación", tipo: "estado" },
      { clave: "fechaSolicitada", titulo: "Solicitada", tipo: "fecha" },
    ],
  },
  {
    // Antes «Máquina A en horas»: solo máquinas de Arzúa. Belén, 14/11/2026:
    // todas las operaciones con la unidad en horas, sea cual sea la máquina.
    id: "tareas-horas",
    label: "Operaciones en horas",
    explica: "Operaciones por hacer con el tiempo previsto en horas en vez de en minutos.",
    alcance: "Pedidos AR; con «Ver delegaciones», también SA y BE.",
    delegaciones: true,
    columnas: COLUMNAS_TIEMPO,
  },
  {
    // Su hoja «Tiempos sin subir OF detenidas»: fichajes que OLANET mandó y
    // RPS tiene aparcados (CPRImputationOnLine) porque la OF no admite
    // imputaciones mientras está detenida.
    id: "tiempos-sin-subir",
    label: "Detenidas con tiempos sin subir",
    explica: "OF detenidas con fichajes de OLANET que no han pasado a RPS: mientras siga detenida, no suben.",
    columnas: [
      { clave: "prioridad", titulo: "Prio.", tipo: "numero" },
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "articulo", titulo: "Artículo", largo: true },
      { clave: "fichajes", titulo: "Fichajes", tipo: "numero" },
      { clave: "desde", titulo: "Desde", tipo: "fecha" },
      { clave: "hasta", titulo: "Hasta", tipo: "fecha" },
      { clave: "fechaSolicitada", titulo: "Solicitada", tipo: "fecha" },
    ],
  },
  {
    // Sus hojas «Fecha delimitación incorrecta» y «Fecha delimita<>fecha
    // planific», juntas y separadas por el desplegable «Problema».
    id: "delimitacion",
    label: "Fecha de delimitación incorrecta",
    explica: "Operaciones por hacer con la delimitación ya pasada, después de la fecha de fabricación, o (si es «empezar el») en otro día que el planificado.",
    filtro: { clave: "problema", titulo: "Problema" },
    columnas: [
      { clave: "problema", titulo: "Problema" },
      { clave: "fechaDelimitacion", titulo: "Delimitación", tipo: "fecha" },
      { clave: "fechaFabricacion", titulo: "Fabricación", tipo: "fecha" },
      { clave: "fechaPlanificada", titulo: "Planificada", tipo: "fecha" },
      { clave: "prioridad", titulo: "Prio.", tipo: "numero" },
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "tarea", titulo: "Tarea", largo: true },
      { clave: "maquina", titulo: "Máquina" },
      { clave: "situacion", titulo: "Situación", tipo: "estado" },
    ],
  },
  {
    // Su hoja «OF detenidas material recibido».
    id: "detenidas-material",
    label: "Detenidas con material recibido",
    explica: "OF detenidas con todo lo de compras ya recibido: revisarlas para activarlas. Sin las que tienen TP o COT, que se detienen por la visita.",
    columnas: [
      { clave: "prioridad", titulo: "Prio.", tipo: "numero" },
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "articulo", titulo: "Artículo", largo: true },
      { clave: "lineas", titulo: "Compras", tipo: "numero" },
      { clave: "fechaSolicitada", titulo: "Solicitada", tipo: "fecha" },
    ],
  },
  {
    id: "compras-pendientes",
    label: "Compras pendientes",
    explica: "OF sin finalizar, de pedidos sin entregar, con material de compras por recibir. Por fecha solicitada y, el mismo día, por prioridad.",
    columnas: [
      { clave: "fechaSolicitada", titulo: "Solicitada", tipo: "fecha" },
      { clave: "prioridad", titulo: "Prio.", tipo: "numero" },
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "articulo", titulo: "Artículo", largo: true },
      { clave: "lineas", titulo: "Faltan", tipo: "numero" },
      // La prevista más próxima de lo que falta: la que primero se retrasa.
      { clave: "llega", titulo: "Prevista", tipo: "fecha" },
      { clave: "situacion", titulo: "Situación", tipo: "estado" },
    ],
  },
  {
    id: "tp-cot",
    label: "TP o COT sin rematar",
    explica: "OF con TP o COT que no están acabadas del todo (la visita, alguna tarea o los bultos), de pedidos sin entregar. Por fecha solicitada.",
    amarillo: "En amarillo, las que ya tienen hechos sus TP y COT.",
    filtro: { clave: "visitas", titulo: "TP y COT" },
    columnas: [
      { clave: "fechaSolicitada", titulo: "Solicitada", tipo: "fecha" },
      { clave: "prioridad", titulo: "Prio.", tipo: "numero" },
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "articulo", titulo: "Artículo", largo: true },
      { clave: "visitas", titulo: "TP y COT", largo: true },
      // Lo que falta además de la visita, en una columna: con dos no cabía a
      // 1366 px junto a la columna de listas.
      { clave: "falta", titulo: "Falta", largo: true },
      { clave: "situacion", titulo: "Situación", tipo: "estado" },
    ],
  },
  {
    // Su Excel «pedidos_sin_of» (12/11/2026): una fila por línea. «De
    // fabricar» = el artículo tiene escandallo (CPRStructure): de las líneas
    // AR.26 desde septiembre, 1.604 de las 1.632 con OF lo tenían.
    id: "sin-gestionar",
    label: "Pedidos sin gestionar",
    explica: "Líneas de fabricar de pedidos de los últimos 60 días, sin entregar, que todavía no tienen OF. Sin pedidos de almacén ni reparaciones in situ.",
    columnas: [
      { clave: "fechaSolicitada", titulo: "Solicitada", tipo: "fecha" },
      { clave: "prioridad", titulo: "Prio.", tipo: "numero" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      // Belén, 11/12/2026: la «Fecha Pedido» de RPS (cuándo se grabó). Ocupa
      // el sitio de la línea, como pidió: a 1366 px no cabían las dos.
      { clave: "fechaPedido", titulo: "F. pedido", tipo: "fecha" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "articulo", titulo: "Artículo", largo: true },
      { clave: "formaEntrega", titulo: "Entrega", largo: true },
      { clave: "rotulacion", titulo: "Rotulación", largo: true },
      { clave: "sinCargo", titulo: "Sin cargo", largo: true },
    ],
  },
  {
    // Cristina, 23/11/2026: en RPS no tenían dónde ver todas las órdenes
    // exteriores (lacar, aplicar vinilo… fuera). Una fila por OE: la tarea de
    // la OF marcada como exterior, con su pedido al proveedor si ya lo hay.
    id: "con-oe",
    label: "Pedidos con OE",
    // También las que van por hoja de almacén (sin OF): lo que Compras manda a
    // lacar para un pedido sin entregar.
    explica: "Órdenes exteriores (lacar, vinilo… fuera) de OF sin finalizar y lo que se manda a lacar por hoja de almacén, con su pedido al proveedor. Primero las retrasadas.",
    amarillo: "En amarillo, las que ya volvieron.",
    filtro: { clave: "estado", titulo: "Estado" },
    columnas: [
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      // Sin OF, va por hoja de almacén: se dice en su sitio y no en otra
      // columna (Iván, 24/11/2026: ahorrar espacio).
      { clave: "of", titulo: "OF", tipo: "of", siVacia: "via" },
      { clave: "oe", titulo: "Qué se manda", largo: true },
      { clave: "proveedor", titulo: "Proveedor", largo: true },
      // La primera fecha es la del filtro «desde/hasta»: la previsión.
      { clave: "prevista", titulo: "Prev. compras", tipo: "fecha" },
      { clave: "recibida", titulo: "Recibida", tipo: "fecha" },
      { clave: "pedidoProveedor", titulo: "Pedido prov.", tipo: "fecha" },
      { clave: "creada", titulo: "OE creada", tipo: "fecha" },
      { clave: "estado", titulo: "Estado", tipo: "estado" },
    ],
  },
  {
    // Belén, 14/11/2026: lo que miraba en RPS en «Fabricación > Imputación de
    // tiempos» con el filtro de improductivo, buscando por OF. Una fila por
    // fichaje improductivo de una persona (los de máquina repiten lo mismo
    // sin empleado), del último año y de cualquier serie.
    id: "incidencias",
    label: "Incidencias",
    explica: "Fichajes improductivos del último año, con su causa. Escribe la OF en el buscador para ver los suyos.",
    alcance: "Todas las series.",
    filtro: { clave: "causa", titulo: "Causa" },
    columnas: [
      { clave: "dia", titulo: "Día", tipo: "fecha" },
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "empleado", titulo: "Empleado", largo: true },
      { clave: "inicio", titulo: "Inicio" },
      { clave: "fin", titulo: "Fin" },
      { clave: "tarea", titulo: "Tarea", largo: true },
      { clave: "improductivo", titulo: "Improd." },
      { clave: "causa", titulo: "Causa", largo: true },
    ],
  },
  {
    // Belén, 17/11/2026: quien se dejó el fichaje abierto en OLANET. Los que
    // siguen abiertos salen en directo de OLANET (se ven antes de que nadie
    // cierre); los de la última semana ya cerrados, de RPS, con lo que metieron
    // en la OF (Iván: «ponemos todos»).
    id: "tiempos-abiertos",
    label: "Tiempos abiertos OLANET",
    explica: "Fichajes de más de 9 h 20 min en la misma tarea, o abiertos pasadas las 23:30: los que siguen abiertos ahora en OLANET y los de los últimos 7 días que ya se cerraron y están en RPS.",
    alcance: "Arzúa, Santiago y Bergondo.",
    filtro: { clave: "delegacion", titulo: "Dónde" },
    // Sin columna «Estado» (Belén, 17/11): era el del fichaje y se leía como el
    // de la OF. Los que siguen abiertos ya se ven en «De … a» («→ sigue»).
    columnas: [
      { clave: "delegacion", titulo: "Dónde" },
      { clave: "dia", titulo: "Fecha", tipo: "fecha" },
      { clave: "horario", titulo: "De … a", largo: true },
      { clave: "tiempo", titulo: "Tiempo" },
      { clave: "empleado", titulo: "Operario", largo: true },
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "tarea", titulo: "Tarea y máquina", largo: true },
    ],
  },
  {
    // Cristina, 25/11/2026: cuándo salió por transporte cada pedido. Si se
    // mandó con un albarán aparte (Hijos de Rivera), se busca por el número
    // del pedido en su texto: ver SQL_TRANSPORTE.
    id: "transporte",
    label: "Pedidos por transporte",
    explica: "Pedidos con líneas que se envían por transporte: los que faltan por salir y los enviados en los últimos 60 días, con el día y el albarán del envío. Enviado = toda la cantidad de cada línea albaranada. Si salió con un albarán aparte que nombra el pedido, se ve «(aparte)».",
    filtro: { clave: "estado", titulo: "Estado" },
    columnas: [
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      // La primera fecha es la del filtro «desde/hasta».
      { clave: "enviado", titulo: "Enviado", tipo: "fecha", siVacia: "sinEnvio" },
      { clave: "albaran", titulo: "Albarán" },
      { clave: "solicitada", titulo: "Solicitada", tipo: "fecha" },
      { clave: "estado", titulo: "Estado", tipo: "estado" },
    ],
  },
  {
    // Cristina, 25/11/2026: los de instalar en nave se entregan el día del
    // albarán; los que recoge el cliente, el día que sale del almacén (la
    // salida la genera el WF «Entrega mercancía cliente»). Por línea: ver
    // SQL_NAVE (David, 03/12/2026).
    id: "nave",
    label: "Pedidos recoge/instala en nave",
    explica: "Pedidos con líneas que recoge el cliente o se instalan en la nave: los que faltan y los entregados en los últimos 60 días. Instalar en nave, el día del albarán; recoger, el día que la mercancía sale del almacén al apuntar la entrega (debajo, quién la apuntó). «Sin recoger»: tiene albarán de los últimos 90 días y aún no ha salido todo. «Traspaso»: el día que se apuntó en RPS el traspaso a la delegación («1/2»: solo una de sus dos líneas); «Sin traspaso», nadie lo apuntó.",
    filtro: { clave: "forma", titulo: "Forma" },
    filtro2: { clave: "almacen", titulo: "Almacén" },
    columnas: [
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      { clave: "forma", titulo: "Forma" },
      // La primera fecha es la del filtro «desde/hasta».
      // Debajo, quién apuntó la entrega: como columna aparte, con «Traspaso»
      // el cliente se quedaba sin sitio a 1366 px.
      { clave: "entregado", titulo: "Entregado", tipo: "fecha", siVacia: "sinEntrega", debajo: "quien" },
      { clave: "albaran", titulo: "Albarán" },
      { clave: "fechaAlbaran", titulo: "F. albarán", tipo: "fecha" },
      { clave: "traspaso", titulo: "Traspaso", tipo: "fecha", debajo: "traspasadoA" },
      { clave: "obs", titulo: "Observaciones", largo: true },
      { clave: "estado", titulo: "Estado", tipo: "estado" },
    ],
  },
  {
    // Belén, 04/12/2026: «ver desde Coordina si un trabajo está instalado».
    // Lo dice el aviso de puesta en marcha de los instaladores, no la OF ni el
    // albarán: ver lib/instalacion.ts.
    id: "instalaciones",
    label: "Instalaciones",
    // Una fila por OF (Belén, 04/12/2026: un pedido puede tener una OF
    // instalada y otra no). Con la OF, el buscador la encuentra.
    explica: "OF que se instalan en casa del cliente: las que faltan por instalar y las instaladas en los últimos 60 días. Instalada = el aviso de puesta en marcha de su línea está FINALIZADO; la fecha es la de su cierre. «Sin aviso»: falta albaranar y la línea no tiene aviso de puesta en marcha.",
    amarillo: "En amarillo, las que se quedaron sin hacer o a medias (trabajo no hecho, avisa cliente, empezado sin terminar…).",
    filtro: { clave: "estado", titulo: "Estado" },
    columnas: [
      { clave: "pedido", titulo: "Pedido", tipo: "pedido" },
      { clave: "of", titulo: "OF", tipo: "of" },
      { clave: "cliente", titulo: "Cliente", largo: true },
      // La primera fecha es la del filtro «desde/hasta».
      { clave: "instalado", titulo: "Instalada", tipo: "fecha" },
      { clave: "estado", titulo: "Estado", tipo: "estado" },
      { clave: "aviso", titulo: "Aviso" },
      { clave: "avisoCreado", titulo: "Aviso del", tipo: "fecha" },
      { clave: "solicitada", titulo: "Solicitada", tipo: "fecha" },
      { clave: "albaran", titulo: "Albarán" },
    ],
  },
];
export function esIdLista(v: unknown): v is IdLista {
  return LISTAS_BELEN.some((l) => l.id === v);
}

// ─── Filtros y orden de una lista ────────────────────────────────────────────
// En el navegador, sobre las filas ya cargadas: buscar texto en cualquier
// columna, filtrar por la PRIMERA columna de fecha de la lista (un día o un
// rango) y ordenar por cualquier columna. Sin orden elegido, el de RPS.

export interface FiltroLista {
  texto: string;
  desde: string;
  hasta: string;
  /** El valor elegido en el desplegable de la lista (DefLista.filtro); "" = todos. */
  valor: string;
  /** El del segundo desplegable (DefLista.filtro2); "" = todos. */
  valor2: string;
  /** Enseñar SA y BE en las listas con DefLista.delegaciones. */
  delegaciones: boolean;
  orden: { clave: string; descendente: boolean } | null;
}

export const FILTRO_LISTA_INICIAL: FiltroLista = { texto: "", desde: "", hasta: "", valor: "", valor2: "", delegaciones: false, orden: null };

/** ¿Es de Arzúa? Las filas sin pedido cuentan como de aquí. */
const esDeArzua = (fila: FilaLista) => !fila.pedido || fila.pedido.toUpperCase().startsWith("AR.");

/** Las filas que la lista enseña antes de tocar ningún filtro: en las que traen
 *  delegaciones, solo las de Arzúa. Es lo que cuentan los contadores; si
 *  contaran también Santiago y Bergondo, el número no cuadraría con lo que se ve. */
export const filasALaVista = (filas: readonly FilaLista[], def: DefLista): readonly FilaLista[] =>
  def.delegaciones ? filas.filter(esDeArzua) : filas;

/** Los valores que hay en la columna del desplegable, sin repetir y en orden. */
export function valoresFiltro(filas: readonly FilaLista[], def: DefLista, cual: "filtro" | "filtro2" = "filtro"): string[] {
  const clave = def[cual]?.clave;
  if (!clave) return [];
  return [...new Set(filas.map((f) => f[clave]).filter((v): v is string | number => v !== null && v !== "").map(String))]
    .sort((a, b) => a.localeCompare(b, "es"));
}

const sinTildes = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");

/** La columna de fecha por la que se filtra, si la lista tiene alguna. */
export const columnaFecha = (def: DefLista): ColumnaLista | null => def.columnas.find((c) => c.tipo === "fecha") ?? null;

export function filtrarLista(filas: readonly FilaLista[], def: DefLista, f: FiltroLista): FilaLista[] {
  const palabras = sinTildes(f.texto.trim()).split(/\s+/).filter(Boolean);
  const fecha = columnaFecha(def);
  const salida = filas.filter((fila) => {
    if (def.delegaciones && !f.delegaciones && !esDeArzua(fila)) return false;
    if (def.filtro && f.valor && String(fila[def.filtro.clave] ?? "") !== f.valor) return false;
    if (def.filtro2 && f.valor2 && String(fila[def.filtro2.clave] ?? "") !== f.valor2) return false;
    if (fecha && (f.desde || f.hasta)) {
      const v = fila[fecha.clave];
      if (typeof v !== "string") return false;
      if (f.desde && v < f.desde) return false;
      if (f.hasta && v > f.hasta) return false;
    }
    if (!palabras.length) return true;
    const todo = sinTildes(def.columnas.flatMap((c) => [fila[c.clave], c.debajo ? fila[c.debajo] : null]).map((v) => String(v ?? "")).join(" "));
    return palabras.every((p) => todo.includes(p));
  });
  const orden = f.orden;
  if (!orden) return salida;
  const col = def.columnas.find((c) => c.clave === orden.clave);
  return salida
    .map((fila, i) => ({ fila, i }))
    .sort((a, b) => {
      const x = a.fila[orden.clave];
      const y = b.fila[orden.clave];
      // Lo vacío siempre al final, se ordene como se ordene.
      if (x == null && y != null) return 1;
      if (y == null && x != null) return -1;
      const r =
        col?.tipo === "numero" && typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x ?? "").localeCompare(String(y ?? ""), "es", { numeric: true, sensitivity: "base" });
      return (orden.descendente ? -r : r) || a.i - b.i;
    })
    .map((x) => x.fila);
}
