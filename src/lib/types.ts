import type { SeccionId } from "./secciones";
import type { InfoDevolucion } from "./devolucion";

// ─── Modelo de dominio CoordinaOT ───────────────────────────────────────────
// Lo que se escanea y llega de Producción a Oficina Técnica es un PEDIDO (AR...).
// Un pedido contiene una o varias OF (Órdenes de Fabricación). Los datos de las
// OF viven DENTRO del pedido: el pedido nunca se repite por su número de OFs.
//
// El trabajo es por OF y tiene DOS roles distintos:
//   · AUTOR   → quien "plantea" la OF (operario asignado en el tablero).
//   · REVISOR → un compañero (≠ autor) que repasa antes de mandar a Producción.
// Normalmente un mismo operario plantea todas las OF de un pedido, pero una OF
// puede acabar haciéndola otro: por eso autor y revisor viven a nivel de OF.
//
// Tiempos: planteo (autor) + revisión (revisor) SUMAN al total de la OF, pero se
// guardan por separado para saber quién plantea y quién revisa.
//
// Estas formas son el contrato que consume la UI. El mock (lib/mock.ts) las
// rellena hoy; mañana el adaptador SQL Server / RPS devolverá lo mismo.

/** Código de un pedido de venta real de RPS: "AR.26.03376".
 *
 *  Los tres prefijos son las tres delegaciones —AR Arzúa, SA Santiago, BE
 *  Bergondo— y los tres entran en Oficina Técnica. Se comprueba en varios
 *  sitios (¿tiene PDF?, ¿es un pedido o trabajo interno?) y estaba escrito a
 *  mano en cada uno de ellos SOLO con AR, así que los de las otras dos
 *  delegaciones salían sin miniatura y sin enlace al parte. Una sola regla, y
 *  con nombre, para que la siguiente delegación se añada en un sitio. */
export const SERIES_PEDIDO = ["AR", "SA", "BE"] as const;

/** Nombre de la delegación de cada serie, para distinguirlas en una lista. */
export const DELEGACION_SERIE: Record<(typeof SERIES_PEDIDO)[number], string> = {
  AR: "Arzúa",
  SA: "Santiago",
  BE: "Bergondo",
};

const CODIGO_PEDIDO_RE = new RegExp(`^(${SERIES_PEDIDO.join("|")})\\.\\d{2}\\.\\d{5}$`);

export const esCodigoPedido = (codigo: string): boolean => CODIGO_PEDIDO_RE.test(codigo);

/** Familias con identidad visual propia (color + icono en familia.ts). */
export type FamiliaConocida =
  // ── Subfamilias de RPS ─────────────────────────────────────────────────────
  // Son el nivel al que de verdad se distingue el trabajo, y por eso mandan
  // sobre la familia (ver familiaDeTexto en server/rps.ts). Estos códigos son
  // los de `GENProductSubFamily.CodProductSubFamily`, tal cual: la clave la
  // pone RPS y aquí solo se le da nombre y color.
  | "PUERTAS"
  | "REPARACIONES"
  | "TOLDO NUEVO"
  | "LONASNUEVAS"
  | "CONFECCION"
  | "ACCESORIOS TF"
  | "YURTAS"
  | "CLONA"
  | "CBASTIDOR"
  | "PORTALES"
  | "PISCINA"
  | "CAPOTA NUEVA"
  | "SERIE50"
  | "LONAS"
  // ── Familias de RPS, para los artículos SIN subfamilia ─────────────────────
  | "TOLDO"
  | "SUMINISTRO"
  | "REMOLQUE"
  | "LONA"
  | "CARPA"
  | "TAPIZADO"
  | "REPARACION"
  | "ESPECTACULO"
  | "FUNDA"
  | "PUERTA"
  // Separada de REMOLQUE: RPS ya las distingue en su catálogo (grupos CAMION y
  // CAPOTA) y no son el mismo trabajo; los juntábamos nosotros.
  | "CAMION"
  // ── Clientes que valen por una familia ─────────────────────────────────────
  // Entra trabajo suyo sin parar y siempre del mismo tipo, y en la oficina se
  // habla de ellos por su nombre. La lista está en CLIENTES_FAMILIA
  // (server/rps.ts) y mandan sobre todo lo demás.
  | "ASSAABLOY"
  | "CCI"
  | "LAYHER";

/** RPS trae familias fuera del catálogo (ESPECTACULO, CERRAMIENTOS…): se
 *  aceptan como texto y familiaMeta() les da un tinte neutro con su nombre. */
export type Familia = FamiliaConocida | (string & {});

// ─── El recorrido del material, tal como lo cuenta IT ───────────────────────
// Son tres manos y tres momentos, y en la oficina se llamaba "reservar" a la
// primera, que es la única que hace Oficina Técnica:
//
//  1. ASIGNAR (Oficina Técnica). Al plantear se le dice a la OF qué material
//     lleva. Queda en `CPRMOMaterial` y es lo que sale en `materiales`.
//  2. RESERVAR (Almacén). Miran lo asignado y apartan ese material del stock.
//     Queda en `STKStockReserve` y es el campo `reservada` de cada línea.
//  3. COMPRAR (Compras). Si no hay, lo piden, y entonces aparecen la fecha de
//     pedido, la de entrega estimada y la real cuando llega. Eso es `compras`.
//
// Los tres pasos NO van encadenados línea a línea, y por eso se enseñan como
// dos listas y no como una: de las 44 compras de las OF del tablero (11/08/2026)
// solo UNA corresponde a un material asignado. Lo que Compras pide para una OF
// suele ser otra cosa —tubo, herrajes, o trabajo de fuera como lacado o vinilo—
// y fingir una cadena por línea sería inventarse un dato que RPS no tiene.

