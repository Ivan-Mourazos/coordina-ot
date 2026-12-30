import type { OF, OFFuera, Pedido } from "./types";
import type { Seccion } from "./secciones";

// ─── Las cuatro fases del tablero ────────────────────────────────────────────
// Definición ÚNICA. Antes vivía copiada en PedidosPorEstado (bucketDe),
// TecnicoCard (faseDe) y Zona (faseIdx), con etiquetas y colores distintos en
// cada sitio; al cambiar un nombre había que acordarse de los tres.

export type Fase =
  | "devuelta"
  | "sinEmpezar"
  | "planteando"
  | "esperandoRevision"
  | "listoParaPasar"
  | "parado";

export interface FaseMeta {
  id: Fase;
  label: string;
  /** Acento de identidad para puntos y fondos tintados. */
  color: string;
  /** La palabra y la barra necesitan tintas distintas sobre vidrio. Variables
   *  de tema para `style`, sin construir clases Tailwind en ejecución. */
  tinta: string;
  relleno: string;
}

/** El fondo de la caja que agrupa las filas de una fase: el fondo de la
 *  página con un 9 % del color de la fase. Con HeroUI la caja y las filas
 *  tenían el mismo fondo (`--surface`) y las filas no se distinguían (Iván,
 *  26/10/2026: «lo importante es que las filas se vean»). Sobre `--bg`, que es
 *  lo más hundido de la página, y con poco tinte: con el 12 % sobre el gris de
 *  zona, en oscuro la caja acababa del mismo tono que la fila. Para `style`,
 *  como `tinta` y `relleno`.
 *
 *  El porcentaje sale de `--tinte-grupo` (hero.css): 9 % en claro y más en
 *  oscuro, donde el 9 % sobre el carbón apenas se veía (Iván, 27/10/2026). */
export const fondoGrupo = (relleno: string) =>
  `color-mix(in srgb, ${relleno} var(--tinte-grupo, 9%), var(--bg))`;

export const FASES: readonly FaseMeta[] = [
  // Primera, y no en su sitio del recorrido, a propósito: una devolución es la
  // única fase que existe porque alguien te está esperando. Iba metida en
  // "Planteando" y el resultado fue el esperable — te devuelven un pedido, la
  // campana avisa una vez, y en el tablero aparece indistinguible de lo que ya
  // tenías a medias: nada dice que hubo devolución.
  { id: "devuelta", label: "A corregir", color: "#dc2626", tinta: "var(--fase-devuelta-texto)", relleno: "var(--fase-devuelta-relleno)" },
  { id: "sinEmpezar", label: "Sin empezar", color: "#9ca3af", tinta: "var(--text-muted)", relleno: "var(--progress-pending)" },
  { id: "planteando", label: "Planteando", color: "#059669", tinta: "var(--fase-planteando-texto)", relleno: "var(--fase-planteando-relleno)" },
  // "Esperando revisión", no "Para revisar": es MI trabajo en manos de otro.
  // Lo que me toca revisar a mí no es una fase de MIS pedidos: va en su propia
  // columna de la zona personal (ver `facetsQueReviso`) y en la pestaña Revisión.
  { id: "esperandoRevision", label: "Esperando revisión", color: "#7c3aed", tinta: "var(--fase-revision-texto)", relleno: "var(--fase-revision-relleno)" },
  { id: "listoParaPasar", label: "Listo para pasar", color: "#2563eb", tinta: "var(--fase-listo-texto)", relleno: "var(--fase-listo-relleno)" },
  // Fuera del recorrido, y la última a propósito: aquí no hay trabajo que
  // hacer ni decisión que tomar. Producción tiene el pedido detenido y OT no
  // puede ni fichar ni darlo por terminado — liberarlo no está en nuestra mano.
  //
  // Existe para que estos pedidos dejen de disfrazarse: caían en "Sin empezar"
  // por descarte (no tenían ninguna OF que contar) y volvían al panel como si
  // tocara empezarlos. Quien pinta el tablero los saca de las columnas de
  // trabajo y los deja a mano para consultarlos — ver ZonaPersonal.
  //
  // Se resuelve solo: en cuanto RPS deja de decir DETENIDA, el pedido vuelve a
  // su fase de siempre sin que nadie tenga que acordarse de nada.
  { id: "parado", label: "Parado por Producción", color: "#a16207", tinta: "var(--fase-parado-texto)", relleno: "var(--fase-parado-relleno)" },
];

