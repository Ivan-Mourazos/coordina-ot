import type { Fase } from "./fases-tablero";

// ─── Las tres secciones que usan CoordinaOT ───────────────────────────────────
// La web nació para Oficina Técnica. Diseño Gráfico e Impresión Digital
// hacen lo mismo con otro trabajo, y en RPS la única diferencia es el CENTRO
// DE TRABAJO al que cuelga la tarea:
//
//   Oficina Técnica   →  A-OTEC / OTEC-A
//   Diseño Gráfico    →  A-DGRA / DGRA-A
//   Impresión Digital →  IMDI-A (impresora), P-HPLA (HP Latex), P-PCMU (troquel)
//
// Impresión no tiene vista en RPS y lee solo de OLANET.
//
// Tan igual es que `TGM_PENDIENTE_DISENHO` y `TGM_PENDIENTE_OT` son la MISMA
// vista con esa línea cambiada: mismas 15 columnas, mismo cálculo. Por eso
// añadir una sección no es una web nueva, es leer de otro sitio.
//
// TODO LO QUE DISTINGUE A UNA SECCIÓN DE OTRA VIVE AQUÍ. Antes esos literales
// estaban repartidos —`a-otec` clavado cinco veces en historial-db, "OTEC" en
// fase-pendiente, A-OTEC en bonos—, y con varias secciones eso son decenas de
// sitios que se desincronizan a la primera. Quien añada otra sección debería
// tener que tocar solo este fichero.
//
// NO ES UN PERMISO. Nadie deja de ver nada por esto: la sección dice de qué
// lista de trabajo se parte, no quién puede entrar. El modelo sin login del
// proyecto no cambia.

/** Las secciones que hay. El id se guarda en la BD y en la URL: NO se renombra. */
export type SeccionId = "ot" | "diseno" | "impresion";

/** Las siglas del logo según dónde estás (Iván, 14/10/2026: la web se llama
 *  «Coordina» y el logo dice de qué oficina es la pantalla). OP es la vista de
 *  Dirección (Carlos, Esteban): sale con la vista de solo lectura del tablero. */
export type SiglasLogo = "OT" | "DG" | "ID" | "OP" | "PR";