/** Una línea de material de la OF: lo que lleva y lo que Almacén ha apartado. */
export interface MaterialAsignado {
  descripcion: string;
  /** Lo que la OF necesita (lo asignó Oficina Técnica al plantear). */
  cantidad: number;
  /** Lo que Almacén ha apartado del stock. 0 = asignado y aún sin reservar. */
  reservada: number;
}

/** En qué punto está una línea de material. */
export type EstadoMaterial = "sinReservar" | "reservado" | "aMedias";

/** Cuánto puede bailar la reserva respecto a lo asignado sin que cuente como
 *  "falta material".
 *
 *  Almacén reserva con lo que hay en el rollo, no con el decimal exacto del
 *  escandallo, así que la cifra no cuadra al milímetro. Medido sobre las 265
 *  líneas reservadas de los últimos 12 meses: 254 (95,8 %) cuadran exactas y
 *  las once restantes son de dos clases muy distintas.
 *
 *  · REDONDEO, y hay que dejarlo pasar: 3,9627 → 3,97, 7,3998 → 7,4,
 *    6,725484 → 6,72, 18,5 → 19, 3,25 → 4. Céntimos de metro, o el metro
 *    entero hacia arriba.
 *  · FALTA DE VERDAD, y hay que verlo: 31 → 6, 21 → 19, 6,6 → 5, 6 → 1.
 *
 *  El margen es el mayor entre 5 centésimas y el 1 % de lo asignado: cubre el
 *  primer grupo entero y no se traga ninguno del segundo (para 21 el margen es
 *  0,21 y faltan 2). */
export function margenReserva(cantidad: number): number {
  return Math.max(0.05, Math.abs(cantidad) * 0.01);
}

/** Si Almacén ya ha cubierto esta línea, se ha quedado corto, o ni la ha
 *  tocado. Reservar de MÁS es cubrir: sobra material, no falta. */
export function estadoMaterial(m: MaterialAsignado): EstadoMaterial {
  if (m.reservada <= 0) return "sinReservar";
  return m.reservada >= m.cantidad - margenReserva(m.cantidad) ? "reservado" : "aMedias";
}

/** Cómo está el material de un conjunto de OF (un pedido, o la parte de un
 *  pedido que lleva alguien). `null` = no hay material asignado, que no es lo
 *  mismo que estar sin reservar: no hay nada que reservar.
 *
 *  Manda lo peor, que es lo que hay que ver desde fuera: con una línea a medias
 *  el pedido está a medias, aunque las otras cinco estén cubiertas. */
export function estadoMaterialDe(ofs: readonly { materiales?: MaterialAsignado[] }[]):
  | EstadoMaterial
  | null {
  const lineas = ofs.flatMap((o) => o.materiales ?? []);
  if (lineas.length === 0) return null;
  const estados = lineas.map(estadoMaterial);
  if (estados.includes("sinReservar")) return "sinReservar";
  if (estados.includes("aMedias")) return "aMedias";
  return "reservado";
}

/** El material de un pedido en tres pasos, como lo lee OT en la Lista y la
 *  tarjeta (Iván, 30/11/2026): asignado → reservado → comprado.
 *
 *  · `asignado`  hay material en la OF y Almacén no ha reservado nada.
 *  · `parcial`   algo reservado, pero quedan líneas por cubrir (en la misma OF
 *                o en otra del pedido). Antes una sola línea a cero dejaba el
 *                pedido entero en «sin reservar» aunque el resto estuviera.
 *  · `reservado` todas las líneas cubiertas.
 *
 *  Y aparte, lo que Compras tiene pedido y sin llegar. Una compra pendiente
 *  quita el visto a la reserva aunque esté completa: RPS no dice para qué
 *  línea es cada compra (ver la cabecera de este bloque), y puede ser lacado o
 *  portes, pero mientras no llegue el pedido no está listo.
 *
 *  `fecha` es la que se enseña: si alguna va tarde, la vencida más antigua (lo
 *  que ya bloquea); si no, la última prevista (cuándo estará todo). `undefined`
 *  con compras pendientes = alguna no tiene fecha prevista.
 *
 *  NO sustituye a `estadoMaterialDe`: la vista de Producción sigue con su
 *  criterio («sin reservar» es su alerta). */
export interface ResumenMaterial {
  paso: "asignado" | "parcial" | "reservado" | null;
  lineas: number;
  cubiertas: number;
  compras: { porLlegar: number; tarde: number; fecha?: string };
}

