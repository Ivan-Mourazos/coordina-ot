// ─── Las otras herramientas de Oficina Técnica ───────────────────────────────
// CoordinaOT no es lo único que usa OT: para plantear un toldo, reservar
// material o buscar en Sisgeko hay páginas aparte, y hoy se llega a ellas por
// favoritos del navegador, que cada uno tiene a su manera y nadie comparte con
// el que entra nuevo.
//
// Aquí está el catálogo, en UN sitio. Una herramienta sin `url` es una que
// todavía no está desplegada: sale en la lista, apagada y sin poder pulsarse,
// para que el equipo sepa que viene. En cuanto IT la publique, se le pone la
// dirección aquí y aparece sola — no hay nada más que tocar.
//
// Por qué un fichero y no una variable de entorno: son direcciones internas y
// estables, no secretos, y cambiarlas es tan raro como cambiar el nombre de una
// vista. Un fichero se lee, se comenta y queda en el historial de git; una
// variable de entorno con seis URLs dentro no.
//
// Todas viven en el mismo servidor (192.168.0.90) y se distinguen por puerto;
// CoordinaOT es el 4300. Si algún día se les pone nombre de verdad, se cambia
// aquí y ya está.

export interface Herramienta {
  id: string;
  nombre: string;
  /** Para qué sirve, en una línea. Lo lee quien no la ha usado nunca. */
  descripcion: string;
  /** Dirección completa. Ausente = aún no está desplegada. */
  url?: string;
}

export interface GrupoHerramientas {
  titulo: string;
  items: Herramienta[];
}

export const HERRAMIENTAS: GrupoHerramientas[] = [
  {
    titulo: "Plantear",
    items: [
      {
        // Toldos y remolques en una sola web desde el 02/10/2026 (Iván): la
        // de remolques del 4500 se retira y su puerto redirige aquí. Se llama
        // ACOPLA desde el 26/11/2026; antes, "Planteamientos TGM".
        id: "planteamientos-tgm",
        nombre: "ACOPLA",
        descripcion: "Cálculo, despiece y planteamiento de toldos y remolques.",
        url: "http://192.168.0.90:4400/",
      },
      {
        // "Asignación de Materiales" desde el 26/11/2026: "reservar" era
        // asignar (CPRMOMaterial), y así la llama el equipo.
        id: "reservar-materiales",
        nombre: "Asignación de Materiales",
        descripcion: "Apartar el material de una OF en RPS.",
        url: "http://192.168.0.90:4200/",
      },
    ],
  },
  {
    titulo: "Consultar",
    items: [
      {
        id: "historial-pedidos",
        nombre: "Histórico Remolques y Puertas",
        // No es lo mismo que la pestaña Historial de aquí: esa busca un pedido
        // por su código, su cliente o su fecha. Esta busca por MEDIDAS y
        // características, que es la pregunta de "¿cómo resolvimos uno así?".
        descripcion: "Búsqueda de pedidos ya realizados, por medidas o características.",
        url: "http://192.168.0.90:4100/",
      },
      {
        id: "buscador-sisgeko",
        nombre: "Sisgeko",
        descripcion: "Sistema de gestión de conocimiento de Toldos Gómez.",
        url: "http://192.168.0.90:5000/",
      },
      {
        id: "monitorizacion-tgm",
        nombre: "Monitorización TGM",
        descripcion: "Actividad en tiempo real de instalaciones y comerciales.",
        url: "http://192.168.0.90:4000/",
      },
    ],
  },
];

/** Cuántas están ya publicadas. Con cero, el menú lo dice en vez de enseñar una
 *  lista entera de "pronto" sin explicación. */
export const cuantasDisponibles = (grupos: GrupoHerramientas[] = HERRAMIENTAS): number =>
  grupos.reduce((n, g) => n + g.items.filter((h) => h.url).length, 0);

// ─── Plantear un pedido desde su ficha ───────────────────────────────────────
// Para plantear un toldo o un remolque había que abrir Planteamientos TGM y
// teclear allí el número que se tenía delante. El botón «Plantear» de la ficha
// abre esa web con el pedido ya buscado.

/** Lo que Planteamientos TGM sabe plantear. Las dos de toldo: `TOLDO` es la
 *  familia y `TOLDO NUEVO` la subfamilia con que RPS trae la mayoría. */
const FAMILIAS_PLANTEABLES: ReadonlySet<string> = new Set(["TOLDO", "TOLDO NUEVO", "REMOLQUE"]);

/** La dirección que abre Planteamientos TGM con este pedido cargado, o null si
 *  el pedido no lleva ningún toldo ni remolque (o la web no está publicada).
 *
 *  El número va SIN PUNTOS (`AR2604351`, no `AR.26.04351`): es como aquella
 *  web nombra los archivos que genera. Qué pantalla abre —toldos o remolques—
 *  lo decide ella al buscarlo. */