/** Las fases que son TRABAJO, en el orden del recorrido. Es lo que se pinta en
 *  columnas; "parado" queda fuera porque no hay nada que hacer con él. */
export const FASES_DE_TRABAJO: readonly FaseMeta[] = FASES.filter((f) => f.id !== "parado");

/** Pedido visto desde el tablero: solo hacen falta sus OFs. */
export interface ConOFs {
  ofs: OF[];
}

/** ¿Esta OF está fuera del trabajo de OT ahora mismo?
 *
 *  Las que entran por una tarea de taller (capotas, faldones) no son nuestras
 *  y no deben ocupar sitio en el tablero. Pero a veces sí resulta que el
 *  pedido lo llevamos nosotros, y entonces basta con asignarle autor: tener
 *  autor ES el rescate, no hace falta guardar nada más.
 *
 *  Al revés funciona igual de solo: devolver el pedido a la bandeja le quita
 *  el autor y vuelve a esconderse. Y anularla sigue estando disponible como
 *  para cualquier otra. */
export function ofOcultaDeOT(of: OF): boolean {
  return of.ajenaOT === true && of.autorId === null;
}

/** ¿Entra por una tarea de TALLER? Sin la excepción del rescate.
 *
 *  Para decidir si una OF ocupa sitio en el tablero, el rescate manda: te la
 *  asignas y es tuya. Pero para CONTAR y AGRUPAR dentro de la ficha del pedido
 *  lo que importa es de dónde viene, y ahí el rescate estorba de dos maneras:
 *
 *  · El autor de una OF no siempre lo pone alguien. Cuando RPS trae tiempo
 *    imputado, el autor se deduce de quién lo echó (ver `autorImputado` en
 *    server/rps.ts), así que una tarea de taller que el taller ya empezó
 *    aparece "con autor" sin que nadie de OT la haya tocado — y se colaba en
 *    la ficha como si fuera trabajo nuestro.
 *  · Y una OF de taller detenida por Producción marcaba el pedido entero como
 *    "Detenido" cuando lo detenido no era cosa de Oficina Técnica.
 *
 *  La única excepción es que se esté fichando AHORA: si alguien tiene el reloj
 *  corriendo en ella, es trabajo de verdad y esconderla sería mentir. */
export function ofDeTaller(of: OF): boolean {
  return of.ajenaOT === true && !of.fichandoRol;
}

export function faseDeOF(of: OF): Fase {
  if (of.estado === "aprobada") return "listoParaPasar";
  if (of.estado === "por_revisar" || of.estado === "en_revision") return "esperandoRevision";
  // Antes que en_curso: una devuelta que ya se está retomando pasa a en_curso
  // sola (la acción "retomar" cambia el estado), así que mientras siga diciendo
  // "devuelta" es que nadie la ha tocado desde que volvió.
  if (of.estado === "devuelta") return "devuelta";
  if (of.estado === "en_curso") return "planteando";
  // Anulada: no es trabajo activo, aunque conserve tiempo fichado de antes de
  // anularse. Cae en "sin empezar" en vez de "planteando" para no aparecer
  // como si hubiera algo en marcha. Hoy Board.tsx filtra las anuladas antes
  // de llegar aquí, pero esta función se presenta como la definición única y
  // reutilizable de la fase, así que necesita su propio caso explícito.
  if (of.estado === "anulada") return "sinEmpezar";
  // Pendiente pero con tiempo o con alguien fichando: ya está en marcha.
  return of.tiempoPlanteoMin > 0 || of.fichandoRol ? "planteando" : "sinEmpezar";
}

/** Fase del pedido entero. Manda lo que está más "en marcha": un pedido con
 *  una OF planteándose está planteándose, aunque las demás estén aprobadas. */
/** Las OF que cuentan para hablar del PEDIDO: lo que Oficina Técnica tiene que
 *  plantear, y nada más.
 *
 *  Quedan fuera las ya PASADAS (ver `OF.pasada`) y tres cosas que no son trabajo pendiente nuestro y que, contadas,
 *  dejaban el pedido colgado para siempre:
 *
 *  · Las ANULADAS: OT ya dijo que no las hace.
 *  · Las de TALLER: no son nuestras (ver `ofDeTaller`).
 *  · Las DETENIDAS por Producción: son nuestras pero no se pueden ni fichar, y
 *    liberarlas no está en nuestra mano. El caso fue AR.26.03626: su toldo
 *    estaba aprobado y el pedido seguía diciendo "Planteando" y sin dejar
 *    pasarlo a Producción, por tres detenidas y una capota de taller.
 *
 *  Si NO queda ninguna, el pedido no tiene NADA pendiente en Oficina Técnica, y
 *  eso es lo que dicen `faseDePedido` ("listo para pasar") y
 *  `pedidoListoParaPasar` (sí). */