export function resumenMaterial(
  ofs: readonly { materiales?: MaterialAsignado[]; compras?: CompraOF[] }[],
  hoy: string,
): ResumenMaterial {
  const lineas = ofs.flatMap((o) => o.materiales ?? []);
  const estados = lineas.map(estadoMaterial);
  const cubiertas = estados.filter((e) => e === "reservado").length;
  const alguna = estados.some((e) => e !== "sinReservar");
  const paso =
    lineas.length === 0
      ? null
      : cubiertas === lineas.length
        ? "reservado"
        : alguna
          ? "parcial"
          : "asignado";

  const pendientes = ofs.flatMap((o) => o.compras ?? []).filter((c) => c.recibida < c.pedida);
  const vencidas = pendientes
    .map((c) => c.estimada)
    .filter((f): f is string => !!f && f < hoy)
    .sort();
  const sinFecha = pendientes.some((c) => !c.estimada);
  const fecha =
    vencidas[0] ??
    (sinFecha ? undefined : pendientes.map((c) => c.estimada!).sort().at(-1));
  return {
    paso,
    lineas: lineas.length,
    cubiertas,
    compras: { porLlegar: pendientes.length, tarde: vencidas.length, fecha },
  };
}

/** Compras de un conjunto de OF que aún no han llegado, y de esas cuántas
 *  llevan la fecha de entrega pasada. Es lo único del material que puede parar
 *  el trabajo sin que nadie avise. */
export function comprasPendientes(
  ofs: readonly { compras?: CompraOF[] }[],
  hoy: string,
): { porLlegar: number; tarde: number } {
  const pendientes = ofs.flatMap((o) => o.compras ?? []).filter((c) => c.recibida < c.pedida);
  return {
    porLlegar: pendientes.length,
    tarde: pendientes.filter((c) => c.estimada && c.estimada < hoy).length,
  };
}

/** Una línea de compra hecha PARA esta OF. */
export interface CompraOF {
  articulo: string;
  pedida: number;
  recibida: number;
  /** Cuándo se hizo el pedido al proveedor (ISO). */
  fechaPedido?: string;
  /** Entrega estimada (ISO). Cuando ya está recibida, es la fecha en que se
   *  esperaba, no la de llegada: esa es `llego`. */
  estimada?: string;
  /** Día del último albarán del proveedor (ISO): cuándo llegó de verdad. Solo
   *  lo trae la pantalla de Producción. */
  llego?: string;
  proveedor?: string;
}

/** Prioridad del trabajo: 1 = poca, 2 = normal, 3 = prioritario. Si es 3, la
 *  fecha de planificación se respeta al 100% (no se puede retrasar). */
export type Prioridad = 1 | 2 | 3;

/** Situación respecto a Producción.
 *  - procesado: ya escaneado, con OF asignada y pasado a Oficina Técnica
 *    (= "completamente grabado"). Es el trabajo real de OT.
 *  - pendiente: aún no procesado por Producción. No entra en el tablero de
 *    trabajo; solo se puede consultar/buscar en la Lista. */
export type Situacion = "procesado" | "pendiente" | "completado";

/** Ciclo de vida de una OF. */
export type EstadoOF =
  | "pendiente" // sin autor o sin empezar
  | "en_curso" // el autor la está planteando
  | "por_revisar" // planteo terminado, falta asignar/empezar revisor
  | "en_revision" // un revisor (≠ autor) la está repasando
  | "aprobada" // revisada OK → lista para Producción
  | "devuelta" // el revisor la devolvió con observaciones
  | "anulada"; // OF que no se hace en OT

export type Rol = "plantear" | "revisar";

export interface Operario {
  /** En qué sección trabaja. Ausente = Oficina Técnica, que es la de siempre:
   *  la web era solo suya hasta que entró Diseño Gráfico. Ver lib/secciones.ts. */
  seccion?: SeccionId;
  /** Otras secciones en las que también trabaja (Manuel imprime pero sigue en
   *  Diseño). Quien filtra el equipo por sección lo cuenta en estas también. */
  tambienEn?: SeccionId[];
  id: string;
  nombre: string;
  iniciales: string;
  color: string; // acento del encabezado de su zona
}

/** Lo que UNA persona lleva imputado en la tarea de OT de una OF, según RPS.
 *
 *  Es el registro real del terminal de fichaje, y NO tiene por qué coincidir con
 *  el autor asignado en CoordinaOT: en los pedidos de antes de la web no había
 *  asignación ninguna, y el tiempo puede repartirse entre varios (en la vista
 *  del 12/08/2026, 7 de las 18 OFs con tiempo lo tienen de más de uno; la 0217537
 *  son 21 h 27 de Alberto y 1 h 33 de Jaime). */
export interface ImputacionRps {
  /** CodEmployee de RPS. Identifica la fila aunque no sea gente de OT. */
  empleado: string;
  /** Nombre en RPS ("CARBON SEXTO, ALBERTO"). Es el único que hay para quien
   *  no está en el mapa de operarios (alguien de taller, o que ya no está). */
  nombre: string;
  /** Operario del tablero, o null si ese empleado no es de Oficina Técnica. */
  operarioId: string | null;
  minutos: number;
  /** Día (ISO) de su primera imputación, si RPS lo da. */
  desde?: string;
}