export interface Seccion {
  id: SeccionId;
  /** Cómo se llama en pantalla. */
  nombre: string;
  /** Cómo se la llama cuando no hay sitio: la cabecera de Herramientas, el
   *  selector estrecho, los centros del Historial. Era un literal en tres
   *  sitios y con la tercera sección se desincronizaba. */
  nombreCorto: string;
  /** Las del logo («Coordina OT», «Coordina DG»…). */
  siglas: SiglasLogo;
  /** La vista de RPS con su trabajo pendiente. Ausente solo si la fuente es
   *  OLANET y RPS no tiene vista para ella (Impresión Digital): entonces la
   *  lista es OLANET y nada más. */
  vista?: string;
  /** Los códigos de `CPRMOResourceMachine` que son suyos. En minúsculas: así
   *  se comparan en las consultas, y SQL Server no distingue mayúsculas. */
  recursos: readonly string[];
  /** De `recursos`, los que cuentan TIEMPO pero no son trabajo del tablero.
   *  Ausente = ninguno: todo lo de la sección sale en su tablero.
   *
   *  Diseño Gráfico y el plóter de corte (P-PCUS): el corte es suyo y sus
   *  minutos se les cuentan a ellos, pero se ficha en la propia máquina, así
   *  que en la web no lo van a fichar nunca. Lo dijeron el 23/09/2026, después
   *  de que Carrón fichara el diseño de 0232394 en el corte: con ver el tiempo
   *  les basta, y la tarea en el tablero solo servía para equivocarse. */
  recursosSoloTiempo?: readonly string[];
  /** La máquina con la que se escriben sus bonos en OLANET. */
  maquina: string;
  /** De dónde sale su lista de trabajo pendiente.
   *
   *  `vista`  → la vista de RPS (`TGM_PENDIENTE_*`).
   *  `olanet` → las fases vivas de `scg_Fases`, completadas con lo que la
   *             vista tenga y OLANET todavía no.
   *
   *  No es un detalle de implementación, es una diferencia real entre las dos
   *  secciones. Las vistas filtran por `PercentProgress < 100`, y ese número no
   *  mide avance: cada imputación entra con 100, así que una tarea vale 0 hasta
   *  que alguien ficha el primer minuto y 100 desde ese momento (medido el
   *  2026-09-02: en A-DGRA, 1.710 tareas al 100 % todas con imputación y 52 por
   *  debajo todas sin ninguna; en OTEC igual).
   *
   *  En Oficina Técnica eso coincide con "ya está planteada y pasada a
   *  Producción", así que se nota como acierto y la vista se queda. En Diseño
   *  Gráfico no: un trabajo a medias desaparecía del tablero, y lo que un
   *  cierre masivo de RPS daba por acabado no volvía nunca. */
  fuente: "vista" | "olanet";
  /** Todavía no está lista para usarse: se anuncia, pero no enseña trabajo.
   *
   *  Una sección a medias es peor que una sección que no está. Si el tablero
   *  enseña pedidos que no son los que hay que hacer, el equipo aprende a no
   *  fiarse de la lista, y eso no se arregla luego con un despliegue. Mientras
   *  se termina, la web dice que viene y no enseña nada: ni tablero, ni lista,
   *  ni métricas, ni consultas a la BD.
   *
   *  HOY NO LA LLEVA NINGUNA. La llevó Diseño Gráfico desde el 02/09/2026
   *  hasta que su lista se comprobó contra las dos bases (ver ahí abajo), y se
   *  deja puesta para la siguiente sección que entre: ponerla es una línea, y
   *  detrás ya están el aviso en pantalla y el corte de las consultas. */
  enObras?: boolean;
  /** Los trozos que llevan en el nombre sus centros en `scg_Fases`.
   *
   *  Se buscan TROZOS y no el nombre entero porque en esa columna hay erratas
   *  reales (`A-OTECP`, `24A-OTEC`) y urgencias con prefijo (`U-A-DGRA`):
   *  buscar "OTEC" las recoge todas, y ninguna otra sección de la casa lo
   *  lleva. Lo mismo vale para "DGRA".
   *
   *  Es una LISTA y no un trozo porque una sección puede trabajar en centros
   *  que no comparten nombre: Diseño Gráfico usa su mesa (A-DGRA) y además los
   *  plóters de corte (P-PCUS, P-PCMU), que no llevan "DGRA" por ningún lado.
   *  Con un solo trozo, el corte de vinilo no aparecía en su tablero. */
  marcasEnFases: readonly string[];
  /** En qué orden se pintan las columnas del panel. Ausente = el de siempre
   *  (ver FASES en lib/fases-tablero.ts).
   *
   *  Es de PRESENTACIÓN: no cambia en qué fase está un pedido, solo cuál se
   *  enseña antes. Diseño Gráfico quiere delante lo que puede cerrar hoy y al
   *  final lo que está esperando por otro, que es justo al revés que aquí.
   *
   *  Va aquí y no como un condicional dentro del panel porque no lo ordena un
   *  sitio: lo ordenan cuatro (el panel, la tarjeta de cada compañero, su panel
   *  de consulta y el desplegable de "ver todos"). Con un `if` en uno solo, el
   *  mismo trabajo saldría en dos órdenes distintos según dónde se mire. */
  ordenFases?: readonly Fase[];
  /** Las acciones de estado se hacen sobre el PEDIDO entero, no OF por OF.
   *  Ausente = como siempre, cada OF con las suyas.
   *
   *  En Oficina Técnica un pedido se reparte entre varios y cada uno manda lo
   *  suyo cuando lo acaba, así que la OF es la unidad correcta. En Diseño
   *  Gráfico no se reparte nada: una persona hace el pedido entero y lo pasa de
   *  golpe, y si otro tiene que meter mano se lo pasa cuando termina. Mandarlo
   *  OF por OF es repetir cinco veces un gesto que debería ser uno.
   *
   *  NO afecta a fichar ni a anular, y las dos excepciones son a propósito:
   *  fichar es lo único que de verdad se hace sobre una OF suelta —arrancar el
   *  reloj en lo que estás tocando ahora—, y anular no es el paso siguiente del
   *  trabajo sino "esto no debería estar aquí". Las tareas que RPS duplica
   *  cambiando solo el cero de delante (la 2 y la 02) salieron en 37 pedidos y
   *  Diseño es la sección más afectada: con anular a nivel de pedido habría que
   *  cargarse los trabajos buenos para tirar el malo. */
  revisionPorPedido?: boolean;
  /** La barra de filtros se queda en buscador y «Solo atrasados».
   *
   *  Lo pidió Carrón el 11/09/2026: en Diseño Gráfico no reparten trabajo entre
   *  varios ni por familia —lo lleva una persona de punta a punta—, así que
   *  Familia, Prioridad, «Tu trabajo» y las fechas eran controles que nadie
   *  tocaba ocupando la fila entera. Buscar un pedido y ver lo que va tarde es
   *  todo lo que usan. */
  barraSimple?: boolean;
  /** El trabajo de la casa es trabajo del tablero, no una categoría aparte.
   *
   *  En Oficina Técnica un proyecto interno no tiene parte que plantear y vive
   *  en la Lista. En Diseño Gráfico es trabajo suyo de pleno derecho (rótulos,
   *  muestras, cosas de la propia empresa) y tiene que repartirse y pasarse
   *  como cualquier pedido: fuera del tablero, no lo veían. */
  internosComoTrabajo?: boolean;
  /** Nadie revisa este trabajo: se hace y se pasa.
   *
   *  Impresión Digital (Iván, 13/10/2026): lo impreso no lo repasa otra
   *  persona. El tablero no enseña «A corregir» ni «Esperando revisión» —con
   *  este flujo nunca se llega a ellas— y la ficha del pedido ofrece «Impreso»,
   *  que aprueba sus OF y lo pasa a Producción de una vez. */
  sinRevision?: boolean;
  /** Cómo se dice «está hecho» donde nadie revisa (`sinRevision`).
   *
   *  `pedido` es el botón que aprueba lo que queda y pasa el pedido a
   *  Producción de una vez («Impreso» en Impresión). Con `of`, cada OF lleva
   *  además el suyo, y el del pedido baja al pie de la ficha, donde está
   *  «Pasar a Producción»: así lo pidió Diseño (Iván, 26/10/2026). Sin esta
   *  propiedad, «Impreso» en el bloque del pedido, como hasta ahora. */
  finalizar?: { pedido: string; of?: string; confirmar: string };
  /** Cómo se llaman las columnas en esta sección, si no es como en OT. Es de
   *  PRESENTACIÓN, como `ordenFases`: la fase en que cae un pedido no cambia. */
  etiquetasFase?: Partial<Record<Fase, string>>;
}