export function ofsQueCuentan(p: ConOFs): OF[] {
  return p.ofs.filter((o) => o.estado !== "anulada" && !ofDeTaller(o) && !o.detenida && !o.pasada);
}

/** OF nuestra que Producción tiene parada: es trabajo de OT (no de taller, no
 *  anulada) pero está detenida, así que no se puede ni fichar ni terminar hasta
 *  que la liberen. Es lo que distingue un pedido PARADO de uno que OT ya ha
 *  despachado. */
function hayQueEsperarAProduccion(of: OF): boolean {
  return of.detenida === true && of.estado !== "anulada" && !ofDeTaller(of);
}

/** ¿Está el pedido parado por Producción, sin nada que OT pueda hacer? */
export function pedidoParado(p: ConOFs): boolean {
  return faseDePedido(p) === "parado";
}

export function faseDePedido(p: ConOFs): Fase {
  // Un pedido sin ninguna OF no es un pedido sin trabajo: es un pedido del que
  // todavía no sabemos nada.
  if (p.ofs.length === 0) return "sinEmpezar";
  const cuentan = ofsQueCuentan(p);
  if (cuentan.length === 0) {
    // Sin trabajo de OT y con algo detenido: PARADO. No es "sin empezar" (no
    // hay nada que empezar, ni se puede fichar) ni "listo para pasar" (no hay
    // nada que mandar, y RPS ni siquiera acepta darlo por terminado mientras
    // esté detenido). Es el caso de AR.26.03703: dos OFs que Jaime ya tenía
    // empezadas y que Producción paró para volver a medir.
    if (p.ofs.some(hayQueEsperarAProduccion)) return "parado";
    // Sin nada detenido: lo que queda es de taller o lo anulasteis vosotros.
    // Ahí OT sí ha decidido, así que el pedido se puede soltar.
    return "listoParaPasar";
  }
  return faseDeVarias(cuentan);
}

/** La fase que sale de un puñado de OF. Separado de `faseDePedido` para poder
 *  preguntárselo también a las detenidas (ver `faseDeColumna`). */
function faseDeVarias(ofs: readonly OF[]): Fase {
  const fases = ofs.map(faseDeOF);
  if (fases.length === 0) return "sinEmpezar";
  if (fases.every((f) => f === "listoParaPasar")) return "listoParaPasar";
  // Manda sobre todo lo demás: si una OF del pedido volvió a corregir, eso es
  // lo primero que hay que saber del pedido, aunque las otras vayan bien.
  if (fases.some((f) => f === "devuelta")) return "devuelta";
  if (fases.some((f) => f === "planteando")) return "planteando";
  if (fases.some((f) => f === "esperandoRevision")) return "esperandoRevision";
  return "sinEmpezar";
}

/** En qué COLUMNA del panel se pinta el pedido.
 *
 *  Igual que `faseDePedido` salvo en los parados: esos vuelven a la fase que
 *  tenían cuando Producción los detuvo, contando las OF detenidas que
 *  `ofsQueCuentan` deja fuera. Un pedido que estaba planteándose sigue en
 *  «Planteando», con su «Detenido» al lado (lo pinta PedidoLinea).
 *
 *  Antes salían de las columnas y se resumían en la cabecera: no había nada que
 *  hacer con ellos y ocupaban sitio. El precio era que desaparecían de la vista
 *  de quien los tenía, y volvían semanas después sin que nadie se acordara.
 *  Quedarse donde estaban los mantiene delante, y el aviso de cuántos hay sigue
 *  arriba (ver ZonaPersonal).
 *
 *  `faseDePedido` NO cambia: de ella dependen el permiso para pasar a
 *  Producción, los avisos y `pedidoParado`, y ahí «parado» sigue siendo la
 *  respuesta correcta. */
export function faseDeColumna(p: ConOFs): Fase {
  const fase = faseDePedido(p);
  if (fase !== "parado") return fase;
  return faseDeVarias(p.ofs.filter((o) => o.estado !== "anulada" && !ofDeTaller(o) && !o.pasada));
}