/** Lo que UNA persona lleva fichado en una OF desde CoordinaOT, por rol.
 *
 *  El gemelo de `ImputacionRps`, para el otro lado del doble fichaje. Aquí el
 *  operario SÍ es siempre de Oficina Técnica (la identidad la elige quien ficha
 *  en la web), así que basta con su id. */
export interface FichajeWebOF {
  operarioId: string;
  planteoMin: number;
  revisionMin: number;
}

/** Minutos por minuto de reloj que gana una OF mientras se ficha. Ver
 *  `OF.ritmoVivo`. `porOperario` tiene la misma forma que `fichadoWeb`. */
export interface RitmoVivoOF {
  plantear: number;
  revisar: number;
  porOperario: FichajeWebOF[];
}

/** Alguien con el reloj en marcha en una OF: quién, en qué papel y desde
 *  cuándo. Ver `OF.fichandoAhora`. */
export interface FichandoAhora {
  operarioId: string;
  rol: Rol;
  /** ISO. Inicio del tramo abierto: de aquí sale el contador que corre. */
  desde: string;
  /** Segundos que ya llevaba en esta OF y este rol antes de este tramo: el
   *  reloj sigue desde ahí al reanudar, no vuelve a cero. */
  previoSeg?: number;
  /** Qué parte del tramo le toca a esta OF (½ si se ficha con otra): el reloj
   *  de la OF corre a ese ritmo, como sus minutos. */
  parte?: number;
}

/** Orden de Fabricación: una unidad del pedido (p.ej. cada remolque). */
export interface OF {
  id: string;
  codigo: string; // p.ej. "OF-01"
  descripcion: string;
  /** Qué se vendió en esta OF, con medidas y acabados: el texto que escribe el
   *  comercial en la línea del pedido ("POR CONFECCIÓN E INSTALACIÓN DE TOLDOS
   *  VERTICALES MODELO ELECTRA, DE 3,20 × 2,10…").
   *
   *  No sustituye a `descripcion`, que es el nombre de catálogo del artículo y
   *  cabe en una línea: éste ronda los 160 caracteres y llega a 400, así que en
   *  pantalla va plegado. Y no es `comentarioVenta`, que es del PEDIDO entero;
   *  éste es de la línea, que es lo que se corresponde con una OF. */
  detalleVenta?: string;
  familia: Familia;
  piezas: number;

  /** Autor = operario que plantea. null = sin asignar (bandeja). */
  autorId: string | null;
  /** Revisor (≠ autor). null mientras no se asigne. */
  revisorId: string | null;
  estado: EstadoOF;
  observacion?: string; // motivo si fue devuelta
  /** Las notas que alguien escribió en la OF dentro de RPS. Solo para leer.
   *  NO van en `observacion`: ahí cualquier texto en una OF pendiente se pinta
   *  como «Qué corregir», y una nota de RPS no es una devolución (AR.26.05851,
   *  10/12/2026: «OF creada de manera provisional…» salía como corrección sin
   *  que nadie la hubiera revisado). */
  notasRps?: string;
  /** Quién la devolvió, cuándo, en qué vuelta va y lo marcado como corregido.
   *  Solo mientras hay corrección que enseñar (ver `correccionDe`). */
  devolucion?: InfoDevolucion;
  /** ¿Ha llegado a estar en revisión alguna vez? Se enciende al pasar a
   *  `en_revision` y ya no se apaga.
   *
   *  NO es lo mismo que "tiene revisor nombrado", y confundirlos era un
   *  agujero: el revisor se nombra al MANDAR la OF a revisar, así que una OF
   *  recuperada por su autor antes de que nadie la mirara conservaba el
   *  nombre y pasaba por revisada. Este campo dice si la revisión ocurrió,
   *  que es lo que tiene que quedar en el registro. */
  revisada?: boolean;
  /** Ya pasada a Producción, en un pedido que sigue vivo SOLO porque le queda
   *  alguna OF detenida. No es trabajo: está en el Historial, y en el panel
   *  queda la detenida. Lo deduce `aplicarOverlay`, no se guarda. */
  pasada?: boolean;

  /** Dada por terminada en RPS desde el tablero, antes de pasar el pedido
   *  entero. NO es un estado nuevo: la OF sigue en `aprobada`; es una marca al
   *  lado, como `revisada`. `undefined` = nunca se cerró así. Ver
   *  `acciones.ts` (`cerrar_en_rps`) y la sección 2 de
   *  docs/superpowers/specs/2026-09-15-material-gastado-y-cerrar-of-design.md.
   *
   *  `modo` es una copia de `ModoFichaje` (server/olanet-outbox.ts) escrita a
   *  mano: este fichero es client-safe y ese otro no, así que no se puede
   *  importar el tipo — solo repetir la unión de tres literales. */
  cerradaRps?: {
    at: string; // ISO
    por: string; // operarioId de quien cerró
    modo: "sombra" | "ensayo" | "activo";
    /** La operación gemela de la trampa 2/02 que no se pudo escribir al
     *  cerrar (o en un reintento posterior). undefined = no hay ninguna
     *  pendiente: la OF no tenía trampa, o ya se resolvió con
     *  «Reintentar la N». Ver «Confirmado con Iván» punto 4 de la spec
     *  2026-09-15-material-gastado-y-cerrar-of-design.md. */
    gemelaSinEscribir?: string;
  };