export function enlacePlantear(codigo: string, familias: readonly string[]): string | null {
  if (!familias.some((f) => FAMILIAS_PLANTEABLES.has(f))) return null;
  return urlPlanteamientos(codigo);
}

function urlPlanteamientos(codigo: string): string | null {
  const base = HERRAMIENTAS.flatMap((g) => g.items).find((h) => h.id === "planteamientos-tgm")?.url;
  if (!base) return null;
  return `${base}?pedido=${encodeURIComponent(codigo.replace(/[.\s]/g, ""))}`;
}

// ─── Puertas de lona (22/10/2026) ────────────────────────────────────────────
// Planteamientos TGM plantea ya las puertas de lona: enrollable, plegable
// (apilable) y autorreparable. Pero la familia PUERTA de aquí es más ancha —se
// lleva también seccionales y muelles de carga (ver rps.ts)— y los TRAMOS de
// plegable aquella web los avisa sin convertirlos. Por eso la puerta no entra
// en FAMILIAS_PLANTEABLES: se mira OF a OF.

/** Los artículos de RPS que aquella web plantea. Los tramos (PUERTAPLET,
 *  PUERTAPLETRAM) y la PUERTARAPIDA, no. */
const ARTICULOS_PUERTA_PLANTEABLES: ReadonlySet<string> = new Set(["PUERTAENR", "PUERTAPLE", "PUERTAUTO"]);

/** ENCENDIDO de nuevo el 27/10/2026 (Iván: «volvemos a habilitar el botón de
 *  plantear en las puertas y System Dock»). Estuvo apagado desde el 22/10
 *  mientras se configuraban las puertas en Planteamientos TGM. Con `false`, las
 *  puertas y las lonas de System Dock vuelven a quedarse sin botón. */
export const PUERTAS_EN_PLANTEAMIENTOS = true;

/** ¿Planteamientos TGM sabe plantear esta OF? Toldo y remolque, siempre; una
 *  puerta de lona o una lona de System Dock, si el interruptor de arriba está
 *  encendido; el saco de arena de Portanova, si se sabe el cliente; y la lona
 *  cortina, con o sin riel. */
export function ofPlanteable(
  of: { familia: string; descripcion?: string; codigoArticulo?: string },
  cliente?: string,
): boolean {
  if (FAMILIAS_PLANTEABLES.has(of.familia)) return true;
  if (esSacoPortanova(of, cliente)) return true;
  if (esCortinaDeLona(of)) return true;
  return PUERTAS_EN_PLANTEAMIENTOS && (esPuertaDeLona(of) || esLonaSystemDock(of));
}

/** La lona cortina (Iván, 04/12/2026, pedido AR.26.05863). Planteamientos TGM
 *  la plantea en Puertas → Cortinas y la reconoce por el artículo, de cualquier
 *  cliente: CORTINARS y LCRSESCENARIOS con riel, LONACORTINASRIEL sin él
 *  (src/puertas/cortinaRps.ts allí). Sin el artículo no se adivina. */
const ARTICULOS_CORTINA: ReadonlySet<string> = new Set(["CORTINARS", "LCRSESCENARIOS", "LONACORTINASRIEL"]);

export function esCortinaDeLona(of: { codigoArticulo?: string }): boolean {
  return ARTICULOS_CORTINA.has((of.codigoArticulo ?? "").trim().toUpperCase());
}

/** El saco de arena confeccionado de 2006 PORTANOVA, S.L. (Iván, 17/11/2026:
 *  «como el 5585»). Planteamientos TGM lo plantea en Puertas → Portanova, y lo
 *  reconoce igual que aquí: artículo SACOTGM (2026) o FUNDA (los de antes), y
 *  SOLO de ese cliente —una FUNDA de otro cliente es otra cosa— (src/puertas/
 *  rps.ts allí). Sin el artículo no se adivina. */
const ARTICULOS_SACO_PORTANOVA: ReadonlySet<string> = new Set(["SACOTGM", "FUNDA"]);

export function esSacoPortanova(of: { codigoArticulo?: string }, cliente?: string): boolean {
  if (!cliente || !/PORTANOVA/i.test(cliente)) return false;
  return ARTICULOS_SACO_PORTANOVA.has((of.codigoArticulo ?? "").trim().toUpperCase());
}