/** Permiso para el paso explícito, compartido por la pantalla y el servidor. */
export function puedePasarAProduccion(p: Pick<Pedido, "ofs" | "situacion">, operarioId: string | null): boolean {
  // Revisar no da derecho a cerrar el trabajo del autor. En pedidos
  // repartidos puede pasarlo cualquiera de sus autores, una vez listo todo.
  // Una OF anulada conserva su autor: también puede liberar ese pedido.
  return p.situacion !== "completado" && pedidoListoParaPasar(p) &&
    operarioId !== null && p.ofs.some((of) => !ofDeTaller(of) && of.autorId === operarioId);
}

/** ¿Está listo el pedido ENTERO? El tablero lo reparte por autor, pero
 *  Producción recibe el pedido completo: no basta con terminar mi parte. */
export function pedidoListoParaPasar(p: ConOFs): boolean {
  // Sin OF que cuente el `every` da true, y es lo correcto: no queda nada
  // pendiente en OT. Antes se exigía que hubiera al menos una, y eso dejaba
  // atrapado al pedido cuyo trabajo está todo detenido — el botón apagado sin
  // más, sin nada que se pudiera hacer para encenderlo, porque liberar una OF
  // detenida no está en nuestra mano. Pasarlo es justo lo que hay que poder
  // hacer: OT dice "por mí, hecho", y deja de ocupar sitio.
  //
  // Un pedido sin OF ninguna sí sigue sin poder pasarse: ahí no es que no quede
  // trabajo, es que todavía no se sabe cuál es.
  //
  // Y tampoco los PARADOS. Pasarlos los sacaría del tablero para siempre, y
  // esos vuelven: en cuanto Producción los libera hay que replantearlos. Se
  // quedan en su cajón hasta que RPS diga otra cosa (o hasta que los cancelen,
  // y entonces desaparecen solos de la vista).
  if (p.ofs.length === 0) return false;
  const cuentan = ofsQueCuentan(p);
  // Ojo con el orden: mientras QUEDE trabajo de OT, una detenida al lado no
  // estorba — es el caso AR.26.03626, con su toldo aprobado y tres detenidas
  // que no están en nuestra mano. Solo cuando no queda nada hay que mirar por
  // qué: si es por detenidas, el pedido está parado y no se suelta.
  if (cuentan.length === 0) return !p.ofs.some(hayQueEsperarAProduccion);
  return cuentan.every((o) => o.estado === "aprobada");
}

/** Quién tiene todavía trabajo en este pedido, para poder decir a quién se
 *  espera en vez de un botón apagado sin explicación. */
export function autoresQueFaltan(p: ConOFs): Array<{ autorId: string | null; n: number }> {
  const cuenta = new Map<string | null, number>();
  // Las mismas que deciden si el pedido está listo (`ofsQueCuentan`): si no, el
  // aviso decía "falta sin asignar (3 OF)" señalando OF detenidas o de taller,
  // que no espera nadie.
  for (const of of ofsQueCuentan(p)) {
    if (of.estado === "aprobada") continue;
    cuenta.set(of.autorId, (cuenta.get(of.autorId) ?? 0) + 1);
  }
  return [...cuenta].map(([autorId, n]) => ({ autorId, n }));
}

export interface GrupoFase<T> extends FaseMeta {
  items: T[];
}

/** Los pedidos repartidos por fase, TODAS las fases y en el orden de la
 *  sección. Sin sección, el orden de siempre.
 *
 *  El orden es lo ÚNICO que cambia entre secciones: en qué fase cae cada
 *  pedido lo decide `faseDePedido` y eso no se toca. */
export function agruparPorFase<T extends ConOFs>(
  pedidos: readonly T[],
  seccion?: Seccion,
): GrupoFase<T>[] {
  // Por COLUMNA, no por fase a secas: los parados vuelven a la suya en vez de
  // salirse del panel (ver `faseDeColumna`). El grupo «parado» queda vacío a
  // propósito y quien quiera contarlos usa `pedidoParado`.
  //
  // Y dentro de cada fase, POR FECHA PLANIFICADA: es el día en que el trabajo
  // debería estar hecho y el orden en que se coge (el mismo criterio con el
  // que abre Pendientes). Llegaban en el orden en que el tablero los hubiera
  // recorrido, así que el que corría prisa podía estar el último.
  return fasesEnOrden(seccion).map((meta) => ({
    ...meta,
    items: pedidos.filter((p) => columnaEn(p, seccion) === meta.id).sort(porPlanificada),
  }));
}