  /** Si se está fichando ahora mismo, con qué rol. */
  fichandoRol: Rol | null;
  /** Detenida por Producción: se omite SIEMPRE del fichaje (dato de RPS). */
  detenida?: boolean;
  /** false = la situación en RPS no admite imputaciones (CREADA, FINALIZADA…):
   *  fichar aquí sería tiempo que NO sube a RPS. undefined = sin dato (mock). */
  fichable?: boolean;
  /** La tarea por la que esta OF entra en la vista de RPS es de TALLER, no de
   *  Oficina Técnica ("PLANTEAR EN TALLER"): capotas, faldones y demás. No es
   *  trabajo nuestro salvo que alguien la rescate asignándole autor.
   *  Ver docs/superpowers/specs/2026-08-07-of-ajenas-a-ot-design.md */
  ajenaOT?: boolean;
  /** Entra por «PLANTEAR EN TALLER» pero es de OT por su familia (toldo de
   *  fachada). Esas OF traen además la tarea del archivo de corte, y cuando
   *  esa llega al 100 % en RPS solo queda esta: puede ser un resto de un
   *  planteo ya terminado. Lo decide `aplicarOverlay`, que es quien sabe qué
   *  se hizo con la otra. */
  plantearEnTaller?: boolean;
  /** Texto de rotulación del parte (dato de RPS, no siempre existe). */
  rotulacion?: string;
  /** Fecha ISO en la que llega el material de compras pedido y aún no
   *  recibido. Informativo: OT plantea por orden de planificación/llegada. */
  materialPendienteHasta?: string;
  /** Nº de reservas de material hechas en RPS para esta OF. Informativo
   *  (las hace OT al plantear, no es obligatorio): sirve para darse cuenta
   *  de si ya se hicieron. undefined = sin dato (mock). */
  reservasMaterial?: number;
  /** Material reservado (descripción + cantidad), para saber QUÉ se reservó. */
  reservasDetalle?: string[];
  /** El material que la OF LLEVA, esté reservado o no.
   *
   *  Son dos cosas distintas y hacían falta las dos: lo asignado es lo que la
   *  OF necesita para hacerse (viene del escandallo, lo pone Producción), y la
   *  reserva es haberlo apartado del almacén. Enseñando solo las reservas, una
   *  OF con material pero sin reservar parecía no llevar nada — que es justo
   *  lo que pasó con AR.26.03981, con 20 m de lona asignados y 0 reservas. */
  materiales?: MaterialAsignado[];
  /** Lo que Compras ha pedido para esta OF, con sus fechas. Ver el comentario
   *  de `CompraOF`: va aparte del material asignado porque en RPS no están
   *  encadenados. */
  compras?: CompraOF[];
  /** Avisos de producción: "tareas-nota" de la ruta de la OF en RPS
   *  (p.ej. "22/06 VISITA MEDIR"). Solo informativos. */
  avisos?: string[];
  /** Fecha ISO en la que Producción tiene planificado arrancar la primera
   *  fase posterior al planteo: el "para cuándo" real del trabajo de OT. */
  fechaLimitePlanteo?: string;
  /** Cuándo se imputó por primera vez tiempo a esta OF en RPS (ISO yyyy-mm-dd).
   *
   *  Es un DÍA, no un instante: RPS guarda la fecha de imputación sin hora (ver
   *  `CPRImputationMO.ImputationDate` en rps.ts). No pasarlo por un formateador
   *  de hora — saldría la medianoche, que es inventada.
   *
   *  Existe porque "Mi fichaje" deducía el "parado desde" del último tramo
   *  fichado EN LA WEB, así que una OF que se empezó en el terminal de RPS
   *  antes de que existiera CoordinaOT decía "Aún sin fichar", y era mentira:
   *  sí se fichó, solo que no aquí. Este campo es la fuente de verdad de RPS.
   *
   *  Cubre la misma tarea de OT cuyos minutos van en `tiempoPlanteoMin`, así
   *  que las dos cifras hablan del mismo trabajo. Ojo: puede llegar con
   *  `tiempoPlanteoMin` a 0, porque RPS admite imputaciones de cero minutos;
   *  no es contradicción, es que se tocó la OF y no se acumuló tiempo.
   *
   *  undefined = nunca se le imputó tiempo (o mock, que no lo rellena). */
  fichadaDesde?: string;
  /** Subfamilia del artículo en RPS ("PUERTAS", "TOLDO NUEVO", "REPARACIONES"…).
   *
   *  Es el nivel de detalle que le falta a `familia`, que en RPS es muy ancha:
   *  bajo "SUMINISTRO" conviven las puertas rápidas de Assa Abloy con material
   *  suelto. Algunas subfamilias ya deciden la familia (ver
   *  FAMILIA_POR_SUBFAMILIA en server/rps.ts); el resto se enseñan tal cual,
   *  porque afinan sin tener que inventarles un sitio en el catálogo propio.
   *
   *  undefined = el artículo no tiene subfamilia puesta en RPS, que es normal
   *  (39 de las 136 OF pendientes el 11/08/2026). */
  subfamilia?: string;
  /** Código del artículo en RPS (`PUERTAPLE`, `PUERTAENR`…). Más fino que la
   *  familia: dentro de PUERTA, Planteamientos TGM hace las de lona y no las
   *  seccionales ni los tramos (ver `ofPlanteable`). undefined = no llegó. */
  codigoArticulo?: string;
  tiempoEstimadoMin: number;
  tiempoPlanteoMin: number; // acumulado por el/los autores
  /** Minutos de planteo y de revisión fichados EN COORDINAOT, aparte.
   *
   *  Mientras OT ficha en las dos herramientas, los minutos de la web y los de
   *  RPS son EL MISMO TRABAJO apuntado dos veces: se ficha aquí y se vuelve a
   *  fichar en el terminal de siempre, a la vez. Sumarlos daba el doble del
   *  tiempo real —"23 h" en una OF de 12— y por eso `tiempoPlanteoMin` ya no
   *  los suma: lleva el mayor de los dos (ver `aplicarTiemposFichaje`).
   *
   *  Estos dos campos guardan la parte de la web sin mezclar, que es lo que
   *  hace falta para enseñar el contraste ("RPS 2h 10m · CoordinaOT 2h 05m") y
   *  para saber si ya se puede dejar de fichar en la herramienta vieja.
   *
   *  Cuando el fichaje pase a `activo` se vuelve a sumar y estos campos siguen
   *  valiendo: ahí el tiempo entra en RPS por la web, y `confirmarTraspasos`
   *  sella el tramo para que no se cuente por los dos lados.
   *
   *  undefined = no hay fichaje de la web en esa OF (o es el mock). */
  planteoWebMin?: number;
  revisionWebMin?: number;
  /** Lo mismo, persona a persona. Es el equivalente de `imputaciones` para el
   *  fichaje de la web, y hace falta por lo mismo: el detalle de la OF enseña
   *  quién ha echado cada rato, y un total agregado obliga a atribuírselo a
   *  alguien a mano. Ordenado de más minutos a menos. */
  fichadoWeb?: FichajeWebOF[];
  /** Lo mismo, pero con TODO lo fichado en la web, también lo ya traspasado a
   *  RPS. Solo para ENSEÑARLO (la caja de tiempo de la ficha): `fichadoWeb`
   *  deja fuera lo traspasado para no contarlo dos veces con RPS, y en modo
   *  activo cada pausa lo traspasa, así que la caja se quedaba en «0m» y
   *  «Todavía no se ha fichado nada» con horas fichadas (Iván, 16/10/2026). */
  fichadoWebTodo?: FichajeWebOF[];
  /** A qué ritmo SUBEN ahora mismo esos minutos: cuántos gana la OF por cada
   *  minuto de reloj mientras alguien la está fichando (1 con una sola OF en el
   *  reloj, ½ si se reparte entre dos). Por rol y por persona, igual que los
   *  minutos que avanza.
   *
   *  Existe para que el tiempo se vea correr. Los minutos los calcula el
   *  servidor y el navegador los pide cada 30 s, así que con la ficha abierta
   *  —que es casi siempre, con el parte delante— el "Tiempo" se quedaba quieto
   *  y avanzaba a saltos. Con esto el navegador lo adelanta por su cuenta
   *  (ver lib/tiempo-vivo.ts) y cada vuelta del tablero lo corrige.
   *
   *  undefined = nadie la está fichando. */
  ritmoVivo?: RitmoVivoOF;
  /** Quién la está fichando AHORA desde la web, sea quien sea: el servidor
   *  lo saca de los tramos abiertos de todo el equipo. Hasta el 16/10/2026 el
   *  navegador solo conocía el reloj propio y el de los compañeros no se veía
   *  en ningún sitio (Iván: «que de verdad aparezcan los fichajes de los
   *  demás»).
   *
   *  Va aparte de `ritmoVivo` porque aquél desaparece cuando el tiempo de RPS
   *  manda sobre el de la web, y que alguien esté fichando no depende de eso.
   *  undefined = nadie. */
  fichandoAhora?: FichandoAhora[];
  /** El desglose de ESOS mismos minutos, persona a persona, según RPS.
   *
   *  `tiempoPlanteoMin` es su suma, así que las dos cifras no pueden
   *  contradecirse. Existe porque el total solo decía CUÁNTO: en un pedido de
   *  antes de la web no había autor asignado y el panel enseñaba "23 h de
   *  planteo" sin decir de quién, o —peor— colgadas del autor deducido, que es
   *  el que más tiempo lleva y no siempre el único.
   *
   *  Ordenado de más minutos a menos. undefined = no hay dato de RPS (mock). */
  imputaciones?: ImputacionRps[];
  tiempoRevisionMin: number; // acumulado por el/los revisores
  /** Archivos del planteamiento subidos a RPS (solo OF aprobadas). */
  archivosRps?: string[];
}

