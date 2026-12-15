"use client";

import type { Vista } from "./ViewSwitcher";
import { usePopover } from "@/lib/usePopover";
import { ESTADO } from "@/lib/estado";
import { puntosDeLaNota } from "./NotaDevolucion";
import { SECCIONES } from "@/lib/secciones";
import type { NotifItem, NotifTipo } from "@/lib/notificaciones";

export type { NotifItem, NotifTipo };

// El punto de cada aviso. Los que hablan DE UN ESTADO toman su color de
// `ESTADO` en vez de repetirlo a mano: son el mismo concepto, y escritos aparte
// se desincronizan en cuanto alguien retoque la paleta en `lib/estado.ts`.
//
// Los demás se quedan con su color literal A PROPÓSITO: "te han pasado
// trabajo", "ya no lo tienes tú" o "nota nueva" no son estados de una OF, y
// engancharlos a uno solo porque hoy coincida el tono crearía una atadura
// falsa —cambiar el verde de "en curso" les cambiaría el punto sin motivo—.
const META: Record<NotifTipo, { label: string; vista: Vista; dot: string }> = {
  revisar: { label: "Me toca revisar", vista: "revision", dot: ESTADO.en_revision.dot },
  devuelta: { label: "Devuelta, a corregir", vista: "asignar", dot: ESTADO.devuelta.dot },
  recibida: { label: "Te han pasado trabajo", vista: "asignar", dot: "bg-emerald-600" },
  cedida: { label: "Ya no lo tienes tú", vista: "asignar", dot: "bg-progress-pending" },
  revisarNueva: { label: "Te toca revisar", vista: "revision", dot: ESTADO.en_revision.dot },
  revisarQuitada: { label: "Ya no lo revisas tú", vista: "revision", dot: "bg-progress-pending" },
  // "Listo para pasar" es que están todas sus OF aprobadas.
  pedidoCompleto: { label: "Listo para pasar", vista: "asignar", dot: ESTADO.aprobada.dot },
  notaNueva: { label: "Nota nueva", vista: "asignar", dot: "bg-teal-600" },
  parteNuevo: { label: "Han re-escaneado el parte", vista: "asignar", dot: "bg-amber-500" },
  // Ámbar como el parte re-escaneado, y por lo mismo: los dos dicen "esto ha
  // cambiado por detrás, míralo antes de seguir". Suelen venir juntos —añaden
  // trabajo al pedido y vuelven a escanear el parte.
  ofNueva: { label: "OF nueva en un pedido pasado", vista: "asignar", dot: "bg-amber-500" },
  ofLlegada: { label: "OF nueva en tu pedido", vista: "asignar", dot: "bg-amber-500" },
  partePasado: { label: "Parte re-escaneado en un pedido pasado", vista: "asignar", dot: "bg-amber-500" },
};

/** El color del número de la campana (30/11/2026, Iván): si todo lo que
 *  cuenta es del mismo tipo, el de ese tipo —rojo si son devueltas, violeta
 *  si son revisiones…—, como el de su pestaña; si mezcla tipos, ámbar. */
export function colorCampana(items: readonly NotifItem[], novedades = 0): string {
  const tipos = new Set<string>(items.map((i) => i.tipo));
  if (novedades > 0) tipos.add("novedad");
  if (tipos.size !== 1) return "bg-amber-600";
  const [tipo] = tipos;
  return tipo === "novedad" ? "bg-amber-600" : META[tipo as NotifTipo].dot;
}

/** De qué se compone el número de la campana: «1 devuelta · 2 por revisar ·
 *  1 aviso más · 1 novedad». Vacío si no hay nada. */
export function resumenAvisos(items: readonly NotifItem[], novedades = 0): string {
  // Igual que los números de las pestañas Panel y Revisiones (Board.tsx):
  // solo los tuyos, no los de la sección.
  const devueltas = items.filter((i) => i.tipo === "devuelta" && !i.seccion).length;
  const revisar = items.filter((i) => i.tipo === "revisar" && !i.seccion).length;
  const otros = items.length - devueltas - revisar;
  const partes = [
    devueltas && `${devueltas} devuelta${devueltas === 1 ? "" : "s"}`,
    revisar && `${revisar} por revisar`,
    otros && `${otros} aviso${otros === 1 ? "" : "s"} más`,
    novedades && `${novedades} novedad${novedades === 1 ? "" : "es"}`,
  ].filter(Boolean);
  return partes.join(" · ");
}