/** La columna en la que se pinta el pedido EN ESTA SECCIÓN.
 *
 *  Igual que `faseDeColumna` salvo en las secciones sin revisión: allí no
 *  existen las columnas «devuelta» y «esperandoRevision», pero un pedido puede
 *  seguir teniendo OF en esos estados (filas viejas del overlay de cuando el
 *  equipo trabajaba en Diseño, o las acciones genéricas del Drawer). Sin
 *  columna, el pedido no casaría con ninguna y desaparecería del tablero en
 *  silencio, que es justo lo que no puede pasar. Es trabajo en marcha y nadie
 *  lo revisa en esa sección, así que va a «planteando» (allí, «Imprimiendo»).
 *
 *  Se resuelve aquí y NO en `faseDePedido`/`faseDeColumna`: de ellas
 *  dependen permisos y avisos, y esos no deben cambiar por la sección. */
function columnaEn(p: ConOFs, seccion?: Seccion): Fase {
  const fase = faseDeColumna(p);
  return seccion?.sinRevision && FASES_DE_REVISION.has(fase) ? "planteando" : fase;
}

/** Primero los urgentes (prioridad 3, luego 2, luego 1) y, dentro de cada
 *  prioridad, lo planificado para antes; los que no tienen fecha, al final (no
 *  son urgentes por no tenerla). A igualdad de día, por código, que es fijo:
 *  sin desempate, dos pedidos del mismo día podían bailar de sitio entre un
 *  refresco y otro.
 *
 *  La prioridad delante desde el 20/10/2026, en todas las vistas: un urgente
 *  planificado para pasado mañana se coge antes que un normal de hoy. */
function porPlanificada<T extends ConOFs>(a: T, b: T): number {
  const pa = prioridadDe(a);
  const pb = prioridadDe(b);
  if (pa !== pb) return pb - pa;
  const fa = fechaDe(a);
  const fb = fechaDe(b);
  if (fa !== fb) return fa < fb ? -1 : 1;
  return codigoDe(a).localeCompare(codigoDe(b));
}

/** La fecha planificada del pedido de un facet, si lo que se agrupa son
 *  facets. `agruparPorFase` es genérica —lo único que exige es tener OF— así
 *  que el pedido puede no venir: sin él, al final. */
function fechaDe(x: ConOFs): string {
  const p = (x as { pedido?: { fechaPlanificacion?: string | null } }).pedido;
  return p?.fechaPlanificacion || "9999-99-99";
}

/** La prioridad del pedido del facet; sin pedido, la más baja. */
function prioridadDe(x: ConOFs): number {
  return (x as { pedido?: { prioridad?: number } }).pedido?.prioridad ?? 0;
}

function codigoDe(x: ConOFs): string {
  return (x as { pedido?: { codigo?: string } }).pedido?.codigo ?? "";
}

/** Las fases a las que no se llega sin revisión. */
export const FASES_DE_REVISION: ReadonlySet<Fase> = new Set(["devuelta", "esperandoRevision"]);

/** Cómo se llama esta fase en esta sección. Sin sección, como en FASES. */
export function etiquetaFase(fase: Fase, seccion?: Seccion): string {
  return seccion?.etiquetasFase?.[fase] ?? FASES.find((f) => f.id === fase)!.label;
}

/** Las fases en el orden que pida la sección.
 *
 *  Se parte SIEMPRE de `FASES` y se reordena: así una fase nueva aparece
 *  aunque una sección se olvide de meterla en su lista, en vez de desaparecer
 *  del panel en silencio. Lo que la lista de la sección decide es el orden de
 *  las que nombra; lo que no nombre se va detrás, como esté en FASES. */
function fasesEnOrden(seccion?: Seccion): readonly FaseMeta[] {
  // Sin revisión, sus dos fases no son columnas vacías: no existen. Se quitan
  // aquí, y no en la lista de la sección, porque `ordenFases` manda lo que no
  // nombre al final en vez de esconderlo (ver más abajo).
  const base = seccion?.sinRevision ? FASES.filter((f) => !FASES_DE_REVISION.has(f.id)) : FASES;
  const orden = seccion?.ordenFases;
  let ordenadas: readonly FaseMeta[] = base;
  if (orden) {
    const puesto = new Map(orden.map((id, i) => [id, i]));
    ordenadas = [...base].sort(
      (a, b) => (puesto.get(a.id) ?? FASES.length) - (puesto.get(b.id) ?? FASES.length),
    );
  }
  return seccion?.etiquetasFase
    ? ordenadas.map((f) => ({ ...f, label: etiquetaFase(f.id, seccion) }))
    : ordenadas;
}