/** Una OF del pedido SIN tarea de esta sección (no sale en su vista de RPS):
 *  las solapas de un toldo que solo pasan por costura, por ejemplo. Solo para
 *  ENSEÑARLA, plegada, en la ficha; no es una `OF` a propósito, para que no
 *  cuente en nada —ni en el nº de OF, ni en las fases, ni en «listo para
 *  pasar»— (Iván, 16/10/2026, AR.26.04890). */
export interface OFFuera {
  codigo: string;
  descripcion: string;
  piezas: number;
  /** Su ruta en RPS, en orden: así se ve dónde va y las tareas-nota que lleva
   *  («SOLICITA ALBERTO VISITA…»). */
  tareas: string[];
  /** Por qué no está entre las del pedido: `sinTarea`, no lleva ninguna de la
   *  sección; `hecha`, la lleva pero ya no está pendiente. Medido el
   *  16/10/2026: de 36 OF así en OT, la mayoría eran de las segundas. */
  motivo: "sinTarea" | "hecha";
}

/** Pedido = lo que se escanea (un parte). Code "AR…". Contiene sus OF. */
export interface Pedido {
  id: string;
  codigo: string; // p.ej. "AR.26.03376"
  cliente: string;
  situacion: Situacion;
  /** Ver `OFFuera`. */
  ofsFuera?: OFFuera[];
  /** Las OF que han devuelto este pedido al tablero después de pasarlo a
   *  Producción: trabajo de OT que apareció DESPUÉS de darlo por terminado.
   *
   *  Lo deduce `aplicarOverlay`, no se guarda: es la foto de cómo está el
   *  pedido ahora, y en cuanto esas OF se resuelvan el pedido vuelve solo a
   *  estar completado. undefined = no le ha pasado (el caso normal). */
  reabiertoPor?: string[];
  /** OF que llegaron a un pedido del panel DESPUÉS de que alguien lo cogiera
   *  (no estaban en pantalla al asignarlo) y siguen sin autor. Lo deduce
   *  `aplicarOverlay` con `pedido_ofs_vistas`. Solo avisa: la puede coger
   *  cualquiera. undefined = no le ha pasado. */
  ofsLlegadas?: string[];
  /** Ha vuelto porque alguien lo recuperó desde el Historial ("Volver a
   *  plantear el pedido"), y no por una OF nueva. Solo entonces se ofrece
   *  "Devolver al Historial". Lo deduce `aplicarOverlay`. */
  recuperado?: boolean;
  fechaSolicitud: string; // ISO yyyy-mm-dd
  /** Fecha ISO yyyy-mm-dd en la que se creó el pedido de venta en RPS
   *  (FACOrderSL.OrderDate). undefined = sin dato (mock, OF sin pedido). */
  fechaCreacion?: string;
  /** Fecha que Producción planifica antes de enviarlo a Oficina Técnica.
   *  Es la fecha por la que se ordena la lista de trabajo. En RPS:
   *  TGM_PENDIENTE_OT.FechaPlanificada. Lo que en la herramienta vieja se
   *  llama "planificación". */
  fechaPlanificacion: string; // ISO yyyy-mm-dd
  /** La planificación NO viene de RPS: es la fecha de entrega puesta ahí para
   *  que el pedido tenga por dónde ordenarse. Uno de cada cuatro llega así.
   *
   *  Quien la pinte tiene que decir que es prestada, y quien mida retrasos no
   *  debe contarla: un parte al que nadie ha puesto fecha de planteo no está
   *  atrasado, está sin planificar, que es otro problema y de otra persona. */
  planificacionEstimada?: boolean;
  /** Fin de fabricación planificado (CPRManufacturingOrder.PlannedEndDate, la
   *  más tardía de las OF del pedido). Lo que la herramienta vieja llama
   *  "fabricación". undefined = ninguna OF lo tiene puesto. */
  fechaFabricacion?: string;
  /** La fecha de ENTREGA que pide el cliente — "solicitada" en la herramienta
   *  vieja (FechaSolicitada de la vista = ReceptionDemandDate del pedido de
   *  venta). OJO: durante un tiempo esto se pintó como la fecha de entrada del
   *  pedido, y por eso la línea de tiempo salía al revés; la de entrada es
   *  `fechaCreacion`. */
  fechaEntrega: string; // ISO yyyy-mm-dd
  /** La fecha que Producción ha comprometido con el cliente, ISO yyyy-mm-dd.
   *  La mayoría de pedidos no la tienen. Ver lib/comprometida.ts. */
  fechaComprometida?: string;
  prioridad: Prioridad;
  ofs: OF[];