export const SECCIONES: Readonly<Record<SeccionId, Seccion>> = {
  ot: {
    id: "ot",
    nombre: "Oficina Técnica",
    nombreCorto: "OT",
    siglas: "OT",
    vista: "TGM_PENDIENTE_OT",
    fuente: "vista",
    recursos: ["a-otec", "otec-a"],
    // Confirmado por IT el 2026-08-04: A-OTEC es la nuestra; A-OTECP es una
    // máquina de OT en planta, para la fábrica.
    maquina: "A-OTEC",
    marcasEnFases: ["OTEC"],
  },
  diseno: {
    id: "diseno",
    nombre: "Diseño Gráfico",
    nombreCorto: "Diseño",
    siglas: "DG",
    vista: "TGM_PENDIENTE_DISENHO",
    // ABIERTA el 08/09/2026. Estuvo anunciada y sin enseñar trabajo desde el
    // 02/09 porque su lista no era de fiar. Comprobado contra RPS y OLANET a la
    // vez, con la fuente de fases vivas puesta: de las 48 filas que da el
    // tablero, las 48 son tareas de A-DGRA y las 48 cuelgan de una OF que
    // admite imputaciones; ninguna clave sale duplicada por la trampa del cero
    // delante (tarea 2 y tarea 02); y 11 son trabajo que la vista escondía.
    //
    // Lo que NO tapa: dos fases que OLANET da por vivas (0229965/03 y
    // 0230576/06) no existen como tarea en RPS, y sin tarea no hay pedido,
    // cliente ni fecha que enseñar, así que se caen de la lista en silencio.
    fuente: "olanet",
    // El plóter de corte va aquí ADEMÁS de en `marcasEnFases`: esta lista es
    // la que decide de quién es el tiempo, y sin él las horas del corte se
    // contaban a Taller —lo que no está en ninguna lista cae ahí—.
    //
    // SOLO `P-PCUS`, y no el otro plóter. Medido el 17/09/2026 sobre las
    // imputaciones desde enero de 2025: en P-PCUS, Smith echa 2.580 fichajes y
    // Carrón 534, contra 5 de Manuel; en P-PCMU es al revés, 38 de Manuel
    // contra 5 de Smith y ninguno de Carrón. P-PCMU es de Impresión Digital.
    recursos: ["a-dgra", "dgra-a", "p-pcus"],
    // Pero el corte NO sale en el tablero: se ficha en la máquina. Ver
    // `recursosSoloTiempo`.
    recursosSoloTiempo: ["p-pcus"],
    maquina: "A-DGRA",
    // Solo la mesa de diseño. El plóter de corte estuvo aquí del 17/09 al
    // 23/09/2026 ("P-PCUS"), para que los pedidos donde solo quedaba cortar
    // salieran en su tablero; no lo quieren, porque el corte se ficha en la
    // máquina (ver `recursosSoloTiempo`). Sin él, la web tampoco cierra esas
    // fases al pasar un pedido: las cierra quien corta.
    marcasEnFases: ["DGRA"],
    // Las seis, en el orden en que las quieren ver. Se escriben TODAS y no
    // solo las dos que se mueven: una lista parcial invita a que la siguiente
    // fase que se añada se quede fuera sin que nadie lo note, y una fase fuera
    // de esta lista es una columna que desaparece del panel.
    ordenFases: [
      "devuelta",
      "sinEmpezar",
      "planteando",
      "listoParaPasar",
      "esperandoRevision",
      "parado",
    ],
    revisionPorPedido: true,
    barraSimple: true,
    internosComoTrabajo: true,
    // Sin revisión desde el 26/10/2026 (Iván): en Diseño no revisa nadie. Se
    // ficha como siempre y cada OF se finaliza en su tarjeta, o el pedido
    // entero con «Finalizar todo», que lo pasa a Producción. Las columnas de
    // revisión desaparecen (ver `fasesEnOrden`) y lo que quedara en ellas
    // cae en «Planteando», desde donde se finaliza.
    sinRevision: true,
    finalizar: {
      pedido: "Finalizar todo",
      of: "Finalizar",
      confirmar:
        "El pedido queda terminado y pasa a Producción: sale del tablero y sus fases se cierran en OLANET. Si falta algo por hacer, no lo pulses.",
    },
  },
  impresion: {
    id: "impresion",
    nombre: "Impresión Digital",
    nombreCorto: "Impresión",
    siglas: "ID",
    // Como Diseño: OLANET manda y la vista solo completa lo recién lanzado
    // que OLANET aún no tenga. La vista la hizo IT el 14/10/2026 (copia de la
    // de OT con IMDI-A, U-P-IMDI, P-HPLA, P-IDUV y P-JETI); hasta entonces la
    // lista era solo OLANET.
    vista: "TGM_PENDIENTE_IMPRESION",
    fuente: "olanet",
    // Las tres máquinas de Manuel (medido en RPS: ~720 h desde 2025 entre
    // IMDI-A y P-HPLA). P-PCMU es el plóter de troquelar vinilo: 38 fichajes
    // de Manuel contra 5 de Smith (17/09/2026).
    // P-IDUV (impresora UV) y P-JETI (plóter Jeti) los añadió IT a la vista y
    // son de Impresión (Iván, 14/10/2026). A-JETI es la misma Jeti con su
    // nombre de antes (IT, 14/10): fichada de 2009 a 2020 y nada desde
    // entonces. No entra a propósito: movería once años de Historial de Taller
    // a Impresión, con 6.393 tareas de EMBALAJE que colgaban de ella.
    recursos: ["imdi-a", "u-p-imdi", "p-hpla", "p-iduv", "p-jeti", "p-pcmu"],
    // Troquelar se ficha en la máquina, como el corte de Diseño (P-PCUS): el
    // tiempo es de Impresión pero la tarea no sale en su tablero.
    recursosSoloTiempo: ["p-pcmu"],
    maquina: "IMDI-A",
    // IMDI-A sale en OLANET como «U-P-IMDI» (13/10/2026: 33 fases vivas así y
    // ninguna como «IMDI-A»). "IMDI" recoge las dos. El plóter va entero,
    // con su «P-», por lo mismo que en Diseño: deja fuera los A-… del taller.
    marcasEnFases: ["IMDI", "P-HPLA", "P-IDUV", "P-JETI"],
    ordenFases: ["sinEmpezar", "planteando", "listoParaPasar", "parado"],
    etiquetasFase: { planteando: "Imprimiendo", listoParaPasar: "Impreso, sin pasar" },
    // Las dos a la vez: nadie revisa, y el bloque del pedido es donde vive
    // «Impreso», que aprueba y pasa todas sus OF de un golpe.
    revisionPorPedido: true,
    barraSimple: true,
    internosComoTrabajo: true,
    sinRevision: true,
    finalizar: {
      pedido: "Impreso",
      confirmar:
        "El pedido queda impreso y pasa a Producción: sale del tablero y sus fases se cierran en OLANET. Si falta algo por imprimir, no lo pulses.",
    },
  },
};

