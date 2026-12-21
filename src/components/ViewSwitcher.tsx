"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { usePopover } from "@/lib/usePopover";

export type Vista =
  | "asignar"
  | "lista"
  | "revision"
  | "visitas"
  | "rectificados"
  | "solicitudes"
  | "historial"
  | "metricas"
  | "equipo"
  | "calendario"
  | "casa";

// Los `id` NO se tocan: viajan en la URL (`?v=asignar`) y hay enlaces
// guardados por ahí. Lo que cambia es cómo se llaman las pestañas, que es lo
// que se lee.
const OPCIONES: { id: Vista; label: string }[] = [
  // "Asignar" contaba solo una de las cosas que se hacen aquí: es TU panel de
  // trabajo, con tu zona, la del equipo y la bandeja.
  { id: "asignar", label: "Panel" },
  // "Lista" no decía lista de qué. Esto es todo lo que está por hacer.
  { id: "lista", label: "Pendientes" },
  { id: "revision", label: "Revisiones" },
  { id: "visitas", label: "Visitas" },
  // Solo donde hay planteamiento o archivo que corregir (ver `conRectificados`).
  { id: "rectificados", label: "Rectificados" },
  // Las peticiones de los comerciales por workflow, también solo OT y Diseño.
  { id: "solicitudes", label: "Solicitudes" },
  { id: "historial", label: "Historial" },
  // Mirar hacia atrás, no trabajo que tengas delante: por eso va la última y
  // no dentro de Historial, donde quedaría escondida.
  { id: "metricas", label: "Métricas" },
  // Solo supervisores (ver `conEquipo`): el tiempo y las incidencias de cada
  // técnico, comparados (Ángel, 17/12/2026).
  { id: "equipo", label: "Equipo" },
  // Quién está y quién no, de Bizneo. Solo si está conectado (`conCalendario`).
  { id: "calendario", label: "Calendario" },
  // Solo Dirección (ver `conCasa`): los pedidos de toda la fábrica.
  { id: "casa", label: "Toda la casa" },
];

/** Las vistas que existen, en el orden de las pestañas.
 *
 *  Se exporta para que la URL (`?v=…`) no tenga que repetir la lista: la
 *  tenía copiada en Board y añadir una pestaña sin acordarse de la otra
 *  copia dejaba `?v=metricas` aterrizando en el Panel, reescribiendo la URL
 *  y sin decir por qué. Una lista, un sitio.
 */
export const VISTAS: Vista[] = OPCIONES.map((o) => o.id);

export function cuantasPestanasCaben(
  disponible: number,
  anchos: readonly number[],
  anchosDeMas: readonly number[],
  fijas: number,
): number {
  let ancho = anchos.reduce((total, n) => total + n, 0);
  if (ancho <= disponible) return anchos.length;
  for (let visibles = anchos.length - 1; visibles >= fijas; visibles--) {
    ancho -= anchos[visibles];
    if (ancho + anchosDeMas[visibles] <= disponible) return visibles;
  }
  return fijas;
}

// Se aprieta el padding en portátil: una pestaña sin nombre no se puede usar.
// El relleno grande solo desde 1.440 px (30/11/2026): a 1.280 se lo llevaba y
// el buscador y tu nombre se quedaban sin sitio.
const PESTANA = "flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition-colors min-[1440px]:px-3.5";
const INACTIVA = "text-text-muted hover:bg-[var(--glass-highlight)] hover:text-text";

/** Los tres grupos de pestañas (30/11/2026, comité de la cabecera): el
 *  trabajo de cada día, lo que entra, y lo que se consulta. Una raya fina
 *  antes de la primera de cada grupo, si el anterior tiene alguna a la vista. */
const GRUPO: Record<Vista, number> = {
  asignar: 0, lista: 0, revision: 0,
  visitas: 1, rectificados: 1, solicitudes: 1,
  historial: 2, metricas: 2, equipo: 2, calendario: 2, casa: 2,
};

/** El color de cada contador, por lo que cuenta: devueltas (rojo), por
 *  revisar (violeta), lo que entra (ámbar). Antes todos iban en ámbar. */