  /** URL de la 1ª página del PDF del pedido (foto). Cuando RPS la dé, la
   *  tarjeta muestra la imagen real en lugar de la réplica dibujada. */
  scanUrl?: string;

  /** Han vuelto a escanear el parte y nadie lo ha dado por visto todavía.
   *
   *  Lo pone `getTablero()` leyendo lo que dejó el vigilante (scan-worker), no
   *  mirando el disco: el `stat` va contra un share por red y aquí hay 81
   *  pedidos cada media vuelta de reloj.
   *
   *  Este distintivo es del PEDIDO, no de cada persona: quien lo da por visto
   *  lo apaga para el equipo. El aviso de la campana sí es personal (ver
   *  `avisaParteNuevo`). El registro permanente de cuándo pasó vive en el hilo
   *  de notas. */
  scanCambiado?: boolean;

  /** Qué escaneo es el que está sin dar por visto. Solo viene con
   *  `scanCambiado`, y sirve para que quitar el aviso de la campana apague ESE
   *  re-escaneo y no los que vengan después. */
  scanMarca?: string;

  /** Comentario del pedido de venta en RPS (condiciones, avisos del comercial). */
  comentarioVenta?: string;
  /** Ciudad de entrega del pedido de venta. */
  ciudadEntrega?: string;
  /** Negocio/local de entrega ("NOVA CAMELIAS"): distingue pedidos del mismo
   *  cliente-empresa (p.ej. los de MAHOU, que si no son casi iguales). */
  negocio?: string;
  /** Proyecto interno: OF sin pedido de venta (mantenimiento, desarrollos…).
   *  No es trabajo de pedidos: fuera del tablero de asignación; se ficha
   *  desde Mi fichaje y se consulta en la Lista. */
  interno?: boolean;