/** El portal de lona que FABRICA Portanova (Cristina, 01/12/2026, pedido
 *  AR.26.05417): la lona se hace aquí y hay que mandársela a ellos, así que
 *  quien la termine tiene que saberlo. En RPS es el artículo PORTALAUTO
 *  («Portal de lona EAM - Enrollable autoportante motorizado»; sus 8 líneas
 *  hasta hoy dicen PORTANOVA) o PORTALPLEA, el plegable, también suyo.
 *
 *  Donde no llega el código (la vista de Producción trae la descripción), por
 *  el texto: un «portal de lona» que diga Portanova o autoportante (el mando del
 *  portal también dice Portanova, y no es lona). Ninguna otra línea de
 *  RPS lo dice. */
const ARTICULOS_PORTAL_PORTANOVA: ReadonlySet<string> = new Set(["PORTALAUTO", "PORTALPLEA"]);

export function esPortalPortanova(of: {
  codigoArticulo?: string | null;
  textos?: readonly (string | null | undefined)[];
}): boolean {
  if (ARTICULOS_PORTAL_PORTANOVA.has((of.codigoArticulo ?? "").trim().toUpperCase())) return true;
  return (of.textos ?? []).some((t) => !!t && /PORTAL\s+DE\s+LONA/i.test(t) && /PORTANOVA|AUTOPORTANTE/i.test(t));
}

/** Un aviso fijo en lo alto de las notas del pedido: sale de los datos de RPS,
 *  no lo escribe nadie y no se borra. */
export interface AvisoNotas {
  titulo: string;
  detalle?: string;
}

/** Los avisos de las notas de un pedido a partir de sus OF. Hoy solo uno:
 *  «ENVIAR A PORTANOVA». La web no lo escribe en el planteamiento: lo pone a
 *  mano el técnico autor del pedido (Iván, 01/12/2026). */
export function avisosNotas(
  ofs: readonly { codigo: string; codigoArticulo?: string | null; textos?: readonly (string | null | undefined)[] }[],
): AvisoNotas[] {
  if (!ofs.some(esPortalPortanova)) return [];
  return [{ titulo: "Enviar a Portanova", detalle: "Hay que indicarlo en el planteamiento." }];
}

/** Una lona perimetral de abrigo de muelle de SYSTEM DOCK, S.L., que aquella
 *  web plantea como modelo de Puertas. Se reconoce por la descripción de la OF,
 *  «LONA PERIMETRAL 10400X550 (ESTANDAR)»: desde 2025 son 61 líneas y todas de
 *  ese cliente (RPS, 27/10/2026), y aquí la familia sale «LONA» aunque RPS la
 *  tenga en la subfamilia PUERTAS. Planteamientos la reconoce igual
 *  (src/puertas/rps.ts allí). */
export function esLonaSystemDock(of: { descripcion?: string }): boolean {
  return /LONA\s+PERIMETRAL/i.test(of.descripcion ?? "");
}

/** Una puerta de las que plantea aquella web. Con el código de artículo manda
 *  él. Sin él, la descripción: el tipo de puerta, y ni seccional, ni muelle, ni
 *  tramo. RPS escribe «AUTOREPARABLE» con una sola R. */
export function esPuertaDeLona(of: { familia: string; descripcion?: string; codigoArticulo?: string }): boolean {
  if (of.familia !== "PUERTA") return false;
  // Un tramo nunca, venga con el artículo que venga (Iván, 02/11/2026): en
  // Planteamientos no hay nada que plantear y la pantalla de puertas se queda
  // en blanco.
  if (/TRAMO/i.test(of.descripcion ?? "")) return false;
  if (of.codigoArticulo) return ARTICULOS_PUERTA_PLANTEABLES.has(of.codigoArticulo.trim().toUpperCase());
  const d = (of.descripcion ?? "").toUpperCase();
  return (
    /PUERTA/.test(d) &&
    /APILABLE|ENROLLABLE|PLEGABLE|AUTO?R+EPARABLE/.test(d) &&
    !/SECCIONAL|MUELLE|TRAMO/.test(d)
  );
}

// ─── Plantear, Revisar, Corregir o Abrir (Iván, 19/10 y 21/10/2026) ──────────
// Al principio el botón solo sabía Plantear o Revisar, y con un pedido
// devuelto, aprobado o ya generado salía «Plantear»: invitaba a plantear otra
// vez algo que ya estaba hecho. Ahora dice lo que toca. La dirección sigue la
// misma regla: `?pedido=` solo para plantear —es lo que carga el formulario— y
// `?revisar=` para todo lo demás, que en aquella web abre el pedido en su
// bandeja de Pedidos, a la vista. Allí es la propia web la que decide quién
// puede corregir (solo el autor, y solo si está devuelto o nadie lo ha
// empezado a revisar).

/** Qué hace el botón de la ficha del pedido en Planteamientos TGM. */
export type ModoPlantear = "plantear" | "revisar" | "corregir" | "abrir";