/** La sección de siempre. Es la de quien no diga otra cosa: la web era solo de
 *  OT hasta que entró diseño, y todo lo guardado sin sección es suyo. */
export const SECCION_POR_DEFECTO: SeccionId = "ot";

export function esSeccionId(v: unknown): v is SeccionId {
  return typeof v === "string" && Object.hasOwn(SECCIONES, v);
}

/** De qué sección es una tarea según su recurso de RPS (`tarea_maquina`), o
 *  null si el recurso no es de ninguna (taller, o vacío).
 *
 *  A diferencia de `seccionDe`, aquí NO se cae a OT: quien pregunta necesita
 *  distinguir "es de OT" de "no lo sé", y confundirlos haría pasar por trabajo
 *  de Oficina Técnica cualquier tarea sin recurso conocido. RPS guarda el
 *  código en mayúsculas y `recursos` va en minúsculas, así que se compara sin
 *  distinguirlas. */
export function seccionDeRecurso(recurso: string | null | undefined): SeccionId | null {
  const r = (recurso ?? "").trim().toLowerCase();
  if (!r) return null;
  return Object.values(SECCIONES).find((s) => s.recursos.includes(r))?.id ?? null;
}

/** Los recursos de RPS que son GRUPOS, con la máquina en la que se ficha.
 *
 *  Una tarea puede planificarse contra un grupo (OTEC-A), pero el fichaje va
 *  siempre a una máquina: con el grupo en el bono, la exportación a RPS no lo
 *  encuentra y los indicadores por máquina no cuadran (David, IT, 30/10/2026).
 *  Los grupos están en la vista `_vEQUIV_GRUPOS_MAQUINAS`.
 *
 *  IMDI-A no está: es un grupo, pero de máquinas físicas, y nunca se ficha en
 *  Coordina (David, 30/10/2026). */