  // --- pistas visuales para simular el "parte escaneado" ---
  accent: "verde" | "rojo" | "azul" | "ninguno"; // círculo a mano del scan
  lineas: number; // nº de renglones de texto manuscrito simulado
  croquis: boolean; // lleva un dibujo/croquis
}

// ─── Helpers derivados (sin estado) ──────────────────────────────────────────

export type EstadoAsignacion = "sin" | "parcial" | "completo";

export function familiasDe(p: Pedido): Familia[] {
  return [...new Set(p.ofs.map((of) => of.familia))];
}

export function piezasTotal(p: Pedido): number {
  return p.ofs.reduce((n, of) => n + of.piezas, 0);
}

/** OFs cuyo AUTOR es `autorId` (null = bandeja sin asignar). */
export function ofsDe(p: Pedido, autorId: string | null): OF[] {
  return p.ofs.filter((of) => of.autorId === autorId);
}

export function estadoAsignacion(p: Pedido): EstadoAsignacion {
  const asignadas = p.ofs.filter((of) => of.autorId !== null).length;
  if (asignadas === 0) return "sin";
  if (asignadas === p.ofs.length) return "completo";
  return "parcial";
}

export function tiempoTotalOF(of: OF): number {
  return of.tiempoPlanteoMin + of.tiempoRevisionMin;
}

export function tiempoTotalPedido(p: Pedido): number {
  return p.ofs.reduce((n, of) => n + tiempoTotalOF(of), 0);
}

/** Today en ISO yyyy-mm-dd (zona local). */
export function hoyISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Finalizado = no le queda trabajo a OT: todas sus OF ACTIVAS están aprobadas
 *  (revisadas, listas para Producción). Las anuladas no cuentan, mismo criterio
 *  que `pedidoListoParaPasar` y `faseDeOF` en fases-tablero.ts: anular es
 *  "esto no lo hace OT" (normalmente lo acaba el taller), no trabajo pendiente,
 *  aunque la OF conserve el tiempo que se fichó antes de anularse.
 *
 *  Antes se exigía que TODAS estuvieran aprobadas y una anulada nunca va a
 *  estarlo, así que un pedido con una anulada y el resto aprobadas no se daba
 *  por finalizado jamás: `estaAtrasado` lo devolvía atrasado para siempre y
 *  salía en rojo y el primero de la lista de por vida, por trabajo ya hecho.
 *
 *  Pedido con TODAS las OF anuladas → finalizado: a OT no le queda nada que
 *  hacer ahí, que es justo lo que mide esta función. Que `pedidoListoParaPasar`
 *  diga lo contrario en ese mismo caso no es incoherencia: responde a otra
 *  pregunta —"¿hay algo que mandar a Producción?"— y sin ninguna OF activa no
 *  hay nada que mandar, así que su botón debe seguir apagado.
 *
 *  Sin OFs de ninguna clase sigue siendo false: un pedido vacío es uno que
 *  todavía no ha llegado, no uno terminado. */
export function estaFinalizado(p: Pedido): boolean {
  if (p.ofs.length === 0) return false;
  const activas = p.ofs.filter((o) => o.estado !== "anulada");
  return activas.every((o) => o.estado === "aprobada");
}

/** Atrasado = pasó la fecha de planificación y aún no está finalizado.
 *
 *  Sin fecha de planificación no se puede decir, así que no se dice: ahí
 *  `fechaPlanificacion` es la entrega puesta a falta de otra cosa (ver
 *  `planificacionEstimada`), y en esos partes viene mal más veces que bien —7
 *  de 25 la traen ya pasada el día que entran—. Medir contra ella declaraba
 *  atrasado un pedido recién llegado.
 *
 *  Va de la mano de la línea de tiempo, que a esos tampoco les pinta color:
 *  ninguna de las dos afirma un retraso que nadie ha medido. */
export function estaAtrasado(p: Pedido, hoy: string): boolean {
  if (p.planificacionEstimada) return false;
  return p.fechaPlanificacion < hoy && !estaFinalizado(p);
}

export function algunFichando(p: Pedido, autorId?: string | null): boolean {
  return p.ofs.some(
    (of) =>
      of.fichandoRol !== null &&
      (autorId === undefined || of.autorId === autorId),
  );
}