/** Estados en que la OF espera al revisor. */
const EN_REVISION: ReadonlySet<string> = new Set(["por_revisar", "en_revision"]);
/** Estados en que la OF ya entró en revisión: lo que NO queda por plantear. */
const YA_EN_REVISION: ReadonlySet<string> = new Set([...EN_REVISION, "aprobada"]);

/** El botón de la ficha del pedido, con su dirección. Se decide en este orden:
 *
 *  1. Corregir: alguna OF devuelta. Es lo más urgente y lo que más confundía.
 *  2. Plantear: alguna OF que aún no ha entrado en revisión (pendiente o en
 *     curso). Mientras quede algo por plantear, el autor tiene trabajo allí.
 *  3. Revisar: alguna por revisar o en revisión.
 *  4. Abrir: todas aprobadas; ya solo queda consultarlo.
 *
 *  Al REVISOR de una OF que espera revisión le sale Revisar aunque el pedido
 *  tenga otras sin plantear o devueltas a otro: plantearlas no es cosa suya.
 *  Salvo que también tenga alguna propia, que va primero.
 *
 *  Solo cuentan las OF que aquella web plantea (toldo, remolque y puertas de
 *  lona, ver `ofPlanteable`), y nunca las anuladas, que no se hacen. Las
 *  DETENIDAS por Producción tampoco cuentan si queda otra: no se pueden
 *  plantear, y con una detenida al lado el pedido mandado a revisar seguía
 *  diciendo «Plantear» (AR.26.06168, 30/12/2026).
 *
 *  «Corregir» es cosa del autor: si se sabe quién mira (`miId`) y quién es el
 *  autor de las OF devueltas, a los demás les sale «Abrir», con la misma
 *  dirección. Si falta cualquiera de los dos datos se deja «Corregir»: mejor
 *  un rótulo de más que esconderle al autor que tiene algo que corregir. */
/** El botón de Planteamientos en la ficha del Historial (Iván, 08/11/2026):
 *  el pedido ya está pasado, así que es «Abrir» y solo si lleva alguna familia
 *  que aquella web plantea. Del Historial solo se saben las familias. */
export function botonPlantearHistorial(codigo: string, familias: readonly string[]): { modo: ModoPlantear; url: string } | null {
  if (!familias.some((familia) => ofPlanteable({ familia }))) return null;
  const url = urlPlanteamientos(codigo);
  return url ? { modo: "abrir", url: url.replace("?pedido=", "?revisar=") } : null;
}

/** «Abrir» en ACOPLA sin mirar las OF: para un pedido que ACOPLA ya tiene
 *  guardado aunque aquí no se reconozca como suyo (Iván, 14/12/2026: el
 *  rectificado de una lona de remolque, AR.26.05925). */
export function botonAbrirAcopla(codigo: string): { modo: ModoPlantear; url: string } | null {
  const url = urlPlanteamientos(codigo);
  return url ? { modo: "abrir", url: url.replace("?pedido=", "?revisar=") } : null;
}

export function botonPlantear(
  codigo: string,
  ofs: readonly {
    familia: string;
    estado: string;
    autorId?: string | null;
    revisorId?: string | null;
    detenida?: boolean;
    descripcion?: string;
    codigoArticulo?: string;
  }[],
  miId?: string | null,
  cliente?: string,
): { modo: ModoPlantear; url: string } | null {
  const todas = ofs.filter((o) => ofPlanteable(o, cliente) && o.estado !== "anulada");
  if (todas.length === 0) return null;
  const enMarcha = todas.filter((o) => !o.detenida);
  const suyas = enMarcha.length > 0 ? enMarcha : todas;
  const url = urlPlanteamientos(codigo);
  if (!url) return null;
  const urlRevisar = url.replace("?pedido=", "?revisar=");

  const devueltas = suyas.filter((o) => o.estado === "devuelta");
  // Basta con que UNA devuelta sea de quien mira, o no se sepa de quién es.
  if (devueltas.some((o) => !miId || !o.autorId || o.autorId === miId)) return { modo: "corregir", url: urlRevisar };
  const leTocaRevisar = !!miId && suyas.some((o) => EN_REVISION.has(o.estado) && o.revisorId === miId);
  const leQuedaPlantear = suyas.some((o) => !YA_EN_REVISION.has(o.estado) && o.autorId === miId);
  if (leTocaRevisar && !leQuedaPlantear) return { modo: "revisar", url: urlRevisar };
  if (devueltas.length > 0) return { modo: "abrir", url: urlRevisar };
  if (suyas.some((o) => !YA_EN_REVISION.has(o.estado))) return { modo: "plantear", url };
  if (suyas.some((o) => EN_REVISION.has(o.estado))) return { modo: "revisar", url: urlRevisar };
  return { modo: "abrir", url: urlRevisar };
}