const MAQUINA_DE_GRUPO: Readonly<Record<string, string>> = {
  "otec-a": "A-OTEC",
  "dgra-a": "A-DGRA",
};

/** La máquina que va en el bono para el recurso de una tarea. Los recursos en
 *  crudo siguen en `tarea_maquina`, que es la que decide la sección. */
export function maquinaDeFichaje(recurso: string): string {
  return MAQUINA_DE_GRUPO[recurso.trim().toLowerCase()] ?? recurso.trim();
}

/** Con qué nombres puede estar en `sch_RPS_bonos` lo fichado en una máquina.
 *  Del 17/09 al 30/10/2026 se escribió el grupo: esos bonos hay que seguir
 *  reconociéndolos, o su tiempo se contaría dos veces, aquí y en RPS. */
export function nombresDeMaquinaEnBonos(maquina: string): string[] {
  const grupos = Object.keys(MAQUINA_DE_GRUPO)
    .filter((g) => MAQUINA_DE_GRUPO[g] === maquina)
    .map((g) => g.toUpperCase());
  return [maquina, ...grupos];
}

/** La sección pedida, o la de siempre si no es ninguna conocida.
 *
 *  Nunca lanza: esto llega de la URL y de la BD, y un valor raro no puede
 *  tumbar el tablero. Se cae a OT, que es lo que había antes. */
export function seccionDe(v: unknown): Seccion {
  return SECCIONES[esSeccionId(v) ? v : SECCION_POR_DEFECTO];
}