/** La segunda línea del aviso: de qué parte del pedido habla. */
function detalleDe(item: NotifItem): string {
  // Los avisos del pedido entero no hablan de OF, y cada uno dice lo suyo: sin
  // esto, una nota nueva salía con "Todas sus OF aprobadas" debajo, que es el
  // texto de OTRO aviso y además mentía.
  if (item.tipo === "notaNueva") return item.texto ?? "Nota nueva en el pedido";
  if (item.tipo === "parteNuevo")
    return "Puede traer cambios: míralo antes de seguir";
  // Lo que se sabe y no más: que se ha vuelto a escanear. Si ha cambiado algo
  // no lo sabemos (ver lib/pedido-scan.ts).
  if (item.tipo === "partePasado") return "Se ha vuelto a escanear, revísalo";
  if (item.tipo === "ofNueva" || item.tipo === "ofLlegada")
    return item.ofs.length === 1
      ? `${item.ofs[0].codigo} — ${item.ofs[0].descripcion}`
      : `${item.ofs.length} OF sin hacer`;
  if (item.ofs.length === 0) return "Todas sus OF aprobadas";
  if (item.pedidoEntero)
    return item.totalOFs === 1
      ? `${item.ofs[0].codigo} — ${item.ofs[0].descripcion}`
      : `Todo el pedido · ${item.totalOFs} OF`;
  if (item.ofs.length === 1)
    return `${item.ofs[0].codigo} — ${item.ofs[0].descripcion}`;
  return `${item.ofs.length} de ${item.totalOFs} OF · ${item.ofs.map((o) => o.codigo).join(", ")}`;
}

/** Campana con avisos personales. Dos clases distintas conviven aquí:
 *
 *  · Los que se DEDUCEN mirando la OF: qué tengo por revisar, qué me han
 *    devuelto, qué tengo asignado sin tocar, y qué pedido mío ya está
 *    completo. Se recalculan solos y desaparecen cuando deja de ser cierto.
 *  · Los de MOVIMIENTO (te han pasado trabajo, ya no lo tienes tú, te toca
 *    revisar, ya no lo revisas): un cambio de manos no deja marca en la OF,
 *    así que se leen del registro de acciones y hay que apagarlos uno a uno
 *    —de eso va el campo `clave`— cuando se abre el pedido.
 *
 *  Abrir un aviso lo apaga, sea de la clase que sea. Por eso el manejador
 *  recibe el ITEM entero y no solo el id del pedido: lo que se apaga es el
 *  aviso que se ha abierto, no todos los del pedido —te tocan dos cosas
 *  distintas del mismo parte y solo has atendido una. */