/** Recorta a `tope` elementos y dice cuántos se quedan fuera. Es lo que hace
 *  que la zona personal mida lo mismo con 5 pedidos que con 40. */
export function conTope<T>(items: readonly T[], tope: number): { visibles: T[]; resto: number } {
  return {
    visibles: items.slice(0, tope),
    resto: Math.max(0, items.length - tope),
  };
}

/** Por qué no se puede tocar el pedido de un compañero: el candado del panel
 *  de solo consulta necesita un motivo, no una acción (el arrastre para
 *  quitárselo a otro se eliminó; ver PanelCompanero).
 *
 *  No repite el tiempo: ya sale a la izquierda de la propia fila, y decir
 *  "1 OF · 17m … 17m fichados" obliga a leer dos veces lo mismo. */
export function motivoBloqueo(p: ConOFs): string {
  if (p.ofs.some((o) => o.fichandoRol)) return "fichando";
  const minutos = p.ofs.reduce((n, o) => n + o.tiempoPlanteoMin + o.tiempoRevisionMin, 0);
  if (minutos > 0) return "empezado";
  if (p.ofs.some((o) => o.revisorId)) return "con revisor";
  return "no disponible";
}

/** ¿Hay que avisar de que a este pedido le apareció trabajo nuevo?
 *
 *  El aviso —el chip de la tarjeta, la línea de la Lista y el de la campana—
 *  contesta a UNA pregunta: por qué ha vuelto al tablero un pedido que ya se
 *  dio por cerrado. En cuanto alguien coge la OF, la pregunta está contestada
 *  y el aviso sobra; antes se quedaba puesto hasta que la OF se aprobaba, o
 *  sea días, y acababa siendo parte del decorado.
 *
 *  NO decide si el pedido se ve: de eso se encarga `reabiertoPor` en el
 *  overlay, y el pedido tiene que seguir en el tablero mientras le quede
 *  trabajo. Si fueran la misma cosa, coger la OF haría desaparecer el pedido a
 *  media faena, que es justo lo contrario de lo que hace falta. */
export function avisaDeOFNueva(p: ConOFs & { reabiertoPor?: string[] }): boolean {
  const nuevas = p.reabiertoPor ?? [];
  // Una OF ya APROBADA no es trabajo que aparece sin dueño: no hay nada que
  // coger. Pasa al volver a plantear un pedido del Historial, que devuelve al
  // panel el pedido entero —las OF que se reabren y también las que se quedan
  // aprobadas, para que se vea completo— y esas últimas llegan sin autor si
  // nunca pasaron por CoordinaOT. Sin esto, recuperar un pedido encendía la
  // campana por una OF que no hay que plantear.
  return p.ofs.some((of) => nuevas.includes(of.id) && of.autorId === null && of.estado !== "aprobada");
}

/** Las OF que llegaron a un pedido del panel DESPUÉS de que alguien lo cogiera
 *  y siguen sin autor (ver `Pedido.ofsLlegadas`), con quién lleva el resto.
 *
 *  Caso AR.26.06003 (15/12/2026): Tamara cogió el pedido cuando su pantalla
 *  solo tenía una OF; la segunda llegó al rato y salió en «Sin asignar» como
 *  un pedido libre, y la cogió Jaime. No se impide —la puede coger
 *  cualquiera—, solo se avisa. En cuanto alguien la coge, deja de salir:
 *  el autor se mira aquí y no solo en el servidor, para que el aviso se
 *  apague al momento y no al siguiente sondeo. */
export function ofsLlegadasSinDueno(
  p: ConOFs & { ofsLlegadas?: string[] },
): { ofs: OF[]; duenos: string[] } {
  const llegadas = p.ofsLlegadas ?? [];
  if (llegadas.length === 0) return { ofs: [], duenos: [] };
  const ofs = p.ofs.filter((of) => llegadas.includes(of.id) && of.autorId === null && of.estado !== "aprobada");
  const duenos = [
    ...new Set(
      p.ofs.filter((of) => of.estado !== "anulada" && of.autorId !== null).map((of) => of.autorId as string),
    ),
  ];
  return duenos.length > 0 ? { ofs, duenos } : { ofs: [], duenos: [] };
}