/** Los recursos de una sección listos para un `IN (…)` de SQL.
 *
 *  Se generan y no se escriben a mano en cada consulta: son literales fijos y
 *  conocidos —salen de esta tabla, nunca de fuera—, así que no hay nada que
 *  parametrizar, pero repetirlos en cinco consultas es lo que los desincroniza.
 *
 *  La comilla se dobla igualmente. No hace falta hoy y no debería hacer falta
 *  nunca; es para que quien añada una sección no tenga que acordarse. */
export function recursosSql(s: Seccion): string {
  return listaSql(s.recursos);
}

/** Los recursos cuyas tareas salen en el TABLERO de la sección: `recursos`
 *  menos los que solo cuentan tiempo (ver `recursosSoloTiempo`). Para las
 *  consultas de trabajo pendiente; el tiempo se sigue sumando con
 *  `recursosSql`. */
export function recursosDeTrabajoSql(s: Seccion): string {
  const fuera = new Set(s.recursosSoloTiempo ?? []);
  return listaSql(s.recursos.filter((r) => !fuera.has(r)));
}

function listaSql(recursos: readonly string[]): string {
  return recursos.map((r) => `'${r.replace(/'/g, "''")}'`).join(",");
}

/** ¿Esta fase es de esta sección? Mira el nombre del centro, que es lo único
 *  que trae `scg_Fases`. Ver `marcasEnFases` para por qué son trozos. */
export function esFaseDe(maquina: string, s: Seccion): boolean {
  const nombre = maquina.toUpperCase();
  return s.marcasEnFases.some((marca) => nombre.includes(marca));
}

/** Los trozos de una sección como condición SQL sobre `MaquinaTeo`, con sus
 *  parámetros ya nombrados.
 *
 *  Un `LIKE` por trozo unidos por OR, y cada uno con SU parámetro: no se
 *  interpola nada en el SQL. Los parámetros los tipa quien ejecuta, y eso NO es
 *  cosmético — un texto sin tipo viaja como `nvarchar` contra una columna
 *  `varchar` y SQL Server tira el índice: medido en OLANET, 5.522 ms contra
 *  8 ms por la misma consulta. */
export function condicionMaquinaSql(s: Seccion, prefijo = "marca"): {
  sql: string;
  params: { nombre: string; valor: string }[];
} {
  const params = s.marcasEnFases.map((marca, i) => ({
    nombre: `${prefijo}${i}`,
    valor: `%${marca}%`,
  }));
  return {
    sql: params.map((p) => `MaquinaTeo LIKE @${p.nombre}`).join(" OR "),
    params,
  };
}

/** ¿Es una fase que gestiona CoordinaOT? O sea, de cualquier sección de la web.
 *
 *  Es la regla de "esto lo puedo cerrar yo": el taller no, porque no es trabajo
 *  nuestro y cerrarlo sería escribir en el sistema de la fábrica sobre algo que
 *  no hemos hecho.
 *
 *  Antes esto era `esFaseDeOT` a secas, y con Diseño Gráfico dentro eso dejaba
 *  a Carrón sin poder cerrar sus propias operaciones: el servidor se las
 *  rechazaba con un 403. */
export function esFaseDeLaWeb(maquina: string): boolean {
  return Object.values(SECCIONES).some((s) => esFaseDe(maquina, s));
}

/** Los recursos de TODAS las secciones que usan CoordinaOT, listos para un
 *  `IN (…)` de SQL.
 *
 *  Es lo que el Historial usa para decidir qué es trabajo de oficina: un pedido
 *  se enseña entero, con las OF de OT y las de Diseño Gráfico, porque el parte
 *  es del pedido y no de un departamento.
 *
 *  LO QUE NO ENTRA ES EL TALLER, y no por capricho: los minutos que se enseñan
 *  salen de sumar las imputaciones de estas tareas, y quitando el filtro se
 *  cuelan corte, soldadura y confección. Medido sobre pedidos reales
 *  (2026-09-01): SA.26.00498 pasa de 14 minutos a 2010, y SA.26.00860 de 4 a
 *  240. Un tiempo de oficina de "5 horas" que en realidad son 14 minutos no es
 *  un dato de más, es un dato falso. */
export function recursosDeLaWebSql(): string {
  return Object.values(SECCIONES).map(recursosSql).join(",");
}