/** Trabajo pendiente y actualizaciones que afectan a esta persona. */
export function Notificaciones({
  items,
  onNavigate,
  onDescartar,
  novedadesPendientes = 0,
  onVerNovedades,
}: {
  items: NotifItem[];
  onNavigate: (vista: Vista, item: NotifItem) => void;
  /** Quita el aviso de MI campana sin abrir el pedido. Solo se ofrece en el
   *  parte re-escaneado: es el único que te puede dar igual —los demás son
   *  trabajo tuyo— y antes solo se quitaba apagándoselo a todo el equipo. */
  onDescartar: (item: NotifItem) => void;
  novedadesPendientes?: number;
  onVerNovedades?: () => void;
}) {
  const { open, setOpen, ref, panelRef, idPanel } = usePopover<HTMLDivElement>();
  const resumen = resumenAvisos(items, novedadesPendientes);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        popoverTarget={idPanel}
        aria-expanded={open}
        aria-label={resumen ? `Notificaciones: ${resumen}` : "Notificaciones"}
        // Qué suma el número (30/11/2026, Iván): es el total de avisos sin
        // quitar y novedades sin leer; las pestañas llevan solo su parte.
        title={resumen ? `Tus avisos: ${resumen}` : "Tus avisos"}
        className="glass-chip relative grid size-9 place-items-center rounded-lg text-text-muted hover:text-text"
      >
        {/* Decorativo: el nombre del botón ya lo da su `aria-label`. Sin esto
            un lector de pantalla puede anunciar el dibujo por su cuenta. Mismo
            criterio que los iconos de Select y BuscadorGlobal. */}
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {items.length + novedadesPendientes > 0 && (
          <span
            className={`absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] font-bold tabular-nums text-white ${colorCampana(items, novedadesPendientes)}`}
          >
            {items.length + novedadesPendientes}
          </span>
        )}
      </button>

      {/* Montado siempre: es un popover y el botón lo abre por su id. Lo de
          dentro se pinta solo abierto. */}
      <div ref={panelRef} id={idPanel} popover="auto" className="glass-pop w-80 rounded-xl p-1 text-text">
      {open && (
        <>
          {novedadesPendientes > 0 && onVerNovedades && (
            <button
              type="button"
              onClick={() => { onVerNovedades(); setOpen(false); }}
              className="block w-full rounded-lg px-2 py-2 text-left text-xs font-semibold text-text hover:bg-surface-2"
            >
              {novedadesPendientes} {novedadesPendientes === 1 ? "actualización con novedades para ti" : "actualizaciones con novedades para ti"}
            </button>
          )}
          {items.length === 0 && novedadesPendientes === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-text-muted">
              Sin avisos pendientes
            </p>
          ) : (
            <ul className="scroll-thin max-h-96 overflow-y-auto">
              {items.map((item, i) => {
                const meta = META[item.tipo];
                return (
                  <li key={`${item.pedido.id}-${item.tipo}-${i}`} className="flex items-start">
                    <button
                      onClick={() => {
                        onNavigate(meta.vista, item);
                        setOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2"
                    >
                      <span className={`mt-1 size-2 shrink-0 rounded-full ${meta.dot}`} />
                      <span className="min-w-0">
                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                          {/* De otra lista (Manuel: Impresión y Diseño). Sin
                              el rótulo parecería trabajo de la de delante. */}
                          {item.seccion ? `${SECCIONES[item.seccion].nombreCorto} · ` : ""}
                          {item.motivo ?? meta.label}
                        </span>
                        <span className="block truncate text-xs font-semibold text-text">
                          {item.pedido.codigo} · {item.pedido.cliente}
                        </span>
                        {/* Qué parte del pedido es. Un pedido de cuatro OF
                            mandado entero a revisar encendía cuatro avisos
                            iguales; ahora es uno y lo dice. Cuando solo te
                            tocan algunas SÍ hay que nombrarlas: son OF sueltas
                            de un pedido que lleva alguien más. */}
                        <span className="block truncate text-[11px] text-text-muted">
                          {detalleDe(item)}
                        </span>
                        {item.tipo === "devuelta" ? (
                          // Quién la devolvió y cuánto hay que corregir, sin
                          // abrir el pedido (fase 2, 27/11/2026).
                          <span className="block truncate text-[11px] text-text-muted">
                            {[
                              item.quien && `Por ${item.quien}`,
                              (() => {
                                const n = item.ofs.reduce((t, o) => t + puntosDeLaNota(o.observacion), 0);
                                return n > 0 ? `${n} ${n === 1 ? "punto" : "puntos"}` : "";
                              })(),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        ) : item.quien && (
                          <span className="block truncate text-[11px] text-text-muted">
                            {item.quien}
                            {/* Sin repetir el nombre: lo normal es soltar tu
                                propio trabajo, y ahí quien lo mueve y quien lo
                                tenía son la misma persona ("Iván · antes Iván"). */}
                            {item.otro && item.otro !== item.quien ? ` · antes ${item.otro}` : ""}
                          </span>
                        )}
                      </span>
                    </button>
                    {(item.tipo === "parteNuevo" || item.tipo === "partePasado") && (
                      <button
                        onClick={() => onDescartar(item)}
                        aria-label={`Quitar de mi campana el aviso de ${item.pedido.codigo}`}
                        title="Quitarlo de mi campana. A los demás les sigue saliendo."
                        className="mt-1 grid size-6 shrink-0 place-items-center rounded-md text-text-muted hover:bg-surface-2 hover:text-text"
                      >
                        <span aria-hidden="true">✕</span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      </div>
    </div>
  );
}
