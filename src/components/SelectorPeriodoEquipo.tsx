"use client";

import { useId, useState, type FormEvent } from "react";
import { diasEntre, rangoDias, sumarDias } from "@/lib/fechas";
import type { Agrupar } from "@/lib/metricas-equipo";
import { usePopover } from "@/lib/usePopover";

export type ModoPeriodo = "semana" | "mes" | "anio" | "ultimos30" | "libre";

export interface PeriodoEquipo {
  modo: ModoPeriodo;
  desde: string;
  hasta: string;
}

const AGRUPAR: readonly (readonly [Agrupar, string])[] = [
  ["dia", "Día"],
  ["semana", "Semana"],
  ["mes", "Mes"],
];

const diaSemanaUtc = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const lunesDe = (iso: string) => sumarDias(iso, -((diaSemanaUtc(iso) + 6) % 7));
const ultimoDiaDeMes = (yyyyMm: string) => {
  const siguienteMes = sumarDias(`${yyyyMm}-28`, 4).slice(0, 7);
  return sumarDias(`${siguienteMes}-01`, -1);
};
const topeHoy = (iso: string, hoy: string) => (iso > hoy ? hoy : iso);
const capitalizar = (s: string) => (s ? `${s[0].toUpperCase()}${s.slice(1)}` : s);

export function periodoPorDefecto(hoy: string): PeriodoEquipo {
  return { modo: "mes", desde: `${hoy.slice(0, 7)}-01`, hasta: hoy };
}

function atajosDe(hoy: string): readonly { id: string; etiqueta: string; periodo: PeriodoEquipo }[] {
  const lunesEsta = lunesDe(hoy);
  const lunesPasada = sumarDias(lunesEsta, -7);
  const finMesAnterior = sumarDias(`${hoy.slice(0, 7)}-01`, -1);
  return [
    { id: "esta-semana", etiqueta: "Esta semana", periodo: { modo: "semana", desde: lunesEsta, hasta: hoy } },
    { id: "semana-pasada", etiqueta: "Semana pasada", periodo: { modo: "semana", desde: lunesPasada, hasta: sumarDias(lunesPasada, 6) } },
    { id: "este-mes", etiqueta: "Este mes", periodo: { modo: "mes", desde: `${hoy.slice(0, 7)}-01`, hasta: hoy } },
    { id: "mes-anterior", etiqueta: "Mes anterior", periodo: { modo: "mes", desde: `${finMesAnterior.slice(0, 7)}-01`, hasta: finMesAnterior } },
    { id: "ultimos-30", etiqueta: "Últimos 30 días", periodo: { modo: "ultimos30", desde: sumarDias(hoy, -29), hasta: hoy } },
    { id: "este-anio", etiqueta: "Este año", periodo: { modo: "anio", desde: `${hoy.slice(0, 4)}-01-01`, hasta: hoy } },
  ];
}

export function desplazarPeriodo(actual: PeriodoEquipo, paso: -1 | 1, hoy: string): PeriodoEquipo {
  if (actual.modo === "mes") {
    const base = `${actual.desde.slice(0, 7)}-01`;
    const nuevoMes = paso < 0 ? sumarDias(base, -1).slice(0, 7) : sumarDias(`${actual.desde.slice(0, 7)}-28`, 4).slice(0, 7);
    const desde = `${nuevoMes}-01`;
    if (desde > hoy) return actual;
    return { modo: "mes", desde, hasta: topeHoy(ultimoDiaDeMes(nuevoMes), hoy) };
  }
  if (actual.modo === "semana") {
    const nuevoLunes = sumarDias(lunesDe(actual.desde), paso * 7);
    if (nuevoLunes > hoy) return actual;
    return { modo: "semana", desde: nuevoLunes, hasta: topeHoy(sumarDias(nuevoLunes, 6), hoy) };
  }
  if (actual.modo === "anio") {
    const nuevoAnio = String(Number(actual.desde.slice(0, 4)) + paso);
    const desde = `${nuevoAnio}-01-01`;
    if (desde > hoy) return actual;
    return { modo: "anio", desde, hasta: topeHoy(`${nuevoAnio}-12-31`, hoy) };
  }
  // Rango libre o últimos 30 días: desplaza el mismo número N de días.
  const dias = Math.max(1, diasEntre(actual.desde, actual.hasta) + 1);
  if (paso < 0) {
    return { modo: actual.modo, desde: sumarDias(actual.desde, -dias), hasta: sumarDias(actual.hasta, -dias) };
  }
  const nuevoHasta = sumarDias(actual.hasta, dias);
  if (nuevoHasta >= hoy) {
    return { modo: actual.modo, desde: sumarDias(hoy, -(dias - 1)), hasta: hoy };
  }
  return { modo: actual.modo, desde: sumarDias(actual.desde, dias), hasta: nuevoHasta };
}