const TONO: Partial<Record<Vista, string>> = {
  asignar: "bg-red-600",
  revision: "bg-violet-600",
  rectificados: "bg-amber-600",
  solicitudes: "bg-amber-600",
};

/** Como el número de la campana (30/11/2026, Iván): círculo macizo con la
 *  cifra en blanco, del color de lo que cuenta. Cifras de ancho fijo. */
function Contador({ n, tono }: { n?: number; tono?: string }) {
  if (!n) return null;
  return (
    <span
      className={`grid h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] font-bold leading-none tabular-nums text-white ${tono ?? "bg-text-muted"}`}
    >
      {n}
    </span>
  );
}

export function ViewSwitcher({
  vista,
  onChange,
  badge,
  conCasa = false,
  sinRevision = false,
  conRectificados = false,
  conCalendario = false,
  conEquipo = false,
  className = "",
}: {
  className?: string;
  /** Bizneo conectado: enseñar «Calendario». */
  conCalendario?: boolean;
  /** Supervisor: enseñar «Equipo» (Métricas del equipo). */
  conEquipo?: boolean;
  /** La sección no tiene revisión (Impresión Digital): sin «Revisiones»,
   *  que saldría siempre vacía. */
  sinRevision?: boolean;
  /** La sección revisa rectificados y recibe solicitudes (OT y Diseño). */
  conRectificados?: boolean;
  vista: Vista;
  onChange: (v: Vista) => void;
  badge?: Partial<Record<Vista, number>>;
  /** Enseñar «Toda la casa», que es solo de Dirección. */
  conCasa?: boolean;
}) {
  const opciones = OPCIONES.filter(({ id }) =>
    (id !== "casa" || conCasa) &&
    (id !== "calendario" || conCalendario) &&
    (id !== "equipo" || conEquipo) &&
    (id !== "revision" || !sinRevision) &&
    ((id !== "rectificados" && id !== "solicitudes") || conRectificados),
  );
  const fijas = sinRevision ? 2 : 3;
  const [reparto, setReparto] = useState<{ limite: number; anchoIdeal: number }>();
  const visibles = Math.max(fijas, Math.min(reparto?.limite ?? opciones.length, opciones.length));
  const ocultas = opciones.slice(visibles);
  const activaEnMas = ocultas.some((o) => o.id === vista);
  const medidas = useRef<HTMLDivElement>(null);
  const espacio = useRef<HTMLDivElement>(null);
  const { open, setOpen, ref, panelRef, idPanel } = usePopover<HTMLButtonElement>();

  // El botón «Más» puede ocupar más al elegir una vista o sumar contadores.
  // Se mide cada corte posible con la misma tipografía y el mismo padding.
  function contenidoDeMas(desde: number) {
    const resto = opciones.slice(desde);
    const elegida = resto.find((o) => o.id === vista);
    const total = resto.reduce((suma, o) => suma + (badge?.[o.id] ?? 0), 0);
    return (
      <>
        {elegida?.label ?? "Más"}
        <Contador n={total} />
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </>
    );
  }

  const cantidad = opciones.length;
  useLayoutEffect(() => {
    const caja = espacio.current;
    const regla = medidas.current;
    if (!caja || !regla) return;
    const hijos = Array.from(regla.children);
    function medir() {
      if (!caja || !regla) return;
      const { paddingLeft, paddingRight, borderLeftWidth, borderRightWidth, columnGap } = getComputedStyle(regla);
      const marco = [paddingLeft, paddingRight, borderLeftWidth, borderRightWidth]
        .reduce((total, px) => total + parseFloat(px), 0);
      const hueco = parseFloat(columnGap) || 0;
      // Con el margen de la raya de grupo, que también ocupa sitio.
      const anchos = hijos.map(
        (el) => el.getBoundingClientRect().width + hueco + (parseFloat(getComputedStyle(el).marginLeft) || 0),
      );
      const limite = cuantasPestanasCaben(
        caja.getBoundingClientRect().width - marco + hueco,
        anchos.slice(0, cantidad),
        [...Array<number>(fijas).fill(0), ...anchos.slice(cantidad)],
        fijas,
      );
      // El flex sigue pidiendo sitio para todas. Si pidiera solo el ancho de
      // las visibles, al agrandar la ventana nunca volverían las ocultas.
      const anchoIdeal = Math.ceil(anchos.slice(0, cantidad)
        .reduce((total, ancho) => total + ancho, marco - hueco));
      setReparto((antes) => antes?.limite === limite && antes.anchoIdeal === anchoIdeal
        ? antes
        : { limite, anchoIdeal });
    }
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(caja);
    // El borde exterior incluye el padding, que también cambia en portátil.
    // Las fuentes y los contadores pueden cambiar con la ventana quieta.
    hijos.forEach((hijo) => observador.observe(hijo, { box: "border-box" }));
    return () => observador.disconnect();
  }, [cantidad, fijas, conCasa, conCalendario, conEquipo, conRectificados]);

  useLayoutEffect(() => {
    if (visibles === cantidad && open) setOpen(false);
  }, [visibles, cantidad, open, setOpen]);

  return (
    <div ref={espacio} className={`relative max-w-full ${className}`} style={{ width: reparto?.anchoIdeal }}>
      <div className="tira-3d tira-cabecera glass-chip inline-flex rounded-lg p-[3px]">
        {opciones.slice(0, visibles).map((o, i, vistas) => (
          <button
            key={o.id}
            type="button"
            data-vista={o.id}
            data-grupo-inicio={i > 0 && GRUPO[vistas[i - 1].id] !== GRUPO[o.id] ? "" : undefined}
            aria-current={o.id === vista ? "page" : undefined}
            onClick={() => onChange(o.id)}
            className={`${PESTANA} ${o.id === vista ? "pestana-activa" : INACTIVA}`}
          >
            {o.label}
            <Contador n={badge?.[o.id]} tono={TONO[o.id]} />
          </button>
        ))}
        {ocultas.length > 0 && (
          // Hijo directo del carril para que la píldora pueda llegar hasta aquí.
          <button
            ref={ref}
            type="button"
            popoverTarget={idPanel}
            aria-expanded={open}
            aria-controls={idPanel}
            aria-current={activaEnMas ? "page" : undefined}
            data-sin-transicion
            className={`${PESTANA} ${activaEnMas ? "pestana-activa" : INACTIVA}`}
          >
            {contenidoDeMas(visibles)}
          </button>
        )}
      </div>

      <div
        ref={panelRef}
        id={idPanel}
        popover="auto"
        role="group"
        aria-label="Más vistas"
        onToggle={(e) => {
          if (e.currentTarget.matches(":popover-open")) {
            e.currentTarget.querySelector<HTMLButtonElement>("button")?.focus();
          }
        }}
        className="glass-pop m-0 w-max min-w-40 rounded-lg p-1 text-text"
      >
        {ocultas.map((o) => (
          <button
            key={o.id}
            type="button"
            data-vista={o.id}
            aria-current={o.id === vista ? "page" : undefined}
            onClick={() => {
              setOpen(false);
              onChange(o.id);
            }}
            className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs font-semibold hover:bg-surface-2 ${o.id === vista ? "bg-surface-2" : ""}`}
          >
            {o.label}
            <Contador n={badge?.[o.id]} tono={TONO[o.id]} />
          </button>
        ))}
      </div>

      {/* Fuera del reparto del flex y recortada para que la regla no ensanche
          la página ni duplique las pestañas para el teclado o el lector. */}
      <div inert aria-hidden="true" className="invisible absolute inset-0 overflow-hidden">
        <div ref={medidas} className="tira-3d tira-cabecera glass-chip inline-flex rounded-lg p-[3px]">
          {opciones.map((o, i) => (
            <span
              key={o.id}
              className={PESTANA}
              data-grupo-inicio={i > 0 && GRUPO[opciones[i - 1].id] !== GRUPO[o.id] ? "" : undefined}
            >
              {o.label}
              <Contador n={badge?.[o.id]} tono={TONO[o.id]} />
            </span>
          ))}
          {opciones.slice(fijas).map((o, i) => (
            <span key={`mas-${o.id}`} className={PESTANA}>{contenidoDeMas(i + fijas)}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