/** La fase del pedido en una palabra, con su color de columna, para ponerla
 *  junto al código en las listas (Pendientes del equipo y «En curso» de la
 *  consulta, Iván 13/10/2026).
 *
 *  `invitado`: quien mira sin entrar no ve devoluciones —«A corregir» sale
 *  como «Planteando»—. Sin autor no es «sin empezar», es que nadie lo ha
 *  cogido todavía. */
export function faseEnUnaPalabra(
  p: Pedido,
  { invitado = false, seccion }: { invitado?: boolean; seccion?: Seccion } = {},
): { texto: string; color: string; tinta: string; clave: Fase } {
  const fase = faseDePedido(p);
  // `clave`: la fase de verdad, para quien necesite saber a quién le toca
  // (la fila de Pendientes colorea solo a esa persona) sin leer el texto.
  const color = (f: Fase) => {
    const meta = FASES.find((x) => x.id === f)!;
    return { color: meta.color, tinta: meta.tinta, clave: fase };
  };
  switch (fase) {
    case "sinEmpezar":
      return { texto: p.ofs.some((o) => o.autorId) ? "Sin empezar" : "Sin asignar", ...color(fase) };
    case "devuelta":
      return invitado
        ? { texto: "Planteando", ...color("planteando") }
        : { texto: "A corregir", ...color(fase) };
    case "planteando":
      return { texto: etiquetaFase("planteando", seccion), ...color(fase) };
    case "esperandoRevision":
      // La fase junta las que esperan revisor y las que ya se están
      // revisando: «Revisando» solo si alguien ha empezado (Iván, 14/10/2026:
      // salía «Revisando» con todas por revisar).
      return {
        texto: p.ofs.some((o) => o.estado === "en_revision") ? "Revisando" : "Por revisar",
        ...color(fase),
      };
    case "listoParaPasar":
      return { texto: invitado ? "Listo" : etiquetaFase("listoParaPasar", seccion), ...color(fase) };
    case "parado":
      return { texto: "Detenido", ...color(fase) };
  }
}

/** La consulta «En curso» agrupada por cómo va cada pedido (Iván, 14/10/2026:
 *  «sin empezar, planteándose, a espera de revisión y listos»). Para quien
 *  mira desde fuera: las devoluciones van con lo que se está planteando, como
 *  en `faseEnUnaPalabra`. Solo los grupos con algo, en el orden del recorrido;
 *  dentro de cada uno, el orden lo pone la lista. */
export function gruposEnCurso(
  pedidos: Pedido[],
  seccion?: Seccion,
): { id: Fase; titulo: string; color: string; pedidos: Pedido[] }[] {
  const orden: Fase[] = ["sinEmpezar", "planteando", "esperandoRevision", "listoParaPasar", "parado"];
  const titulos: Record<Fase, string> = {
    sinEmpezar: "Sin empezar",
    devuelta: etiquetaFase("planteando", seccion),
    planteando: etiquetaFase("planteando", seccion),
    esperandoRevision: "Esperando revisión",
    listoParaPasar: seccion?.etiquetasFase?.listoParaPasar ?? "Listos para pasar",
    parado: "Detenidos",
  };
  const por = new Map<Fase, Pedido[]>();
  for (const p of pedidos) {
    const f = faseDePedido(p);
    const g = f === "devuelta" ? "planteando" : f;
    por.set(g, [...(por.get(g) ?? []), p]);
  }
  return orden
    .filter((f) => por.has(f))
    .map((f) => ({ id: f, titulo: titulos[f], color: FASES.find((x) => x.id === f)!.color, pedidos: por.get(f)! }));
}

/** Las OF del pedido sin tarea de la sección que se enseñan plegadas en la
 *  ficha (ver `OFFuera`), sin las que ya son OF de verdad. Si a una le ponen
 *  una tarea de la sección pasa a la vista de RPS y deja de venir como
 *  «fuera»; mientras el dato no se refresca podría venir en los dos sitios, y
 *  entonces manda la OF de verdad: no puede salir dos veces. */
export function ofsFueraVisibles(p: Pick<Pedido, "ofs" | "ofsFuera">): OFFuera[] {
  const normales = new Set(p.ofs.map((o) => o.codigo));
  return (p.ofsFuera ?? []).filter((f) => !normales.has(f.codigo));
}