export function etiquetaPeriodo(p: PeriodoEquipo, hoy: string): string {
  if (p.modo === "mes") {
    const texto = new Date(`${p.desde.slice(0, 7)}-15T12:00:00Z`)
      .toLocaleDateString("es-ES", { month: "long", year: "numeric", timeZone: "UTC" })
      .replace(" de ", " ");
    return capitalizar(texto);
  }
  if (p.modo === "anio") return `Año ${p.desde.slice(0, 4)}`;
  if (p.modo === "semana") return `Sem. ${rangoDias(p.desde, p.hasta, hoy)}`;
  if (p.modo === "ultimos30" && p.hasta === hoy && diasEntre(p.desde, p.hasta) === 29) return "Últimos 30 días";
  return rangoDias(p.desde, p.hasta, hoy);
}

function etiquetaFlecha(modo: ModoPeriodo, direccion: "anterior" | "siguiente"): string {
  if (modo === "mes") return `Mes ${direccion}`;
  if (modo === "semana") return `Semana ${direccion}`;
  if (modo === "anio") return `Año ${direccion}`;
  return `Periodo ${direccion}`;
}

export function SelectorPeriodoEquipo({
  periodo,
  hoy,
  onCambiarPeriodo,
  agrupar,
  onCambiarAgrupar,
  mostrarAgrupar = true,
}: {
  periodo: PeriodoEquipo;
  hoy: string;
  onCambiarPeriodo: (p: PeriodoEquipo) => void;
  agrupar?: Agrupar;
  onCambiarAgrupar?: (a: Agrupar) => void;
  mostrarAgrupar?: boolean;
}) {
  const { open, setOpen, ref, panelRef, idPanel } = usePopover<HTMLDivElement>({ lado: "derecha" });
  const [borrador, setBorrador] = useState<{ base: string; desde: string; hasta: string } | null>(null);
  if (!open && borrador !== null) setBorrador(null);
  const idDesde = useId();
  const idHasta = useId();

  const claveActual = `${periodo.desde}|${periodo.hasta}`;
  const borradorDesde = borrador?.base === claveActual ? borrador.desde : periodo.desde;
  const borradorHasta = borrador?.base === claveActual ? borrador.hasta : periodo.hasta;

  const enHoy = periodo.hasta >= hoy;
  const atajos = atajosDe(hoy);

  const aplicarRango = (e: FormEvent) => {
    e.preventDefault();
    if (!borradorDesde || !borradorHasta) return;
    const [d, h] = borradorDesde <= borradorHasta ? [borradorDesde, borradorHasta] : [borradorHasta, borradorDesde];
    const hastaFinal = topeHoy(h, hoy);
    const desdeFinal = d > hastaFinal ? hastaFinal : d;
    onCambiarPeriodo({ modo: "libre", desde: desdeFinal, hasta: hastaFinal });
    setBorrador(null);
    setOpen(false);
  };

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      <div ref={ref} className="inline-flex items-center gap-1" role="group" aria-label="Periodo">
        <button
          type="button"
          onClick={() => onCambiarPeriodo(desplazarPeriodo(periodo, -1, hoy))}
          aria-label={etiquetaFlecha(periodo.modo, "anterior")}
          className="glass-chip grid size-8 place-items-center text-[10px] text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:opacity-30"
        >
          ◀
        </button>

        <button
          type="button"
          popoverTarget={idPanel}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-controls={idPanel}
          aria-label={`Cambiar periodo: ${etiquetaPeriodo(periodo, hoy)}`}
          className="glass-chip inline-flex h-8 min-w-36 items-center justify-center gap-1.5 px-3 text-xs font-semibold tabular-nums text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          <span>{etiquetaPeriodo(periodo, hoy)}</span>
          <svg
            viewBox="0 0 24 24"
            aria-hidden
            className={`size-3 shrink-0 text-text-muted transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <button
          type="button"
          onClick={() => onCambiarPeriodo(desplazarPeriodo(periodo, 1, hoy))}
          disabled={enHoy}
          aria-label={etiquetaFlecha(periodo.modo, "siguiente")}
          className="glass-chip grid size-8 place-items-center text-[10px] text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:opacity-30"
        >
          ▶
        </button>

        <div
          ref={panelRef}
          id={idPanel}
          popover="auto"
          role="dialog"
          aria-label="Seleccionar periodo"
          className="glass-pop w-72 rounded-2xl p-3 text-text"
        >
          {open && (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Atajos de periodo">
                {atajos.map((a) => {
                  const activo =
                    periodo.desde === a.periodo.desde &&
                    periodo.hasta === a.periodo.hasta &&
                    periodo.modo === a.periodo.modo;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      aria-pressed={activo}
                      onClick={() => {
                        onCambiarPeriodo(a.periodo);
                        setBorrador(null);
                        setOpen(false);
                      }}
                      className={`px-2.5 py-1.5 text-left text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${
                        activo ? "glass-chip-activo text-text" : "glass-chip text-text"
                      }`}
                    >
                      {a.etiqueta}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={aplicarRango} className="flex flex-col gap-2 border-t border-border pt-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-[.08em] text-text-muted">Rango libre</div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-1">
                    <label htmlFor={idDesde} className="text-[11px] font-medium text-text-muted">
                      Desde
                    </label>
                    <input
                      id={idDesde}
                      type="date"
                      value={borradorDesde}
                      max={hoy}
                      onChange={(e) => setBorrador({ base: claveActual, desde: e.target.value, hasta: borradorHasta })}
                      className="h-8 w-full px-2 text-xs font-semibold text-text"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor={idHasta} className="text-[11px] font-medium text-text-muted">
                      Hasta
                    </label>
                    <input
                      id={idHasta}
                      type="date"
                      value={borradorHasta}
                      max={hoy}
                      onChange={(e) => setBorrador({ base: claveActual, desde: borradorDesde, hasta: e.target.value })}
                      className="h-8 w-full px-2 text-xs font-semibold text-text"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={!borradorDesde || !borradorHasta}
                  className="boton-3d mt-0.5 h-8 w-full bg-brand-400 px-3 text-xs font-semibold text-brand-950 hover:bg-brand-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:opacity-40"
                >
                  Aplicar
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      {mostrarAgrupar && agrupar && onCambiarAgrupar && (
        <div
          data-sin-transicion
          className="tira-3d glass-chip inline-flex shrink-0 rounded-lg p-1"
          role="group"
          aria-label="Agrupar por"
        >
          {AGRUPAR.map(([v, l]) => (
            <button
              key={v}
              type="button"
              aria-pressed={agrupar === v}
              onClick={() => onCambiarAgrupar(v)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 motion-reduce:transition-none ${
                agrupar === v ? "pestana-activa" : "text-text-muted hover:text-text"
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
