import type { SeccionId } from "./secciones";

// ─── Quién puede entrar, y a qué ─────────────────────────────────────────────
// Vive FUERA de lib/server para que lo pueda importar el navegador: la pantalla
// del login y la cabecera necesitan el tipo, y arrastrar el módulo de la base
// hasta el cliente metería better-sqlite3 en el bundle.
//
// OJO: `Rol` (lib/types.ts) es otra cosa —plantear o revisar, lo que se hace en
// una OF—. Esto es a qué tiene acceso una persona. Se llaman distinto a
// propósito: son dos ejes que no se cruzan.

/** Roles ACUMULABLES, no uno por persona: Ángel revisa Y supervisa, así que
 *  lleva los dos. De ahí que una persona tenga una lista y no un valor.
 *
 *  · `tecnico`: trabaja — plantea, revisa, ficha, escribe notas.
 *  · `supervisor`: resetea el PIN de otro. Nada más.
 *  · `direccion`: entra y lo ve todo, sin escribir. Separado de `supervisor`
 *    a propósito: mirar todo no es arreglar cuentas, y un PIN reseteado por
 *    error deja a un técnico fuera.
 *  · `produccion`: la oficina de Producción (Belén, 09/11/2026). Entra a SU
 *    pantalla —buscar pedidos y ver cómo van en fábrica— y no al tablero de
 *    OT. Sin `tecnico`, el servidor ya le niega cualquier escritura. */
export type RolAcceso = "tecnico" | "supervisor" | "direccion" | "produccion";

export const ROLES_ACCESO: readonly RolAcceso[] = ["tecnico", "supervisor", "direccion", "produccion"];

export function esRolAcceso(v: unknown): v is RolAcceso {
  return v === "tecnico" || v === "supervisor" || v === "direccion" || v === "produccion";
}

/** Notas del pedido: las escriben los técnicos, Producción (Belén,
 *  10/11/2026) y Dirección (Iván, 16/11/2026). Es lo ÚNICO que escribe
 *  Dirección: el resto del tablero lo sigue mirando sin tocar. */
export function puedeEscribirNotas(roles: readonly RolAcceso[]): boolean {
  return roles.includes("tecnico") || roles.includes("produccion") || roles.includes("direccion");
}

/** La pantalla en la que aterriza alguien de Producción. Se hizo a medida de
 *  Belén Alamancos (09/11/2026) y desde el 17/11/2026 es LA vista de
 *  Producción: todo el que tenga solo el rol `produccion` entra en ella
 *  (Iván: «es raro que entre Cris en vista Belén»). Cuando alguien pida
 *  cambios que los demás no quieran, tendrá la suya: se añade aquí otro valor
 *  y su id en VISTAS_A_MEDIDA. Por dentro los ficheros siguen llamándose
 *  vista-belen; lo que se ve (dirección, menú) dice Producción. */
export type VistaAMedida = "produccion";

/** Quien tenga una distinta de la común. Vacío de momento. */
const VISTAS_A_MEDIDA: Readonly<Record<string, VistaAMedida>> = {};

/** La pantalla a medida en la que aterriza esta persona, o null si va a lo de
 *  siempre. Quien tenga `tecnico` o `direccion` sigue entrando a lo suyo
 *  aunque lleve `produccion`. */
export function vistaAMedida(p: { id: string; roles: readonly RolAcceso[] }): VistaAMedida | null {
  if (!p.roles.includes("produccion") || p.roles.includes("tecnico") || p.roles.includes("direccion")) return null;
  return VISTAS_A_MEDIDA[p.id] ?? "produccion";
}

/** ¿Puede abrir la vista de Producción (y imprimir desde ella)? Producción, y
 *  los técnicos y Dirección para mirarla. Un solo criterio para la pantalla y
 *  la página de imprimir. */
export function puedeVerVistaProduccion(p: { id: string; roles: readonly RolAcceso[] }): boolean {
  return vistaAMedida(p) === "produccion" || p.roles.includes("tecnico") || p.roles.includes("direccion");
}

/** ¿Se pinta la web sin controles de escribir? Sin `tecnico`, siempre: el
 *  servidor ya le contesta 403 a cualquier escritura. Con `tecnico`, solo si
 *  además tiene `direccion` y ha encendido «Ver como Dirección», que es para
 *  mirar lo que ven ellos sin cambiar de cuenta — su cuenta sigue pudiendo
 *  escribir en el servidor. */
export function esSoloLectura(roles: readonly RolAcceso[], verComoDireccion: boolean): boolean {
  if (!roles.includes("tecnico")) return true;
  return verComoDireccion && roles.includes("direccion");
}

/** Métricas del equipo: SOLO Ángel e Iván (21/12/2026), aunque haya más
 *  supervisores (Cris). Compara a cada técnico con los demás. Una sola regla
 *  para la pantalla, el menú y /api/metricas-equipo. */
const VEN_METRICAS_EQUIPO = new Set(["angel", "ivan"]);

export function puedeVerMetricasEquipo(p: { id: string; roles: readonly RolAcceso[] }): boolean {
  return p.roles.includes("supervisor") && VEN_METRICAS_EQUIPO.has(p.id);
}

/** Quién ve el interruptor «Ver como Dirección»: quien puede trabajar Y mirar
 *  como Dirección. Hoy solo Iván, mientras se desarrolla. */
export function puedeVerComoDireccion(roles: readonly RolAcceso[]): boolean {
  return roles.includes("tecnico") && roles.includes("direccion");
}

/** Lo que se puede contar de una persona sin comprometer nada.
 *
 *  El hash del PIN NO está aquí, y no es un olvido: este objeto viaja al
 *  navegador (la rejilla del login lo necesita para pintar los nombres) y lo
 *  único que hace falta saber del PIN es si lo tiene puesto o no. */
export interface PersonaPublica {
  id: string;
  nombre: string;
  roles: RolAcceso[];
  /** Solo la usan los técnicos: de ella sale su lista de trabajo. */
  seccion: SeccionId | null;
  /** Todavía no ha elegido PIN (recién dada de alta, o se lo resetearon). La
   *  pantalla lo pide DOS veces en ese caso, en vez de una. */
  sinPin: boolean;
  /** Nombre y primer apellido, para la pantalla de entrar: con nombres de
   *  pila solos, dos personas iguales (hay dos Belén en Producción) no se
   *  distinguen. Solo se enseña ahí; el resto de la web usa `nombre`. */
  nombreCompleto: string;
  /** El color que eligió para su cara; null = el de siempre. */
  color: string | null;
}
