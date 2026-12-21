"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Esqueleto } from "./Cargando";
import { ErrorCarga } from "./ErrorCarga";
import { MetricasGrafica, type SerieMetricas } from "./MetricasGrafica";
import {
  SelectorPeriodoEquipo,
  periodoPorDefecto,
  type PeriodoEquipo,
} from "./SelectorPeriodoEquipo";
import { hoyISO, type Operario } from "@/lib/types";
import {
  claveDe,
  type Agrupar,
  type PuntoEquipo,
  type RespuestaMetricasEquipo,
  type ResumenTecnico,
} from "@/lib/metricas-equipo";
import { usePopover } from "@/lib/usePopover";

// ─── Métricas del equipo (solo supervisores) ─────────────────────────────────
// Lo que Ángel llevaba en sus Excels: tiempo fichado, OF finalizadas, minutos
// por OF e incidencias de planteamiento, del equipo y de cada técnico.

type Pestana = "general" | "operario" | "incidencias" | "incidenciasOperario";
type ModoTiempo = "horas" | "pct";
type ModoIncidenciasOp = "minutos" | "ofs";
type ColumnaOrdenInc = "tecnico" | "ofs" | "incidencias" | "pct" | "minutos" | "minPorInc";

const PESTANAS: readonly (readonly [Pestana, string])[] = [
  ["general", "Tiempos general"],
  ["operario", "Tiempos por operario"],
  ["incidencias", "Incidencias"],
  ["incidenciasOperario", "Incidencias por operario"],
];

const COLOR_TIEMPO = "var(--fase-planteando-relleno)";
const COLOR_OF = "var(--fase-listo-relleno)";
const COLOR_EFICIENCIA = "var(--fase-revision-relleno)";
const COLOR_INCIDENCIA = "var(--fase-devuelta-relleno)";
const COLOR_OTROS = "var(--border-strong)";

const PALETA_TECNICOS = [
  "var(--fase-planteando-relleno)",
  "var(--fase-listo-relleno)",
  "var(--fase-revision-relleno)",
  "var(--fase-devuelta-relleno)",
  "var(--fase-parado-relleno)",
  "var(--bloque-documentos)",
  "var(--bloque-comentario)",
  "var(--tramo-ajustado)",
] as const;

const UNIDAD_CORTO: Record<Agrupar, string> = { dia: "día", semana: "sem.", mes: "mes" };

const num = (n: number | null | undefined, decimales = 1) =>
  n === null || n === undefined ? "—" : n.toLocaleString("es-ES", { maximumFractionDigits: decimales });
const horas = (min: number) => Math.round((min / 60) * 10) / 10;
const redondear1 = (n: number) => Math.round(n * 10) / 10;
const fechaUtc = (iso: string) => new Date(`${iso}T12:00:00Z`);
const normalizarSubfamilia = (s: string | null) => s?.trim() || "Sin subfamilia";

const fmtHoras = (v: number) => `${num(v, 1)} h`;
const fmtPct = (v: number) => `${num(v, 1)} %`;
const fmtEntero = (v: number) => num(v, 0);
const fmtMinOf = (v: number) => `${num(v, 1)} min/OF`;
const fmtMinutos = (v: number) => `${num(v, 0)} min`;
const fmtEjeMiles = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: 0 });
const fmtEjePct = (v: number) => `${v} %`;

/** Días sombreados (fines de semana y festivos de empresa), solo en vista diaria. */
function diasSombreados(agrupar: Agrupar, puntos: readonly PuntoEquipo[], festivos: readonly string[]): ReadonlySet<string> {
  if (agrupar !== "dia") return new Set();
  const s = new Set<string>(festivos);
  for (const p of puntos) {
    const dow = fechaUtc(p.clave).getUTCDay();
    if (dow === 0 || dow === 6) s.add(p.clave);
  }
  return s;
}

/** Cómo se lee un punto: corto en el eje, largo con día de la semana en el tooltip («sáb 17/01»). */
function etiquetaDe(agrupar: Agrupar, festivos: ReadonlySet<string>, anioActual: string) {
  return (clave: string, largo: boolean) => {
    if (agrupar === "mes") {
      return fechaUtc(`${clave}-15`).toLocaleDateString("es-ES", {
        month: largo ? "long" : "short",
        year: largo ? "numeric" : "2-digit",
        timeZone: "UTC",
      });
    }
    const d = fechaUtc(clave);
    const ddMm = d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
    if (agrupar === "semana") {
      return largo
        ? `Semana del ${d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`
        : `sem. ${ddMm}`;
    }
    if (!largo) return ddMm;
    const diaSem = d.toLocaleDateString("es-ES", { weekday: "short", timeZone: "UTC" }).replace(".", "");
    const sufijoAnio = clave.slice(0, 4) !== anioActual ? `/${clave.slice(2, 4)}` : "";
    const sufijoFestivo = festivos.has(clave) ? " · festivo" : "";
    return `${diaSem} ${ddMm}${sufijoAnio}${sufijoFestivo}`;
  };
}

export function MetricasEquipoView({ operarios }: { operarios: Operario[] }) {
  const hoy = hoyISO();
  const anioActual = hoy.slice(0, 4);
  const [periodo, setPeriodo] = useState<PeriodoEquipo>(() => periodoPorDefecto(hoy));
  const [agrupar, setAgrupar] = useState<Agrupar>("dia");
  const [pestana, setPestana] = useState<Pestana>("general");
  const [intento, setIntento] = useState(0);
  const clave = JSON.stringify([periodo.desde, periodo.hasta, agrupar, intento]);
  const [resultado, setResultado] = useState<{ clave: string; datos: RespuestaMetricasEquipo } | null>(null);
  const [fallo, setFallo] = useState<{ clave: string; estado: number } | null>(null);

  // Alto real disponible bajo la cabecera, como MetricasView.tsx.
  const contenedor = useRef<HTMLDivElement>(null);
  const [alto, setAlto] = useState<number>();
  useEffect(() => {
    const elemento = contenedor.current;
    if (!elemento) return;
    const medir = () => setAlto(Math.max(480, Math.floor(window.innerHeight - elemento.getBoundingClientRect().top - 12)));
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, []);

  useEffect(() => {
    const controlador = new AbortController();
    const q = new URLSearchParams({ desde: periodo.desde, hasta: periodo.hasta, agrupar });
    fetch(`/api/metricas-equipo?${q}`, { cache: "no-store", signal: controlador.signal })
      .then(async (r) => {
        if (!r.ok) throw Object.assign(new Error(String(r.status)), { estado: r.status });
        const datos = (await r.json()) as RespuestaMetricasEquipo;
        if (!controlador.signal.aborted) {
          setResultado({ clave, datos });
          setFallo(null);
        }
      })
      .catch((e: Error & { estado?: number }) => {
        if (!controlador.signal.aborted) setFallo({ clave, estado: e.estado ?? 0 });
      });
    return () => controlador.abort();
  }, [periodo.desde, periodo.hasta, agrupar, clave]);

  const error = fallo?.clave === clave ? fallo.estado : null;
  const datos = error === null ? resultado?.datos ?? null : null;
  const actualizando = !!datos && resultado?.clave !== clave;

  const operariosPorId = useMemo(() => new Map(operarios.map((o) => [o.id, o])), [operarios]);
  const tecnicosMeta = useMemo(() => {
    const mapa = new Map<string, { nombre: string; color: string; activo: boolean }>();
    datos?.tecnicos.forEach((t, i) => {
      const op = t.operarioId ? operariosPorId.get(t.operarioId) : undefined;
      mapa.set(t.empleado, {
        nombre: t.nombre || op?.nombre || t.empleado,
        color: op?.color ?? PALETA_TECNICOS[i % PALETA_TECNICOS.length],
        activo: t.activo,
      });
    });
    return mapa;
  }, [datos, operariosPorId]);

  const nombre = (empleado: string) => tecnicosMeta.get(empleado)?.nombre ?? empleado;
  const color = (empleado: string, i: number) =>
    tecnicosMeta.get(empleado)?.color ?? PALETA_TECNICOS[i % PALETA_TECNICOS.length];
  const esHistorico = (empleado: string) => tecnicosMeta.get(empleado)?.activo === false;

  const mensajeError =
    error === 403
      ? "Esta pantalla es solo para supervisores."
      : error === 503
        ? "RPS no contesta ahora mismo. Vuelve a probar en un rato."
        : "No se pudieron cargar las métricas del equipo.";

  const festivosSet = useMemo(() => new Set(datos?.metricas.festivos ?? []), [datos]);
  const sombreados = useMemo(
    () => (datos ? diasSombreados(datos.metricas.agrupar, datos.metricas.general, datos.metricas.festivos) : new Set<string>()),
    [datos],
  );
  const et = useMemo(
    () => etiquetaDe(datos?.metricas.agrupar ?? agrupar, festivosSet, anioActual),
    [datos?.metricas.agrupar, agrupar, festivosSet, anioActual],
  );

  return (
    <div
      ref={contenedor}
      className="flex min-h-0 flex-col gap-2 overflow-y-auto text-text"
      style={{ height: alto ? `${alto}px` : "calc(100dvh - 100px)" }}
    >
      {/* Cabecera común en una sola fila */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <h2 className="whitespace-nowrap text-base font-bold tracking-tight">
              Equipo <span className="font-medium text-text-muted">· OT</span>
            </h2>
            <AyudaDefiniciones />
          </div>

          <div
            data-sin-transicion
            className="tira-3d glass-chip inline-flex shrink-0 rounded-lg p-1"
            role="tablist"
            aria-label="Apartados de métricas del equipo"
          >
            {PESTANAS.map(([v, l]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={pestana === v}
                onClick={() => setPestana(v)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 motion-reduce:transition-none ${
                  pestana === v ? "pestana-activa" : "text-text-muted hover:text-text"
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="ml-auto">
          <SelectorPeriodoEquipo
            periodo={periodo}
            hoy={hoy}
            onCambiarPeriodo={setPeriodo}
            agrupar={agrupar}
            onCambiarAgrupar={setAgrupar}
            mostrarAgrupar
          />
        </div>
      </header>

      {error !== null && <ErrorCarga mensaje={mensajeError} onReintentar={() => setIntento((v) => v + 1)} />}
      {!datos && error === null && <Cargando />}
      {datos && (
        <div
          role="tabpanel"
          aria-busy={actualizando}
          className={`flex min-h-0 flex-1 flex-col gap-2 pb-1 transition-opacity duration-200 motion-reduce:transition-none ${
            actualizando ? "opacity-55 delay-150" : "opacity-100"
          }`}
        >
          {pestana === "general" && <TiemposGeneral datos={datos} et={et} sombreados={sombreados} />}
          {pestana === "operario" && (
            <TiemposPorOperario
              datos={datos}
              et={et}
              sombreados={sombreados}
              nombre={nombre}
              color={color}
              esHistorico={esHistorico}
            />
          )}
          {pestana === "incidencias" && <Incidencias datos={datos} et={et} sombreados={sombreados} />}
          {pestana === "incidenciasOperario" && (
            <IncidenciasPorOperario
              datos={datos}
              et={et}
              sombreados={sombreados}
              nombre={nombre}
              color={color}
              esHistorico={esHistorico}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** «?» discreto en la cabecera: sustituye al párrafo explicativo permanente. */
function AyudaDefiniciones() {
  const { open, ref, panelRef, idPanel } = usePopover<HTMLDivElement>({
    colocar: (caja, panel) => {
      const anchoVentana = document.documentElement.getBoundingClientRect().width;
      const anchoPanel = Math.min(320, anchoVentana - 16);
      panel.style.top = `${caja.bottom + 6}px`;
      panel.style.left = `${Math.max(8, Math.min(caja.left, anchoVentana - anchoPanel - 8))}px`;
    },
  });
  const resumen =
    "OF finalizadas: listas para Producción, del técnico que las planteó. % jornada: sobre 7,5 h por técnico y día fichado. Incidencia: error de planteamiento apuntado por taller.";
  return (
    <div ref={ref} className="relative inline-flex">
      <button
        type="button"
        popoverTarget={idPanel}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={idPanel}
        aria-label="Definiciones de las métricas"
        title={resumen}
        className="glass-chip grid size-6 place-items-center text-[11px] font-bold text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
      >
        ?
      </button>
      <div
        ref={panelRef}
        id={idPanel}
        popover="auto"
        role="dialog"
        aria-label="Cómo se calculan las métricas"
        className="glass-pop w-80 max-w-[90vw] rounded-2xl p-3 text-xs leading-relaxed text-text"
      >
        {open && (
          <dl className="flex flex-col gap-2">
            <div>
              <dt className="font-semibold text-text">OF finalizadas</dt>
              <dd className="text-text-muted">OF listas para Producción, atribuidas al técnico que las planteó.</dd>
            </div>
            <div>
              <dt className="font-semibold text-text">% de jornada</dt>
              <dd className="text-text-muted">Minutos fichados en tareas de OT sobre 7,5 h por técnico y día con fichaje.</dd>
            </div>
            <div>
              <dt className="font-semibold text-text">Minutos por OF</dt>
              <dd className="text-text-muted">Tiempo fichado ÷ OF finalizadas. Sin OF o sin fichaje queda en blanco.</dd>
            </div>
            <div>
              <dt className="font-semibold text-text">Incidencia</dt>
              <dd className="text-text-muted">Error de planteamiento apuntado por el taller en RPS.</dd>
            </div>
            <div>
              <dt className="font-semibold text-text">Otros / sin autor</dt>
              <dd className="text-text-muted">OF e incidencias sin técnico de OT asignado; no entran en el total de eficiencia del equipo.</dd>
            </div>
          </dl>
        )}
      </div>
    </div>
  );
}

// ─── Pestaña 1: Tiempos general ──────────────────────────────────────────────

function TiemposGeneral({
  datos,
  et,
  sombreados,
}: {
  datos: RespuestaMetricasEquipo;
  et: (clave: string, largo: boolean) => string;
  sombreados: ReadonlySet<string>;
}) {
  const { metricas: m } = datos;
  const [modoTiempo, setModoTiempo] = useState<ModoTiempo>("horas");
  const unidad = UNIDAD_CORTO[m.agrupar];

  const puntosActivosTiempo = m.general.filter((p) => p.minutos > 0);
  const puntosLaborables = m.general.filter((p) => !sombreados.has(p.clave) || p.ofs > 0 || p.minutos > 0);
  const mediaHoras = puntosActivosTiempo.length > 0 ? horas(m.total.minutos) / puntosActivosTiempo.length : null;
  const mediaOfs = puntosLaborables.length > 0 ? m.total.ofs / puntosLaborables.length : null;
  const eficienciasValidas = m.general.map((p) => p.eficiencia).filter((v): v is number => v !== null);
  const minEf = eficienciasValidas.length > 0 ? Math.min(...eficienciasValidas) : null;
  const maxEf = eficienciasValidas.length > 0 ? Math.max(...eficienciasValidas) : null;

  const serie = (f: (p: PuntoEquipo) => number | null) =>
    m.general.map((p) => ({ mes: p.clave, valores: [f(p)] }));

  return (
    <>
      <div className="grid shrink-0 grid-cols-2 gap-2 xl:grid-cols-4">
        <Tile
          titulo="Horas fichadas"
          valor={`${num(horas(m.total.minutos))} h`}
          sub={mediaHoras !== null ? `Media ${num(mediaHoras)} h/${unidad}` : "Sin fichajes"}
          ayuda={`Tiempo fichado en RPS por técnicos de OT (incluye revisión). ${m.total.diasPersona} jornadas-persona en el periodo.`}
        />
        <Tile
          titulo="% de jornada"
          valor={m.total.pctJornada === null ? "—" : `${num(m.total.pctJornada)} %`}
          sub={m.total.diasPersona > 0 ? `${m.total.diasPersona} jornadas · base 7,5 h` : "Sin fichajes"}
          ayuda="Horas fichadas ÷ (7,5 h × técnicos que ficharon cada día)."
        />
        <Tile
          titulo="OF finalizadas"
          valor={num(m.total.ofs, 0)}
          sub={
            mediaOfs !== null
              ? `Media ${num(mediaOfs)}/${unidad}${m.otros.ofs > 0 ? ` · +${num(m.otros.ofs, 0)} otros` : ""}`
              : m.otros.ofs > 0
                ? `+${num(m.otros.ofs, 0)} sin técnico`
                : "Sin OF finalizadas"
          }
          ayuda="OF distintas del equipo listas para Producción en el periodo."
        />
        <Tile
          titulo="Minutos por OF"
          valor={num(m.total.eficiencia)}
          sub={
            minEf !== null && maxEf !== null && eficienciasValidas.length > 1
              ? `Entre ${num(minEf)} y ${num(maxEf)} min/OF`
              : "Tiempo fichado ÷ OF"
          }
          ayuda="Minutos fichados por el equipo ÷ OF finalizadas. Cuanto menos, mejor."
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <Panel
          titulo={modoTiempo === "horas" ? "Horas fichadas" : "% de jornada"}
          accion={
            <TiraCompacta
              opciones={[["horas", "Horas"], ["pct", "% jornada"]]}
              valor={modoTiempo}
              onCambiar={setModoTiempo}
              etiqueta="Medida de tiempo"
            />
          }
        >
          <MetricasGrafica
            titulo={modoTiempo === "horas" ? "Horas fichadas" : "% de jornada"}
            etiqueta={et}
            series={[{ etiqueta: modoTiempo === "horas" ? "Horas" : "% jornada", color: COLOR_TIEMPO }]}
            puntos={serie((p) => (modoTiempo === "horas" ? (p.diasPersona > 0 ? horas(p.minutos) : null) : p.pctJornada))}
            mostrarLeyenda={false}
            sombreados={sombreados}
            formatearValor={modoTiempo === "horas" ? fmtHoras : fmtPct}
            formatearEje={modoTiempo === "pct" ? fmtEjePct : undefined}
            llenar
          />
        </Panel>

        <Panel titulo="OF finalizadas" extra={mediaOfs !== null ? `Media ${num(mediaOfs)}/${unidad}` : undefined}>
          <MetricasGrafica
            titulo="OF finalizadas"
            tipo="columnas"
            etiqueta={et}
            series={[{ etiqueta: "OF", color: COLOR_OF }]}
            puntos={serie((p) => p.ofs)}
            mostrarLeyenda={false}
            sombreados={sombreados}
            referencia={mediaOfs !== null ? { valor: redondear1(mediaOfs), etiqueta: `Media ${num(mediaOfs)}` } : null}
            formatearValor={fmtEntero}
            llenar
          />
        </Panel>

        <Panel
          titulo="Minutos por OF"
          extra={m.total.eficiencia !== null ? `Media ${num(m.total.eficiencia)} min/OF` : undefined}
        >
          <MetricasGrafica
            titulo="Minutos por OF"
            etiqueta={et}
            series={[{ etiqueta: "Min/OF", color: COLOR_EFICIENCIA }]}
            puntos={serie((p) => p.eficiencia)}
            mostrarLeyenda={false}
            sombreados={sombreados}
            referencia={
              m.total.eficiencia !== null
                ? { valor: m.total.eficiencia, etiqueta: `Media ${num(m.total.eficiencia)}` }
                : null
            }
            formatearValor={fmtMinOf}
            llenar
          />
        </Panel>
      </div>
    </>
  );
}

// ─── Pestaña 2: Tiempos por operario ─────────────────────────────────────────

function TiemposPorOperario({
  datos,
  et,
  sombreados,
  nombre,
  color,
  esHistorico,
}: {
  datos: RespuestaMetricasEquipo;
  et: (clave: string, largo: boolean) => string;
  sombreados: ReadonlySet<string>;
  nombre: (e: string) => string;
  color: (e: string, i: number) => string;
  esHistorico: (e: string) => boolean;
}) {
  const { metricas: m } = datos;
  const [modoTiempo, setModoTiempo] = useState<ModoTiempo>("horas");
  const clavePeriodo = `${m.periodo.desde}|${m.periodo.hasta}`;

  const codigos = useMemo(() => m.tecnicos.map((t) => t.empleado), [m.tecnicos]);
  const activosPeriodo = useMemo(
    () => new Set(m.tecnicos.filter((t) => t.minutos > 0 || t.ofs > 0).map((t) => t.empleado)),
    [m.tecnicos],
  );
  // Por defecto solo los técnicos con actividad en el periodo; se reinicia al cambiar de periodo.
  const [seleccion, setSeleccion] = useState<{ clave: string; elegidos: ReadonlySet<string> } | null>(null);
  const elegidosSet = seleccion?.clave === clavePeriodo ? seleccion.elegidos : activosPeriodo;

  const alternar = (empleado: string) => {
    const siguiente = new Set(elegidosSet);
    if (siguiente.has(empleado)) siguiente.delete(empleado);
    else siguiente.add(empleado);
    setSeleccion({ clave: clavePeriodo, elegidos: siguiente });
  };
  const marcarTodos = () => setSeleccion({ clave: clavePeriodo, elegidos: new Set(codigos) });
  const marcarConActividad = () => setSeleccion({ clave: clavePeriodo, elegidos: new Set(activosPeriodo) });

  const elegidos = codigos.filter((c) => elegidosSet.has(c));
  const todosMarcados = codigos.length > 0 && elegidos.length === codigos.length;
  const igualConActividad =
    elegidos.length === activosPeriodo.size && elegidos.every((c) => activosPeriodo.has(c));

  const series: SerieMetricas[] = elegidos.map((c) => ({
    etiqueta: nombre(c),
    color: color(c, codigos.indexOf(c)),
  }));
  const puntos = (f: (p: PuntoEquipo) => number | null) =>
    m.general.map((g, i) => ({
      mes: g.clave,
      valores: elegidos.map((c) => {
        const p = m.porTecnico[c]?.[i];
        return p ? f(p) : null;
      }),
    }));

  const filasResumen = m.tecnicos.filter((t) => elegidosSet.has(t.empleado));

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Técnicos que se comparan">
          {codigos.map((c, i) => {
            const marcado = elegidosSet.has(c);
            const conActividad = activosPeriodo.has(c);
            const col = color(c, i);
            return (
              <button
                key={c}
                type="button"
                aria-pressed={marcado}
                onClick={() => alternar(c)}
                title={
                  !conActividad
                    ? `${nombre(c)} · sin actividad en este periodo`
                    : esHistorico(c)
                      ? `${nombre(c)} · técnico histórico`
                      : nombre(c)
                }
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${
                  marcado
                    ? "glass-chip-activo font-semibold text-text"
                    : conActividad
                      ? "glass-chip font-semibold text-text-muted hover:text-text"
                      : "rounded-full bg-transparent font-normal text-text-muted hover:bg-surface-2 hover:text-text"
                }`}
              >
                <i
                  aria-hidden
                  className={`size-2 shrink-0 rounded-full border-[1.5px] ${!marcado && !conActividad ? "opacity-45" : ""}`}
                  style={{ borderColor: col, background: marcado ? col : "transparent" }}
                />
                <span>{nombre(c)}</span>
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={marcarTodos}
            disabled={todosMarcados}
            className="glass-chip px-2.5 py-1 text-[11px] font-semibold text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:opacity-40"
          >
            Todos
          </button>
          <button
            type="button"
            onClick={marcarConActividad}
            disabled={igualConActividad}
            className="glass-chip px-2.5 py-1 text-[11px] font-semibold text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:opacity-40"
          >
            Solo con actividad
          </button>
        </div>
      </div>

      {/* Tabla resumen compacta debajo de los chips */}
      <Panel titulo="Resumen del periodo" alto="auto">
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead className="text-[10px] uppercase tracking-[.08em] text-text-muted">
              <tr>
                <th scope="col" className="py-1 text-left font-semibold">Técnico</th>
                <th scope="col" className="py-1 text-right font-semibold">Horas</th>
                <th scope="col" className="py-1 text-right font-semibold">% jornada</th>
                <th scope="col" className="py-1 text-right font-semibold">OF</th>
                <th scope="col" className="py-1 text-right font-semibold">Min/OF</th>
              </tr>
            </thead>
            <tbody>
              {filasResumen.map((t) => {
                const col = color(t.empleado, codigos.indexOf(t.empleado));
                return (
                  <tr key={t.empleado} className="border-t border-border">
                    <th scope="row" className="py-1 text-left font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <i aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: col }} />
                        <span>{nombre(t.empleado)}</span>
                      </span>
                    </th>
                    <td className="py-1 text-right">{num(horas(t.minutos))}</td>
                    <td className="py-1 text-right">{t.pctJornada === null ? "—" : `${num(t.pctJornada)} %`}</td>
                    <td className="py-1 text-right">{num(t.ofs, 0)}</td>
                    <td className="py-1 text-right">{num(t.eficiencia)}</td>
                  </tr>
                );
              })}
              <tr
                className="border-t border-border text-text-muted"
                title="OF sin técnico de OT asignado (otras secciones o sin autor); no se leen sus fichajes."
              >
                <th scope="row" className="py-1 text-left font-medium">
                  Otros / sin autor
                </th>
                <td className="py-1 text-right">—</td>
                <td className="py-1 text-right">—</td>
                <td className="py-1 text-right">{num(m.otros.ofs, 0)}</td>
                <td className="py-1 text-right">—</td>
              </tr>
              <tr
                className="border-t border-border-strong font-bold"
                title="Totales de los técnicos de OT (sin «Otros / sin autor»)."
              >
                <th scope="row" className="py-1 text-left font-bold">Equipo</th>
                <td className="py-1 text-right">{num(horas(m.total.minutos))}</td>
                <td className="py-1 text-right">{m.total.pctJornada === null ? "—" : `${num(m.total.pctJornada)} %`}</td>
                <td className="py-1 text-right">{num(m.total.ofs, 0)}</td>
                <td className="py-1 text-right">{num(m.total.eficiencia)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>

      {elegidos.length === 0 ? (
        <Panel titulo="Evolución por técnico" alto="auto">
          <Vacio>Elige al menos un técnico arriba para ver sus gráficas.</Vacio>
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <Panel
            titulo={modoTiempo === "horas" ? "Horas fichadas" : "% de jornada"}
            accion={
              <TiraCompacta
                opciones={[["horas", "Horas"], ["pct", "% jornada"]]}
                valor={modoTiempo}
                onCambiar={setModoTiempo}
                etiqueta="Medida de tiempo"
              />
            }
          >
            <MetricasGrafica
              titulo={`${modoTiempo === "horas" ? "Horas fichadas" : "% de jornada"} por técnico`}
              etiqueta={et}
              series={series}
              puntos={puntos((p) => (modoTiempo === "horas" ? (p.diasPersona > 0 ? horas(p.minutos) : null) : p.pctJornada))}
              mostrarLeyenda={false}
              sombreados={sombreados}
              formatearValor={modoTiempo === "horas" ? fmtHoras : fmtPct}
              formatearEje={modoTiempo === "pct" ? fmtEjePct : undefined}
              llenar
            />
          </Panel>

          <Panel titulo="OF finalizadas">
            <MetricasGrafica
              titulo="OF finalizadas por técnico"
              tipo="columnas"
              etiqueta={et}
              series={series}
              puntos={puntos((p) => p.ofs)}
              mostrarLeyenda={false}
              sombreados={sombreados}
              formatearValor={fmtEntero}
              llenar
            />
          </Panel>

          <Panel titulo="Minutos por OF">
            <MetricasGrafica
              titulo="Minutos por OF por técnico"
              etiqueta={et}
              series={series}
              puntos={puntos((p) => p.eficiencia)}
              mostrarLeyenda={false}
              sombreados={sombreados}
              formatearValor={fmtMinOf}
              llenar
            />
          </Panel>
        </div>
      )}
    </>
  );
}

// ─── Pestaña 3: Incidencias ──────────────────────────────────────────────────

interface FiltroFamilia {
  familia: string;
  subfamilia?: string;
}

function Incidencias({
  datos,
  et,
  sombreados,
}: {
  datos: RespuestaMetricasEquipo;
  et: (clave: string, largo: boolean) => string;
  sombreados: ReadonlySet<string>;
}) {
  const { metricas: m } = datos;
  const [filtroRaw, setFiltro] = useState<FiltroFamilia | null>(null);
  const [abiertas, setAbiertas] = useState<ReadonlySet<string>>(new Set());

  // Si cambia el periodo y la familia elegida ya no existe, se limpia sin efecto.
  const filtro = useMemo(() => {
    if (!filtroRaw) return null;
    const fam = m.familias.find((f) => f.familia === filtroRaw.familia);
    if (!fam) return null;
    if (filtroRaw.subfamilia && !fam.subfamilias.some((s) => s.subfamilia === filtroRaw.subfamilia)) {
      return { familia: fam.familia };
    }
    return filtroRaw;
  }, [filtroRaw, m.familias]);

  const incidenciasFiltradas = useMemo(() => {
    if (!filtro) return m.incidencias;
    return m.incidencias.filter(
      (i) =>
        i.familia === filtro.familia &&
        (!filtro.subfamilia || normalizarSubfamilia(i.subfamilia) === filtro.subfamilia),
    );
  }, [m.incidencias, filtro]);

  const { puntosOfs, puntosMin, totalOfsInc, totalMinInc } = useMemo(() => {
    const porClave = new Map<string, { ordenes: Set<string>; minutos: number }>();
    const todasOrdenes = new Set<string>();
    let sumaMin = 0;
    for (const inc of incidenciasFiltradas) {
      todasOrdenes.add(inc.orden);
      sumaMin += inc.minutos;
      const k = claveDe(inc.fecha, m.agrupar);
      const bucket = porClave.get(k) ?? { ordenes: new Set<string>(), minutos: 0 };
      bucket.ordenes.add(inc.orden);
      bucket.minutos += inc.minutos;
      porClave.set(k, bucket);
    }
    return {
      puntosOfs: m.general.map((p) => ({ mes: p.clave, valores: [porClave.get(p.clave)?.ordenes.size ?? 0] })),
      puntosMin: m.general.map((p) => ({
        mes: p.clave,
        valores: [redondear1(porClave.get(p.clave)?.minutos ?? 0)],
      })),
      totalOfsInc: todasOrdenes.size,
      totalMinInc: redondear1(sumaMin),
    };
  }, [incidenciasFiltradas, m.general, m.agrupar]);

  const totalOfsFinalizadas = m.total.ofs + m.otros.ofs;
  const totalIncPeriodo = useMemo(() => new Set(m.incidencias.map((i) => i.orden)).size, [m.incidencias]);
  const pctSobreFinalizadas =
    totalOfsFinalizadas > 0 ? redondear1((totalOfsInc / totalOfsFinalizadas) * 100) : null;
  const minPorInc = totalOfsInc > 0 ? redondear1(totalMinInc / totalOfsInc) : null;
  const maxFamiliaN = Math.max(1, ...m.familias.map((f) => f.n));

  const alternarAbierta = (familia: string) =>
    setAbiertas((prev) => {
      const n = new Set(prev);
      if (n.has(familia)) n.delete(familia);
      else n.add(familia);
      return n;
    });

  const alternarFiltro = (nuevo: FiltroFamilia) =>
    setFiltro((actual) =>
      actual && actual.familia === nuevo.familia && actual.subfamilia === nuevo.subfamilia ? null : nuevo,
    );

  const etiquetaFiltro = filtro
    ? filtro.subfamilia
      ? `${filtro.familia} · ${filtro.subfamilia}`
      : filtro.familia
    : null;

  return (
    <>
      <div className="grid shrink-0 grid-cols-1 gap-2 sm:grid-cols-3">
        <Tile
          titulo="OF con incidencia"
          valor={num(totalOfsInc, 0)}
          sub={
            filtro
              ? `de ${num(totalIncPeriodo, 0)} en el periodo`
              : m.otros.incidencias > 0
                ? `${num(m.total.incidencias, 0)} equipo · ${num(m.otros.incidencias, 0)} otros`
                : "Errores de planteamiento"
          }
          ayuda="OF distintas con error de planteamiento apuntado por taller en el periodo."
        />
        <Tile
          titulo="Minutos de incidencia"
          valor={`${num(totalMinInc, 0)} min`}
          sub={
            minPorInc !== null
              ? `${num(horas(totalMinInc))} h · ${num(minPorInc)} min/OF`
              : "Sin tiempo improductivo"
          }
          ayuda="Tiempo que el taller fichó como improductivo por esos errores."
        />
        <Tile
          titulo="% sobre finalizadas"
          valor={pctSobreFinalizadas === null ? "—" : `${num(pctSobreFinalizadas)} %`}
          sub={totalOfsFinalizadas > 0 ? `sobre ${num(totalOfsFinalizadas, 0)} OF finalizadas` : "Sin OF finalizadas"}
          ayuda="OF con incidencia ÷ OF finalizadas del periodo."
        />
      </div>

      {etiquetaFiltro && (
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setFiltro(null)}
            aria-label={`Quitar filtro de familia ${etiquetaFiltro}`}
            className="glass-chip-activo inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          >
            <span>Familia: {etiquetaFiltro}</span>
            <span aria-hidden className="text-text-muted">×</span>
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <Panel titulo="OF con incidencia" extra={etiquetaFiltro ?? undefined}>
          <MetricasGrafica
            titulo="OF con incidencia"
            tipo="columnas"
            etiqueta={et}
            series={[{ etiqueta: "OF", color: COLOR_INCIDENCIA }]}
            puntos={puntosOfs}
            mostrarLeyenda={false}
            sombreados={sombreados}
            formatearValor={fmtEntero}
            textoVacio="Sin incidencias en este periodo."
            llenar
          />
        </Panel>

        <Panel titulo="Minutos de incidencia" extra={etiquetaFiltro ?? undefined}>
          <MetricasGrafica
            titulo="Minutos de incidencia"
            tipo="columnas"
            etiqueta={et}
            series={[{ etiqueta: "Minutos", color: COLOR_INCIDENCIA }]}
            puntos={puntosMin}
            mostrarLeyenda={false}
            sombreados={sombreados}
            formatearValor={fmtMinutos}
            formatearEje={fmtEjeMiles}
            textoVacio="Sin incidencias en este periodo."
            llenar
          />
        </Panel>
      </div>

      <Panel titulo="Por familia y subfamilia" extra="Pulsa una fila para filtrar las gráficas" alto="auto">
        {m.familias.length === 0 ? (
          <Vacio>Sin incidencias en este periodo.</Vacio>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead className="text-[10px] uppercase tracking-[.08em] text-text-muted">
                <tr>
                  <th scope="col" className="py-1 text-left font-semibold">Familia / subfamilia</th>
                  <th scope="col" className="w-1/3 py-1 text-left font-semibold">Peso</th>
                  <th scope="col" className="w-16 py-1 text-right font-semibold">OF</th>
                  <th scope="col" className="w-16 py-1 text-right font-semibold">%</th>
                  <th scope="col" className="w-24 py-1 text-right font-semibold">Minutos</th>
                </tr>
              </thead>
              <tbody>
                {m.familias.map((f) => {
                  const abierta = abiertas.has(f.familia);
                  const activaFam = filtro?.familia === f.familia && !filtro.subfamilia;
                  const pctFam = totalIncPeriodo > 0 ? (f.n / totalIncPeriodo) * 100 : null;
                  const tieneSubs = f.subfamilias.length > 0;
                  return (
                    <FilaFamiliaGrupo
                      key={f.familia}
                      familia={f}
                      abierta={abierta}
                      activaFam={activaFam}
                      subActiva={filtro?.familia === f.familia ? filtro.subfamilia : undefined}
                      pctFam={pctFam}
                      totalIncPeriodo={totalIncPeriodo}
                      maxFamiliaN={maxFamiliaN}
                      tieneSubs={tieneSubs}
                      onAlternarAbierta={() => alternarAbierta(f.familia)}
                      onElegirFamilia={() => alternarFiltro({ familia: f.familia })}
                      onElegirSubfamilia={(subfamilia) => alternarFiltro({ familia: f.familia, subfamilia })}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}

function FilaFamiliaGrupo({
  familia: f,
  abierta,
  activaFam,
  subActiva,
  pctFam,
  totalIncPeriodo,
  maxFamiliaN,
  tieneSubs,
  onAlternarAbierta,
  onElegirFamilia,
  onElegirSubfamilia,
}: {
  familia: RespuestaMetricasEquipo["metricas"]["familias"][number];
  abierta: boolean;
  activaFam: boolean;
  subActiva?: string;
  pctFam: number | null;
  totalIncPeriodo: number;
  maxFamiliaN: number;
  tieneSubs: boolean;
  onAlternarAbierta: () => void;
  onElegirFamilia: () => void;
  onElegirSubfamilia: (s: string) => void;
}) {
  return (
    <>
      <tr
        onClick={onElegirFamilia}
        className={`cursor-pointer border-t border-border transition-colors motion-reduce:transition-none ${
          activaFam ? "bg-surface-2" : "hover:bg-surface-2/60"
        }`}
      >
        <th scope="row" className="py-1 pr-2 text-left font-semibold">
          <div className="flex items-center gap-1">
            {tieneSubs ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAlternarAbierta();
                }}
                aria-expanded={abierta}
                aria-label={abierta ? `Plegar subfamilias de ${f.familia}` : `Desplegar subfamilias de ${f.familia}`}
                className="grid size-5 shrink-0 place-items-center rounded text-[9px] text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-brand-500"
              >
                <span
                  aria-hidden
                  className={`inline-block transition-transform motion-reduce:transition-none ${abierta ? "rotate-90" : ""}`}
                >
                  ▶
                </span>
              </button>
            ) : (
              <span aria-hidden className="inline-block size-5 shrink-0" />
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onElegirFamilia();
              }}
              aria-pressed={activaFam}
              className="min-w-0 flex-1 truncate rounded px-1 py-0.5 text-left font-semibold text-text focus-visible:outline-2 focus-visible:outline-brand-500"
            >
              {f.familia}
            </button>
          </div>
        </th>
        <td className="py-1 pr-2">
          <span className="recuadro block h-2 overflow-hidden rounded">
            <span
              className="block h-full rounded-r"
              style={{ width: `${(f.n / maxFamiliaN) * 100}%`, background: COLOR_INCIDENCIA }}
            />
          </span>
        </td>
        <td className="py-1 text-right font-semibold">{num(f.n, 0)}</td>
        <td className="py-1 text-right text-text-muted">{pctFam === null ? "—" : `${num(pctFam)} %`}</td>
        <td className="py-1 text-right text-text-muted">{num(f.minutos, 0)} min</td>
      </tr>
      {abierta &&
        f.subfamilias.map((s) => {
          const activaSub = subActiva === s.subfamilia;
          const pctSub = totalIncPeriodo > 0 ? (s.n / totalIncPeriodo) * 100 : null;
          return (
            <tr
              key={`${f.familia}::${s.subfamilia}`}
              onClick={() => onElegirSubfamilia(s.subfamilia)}
              className={`cursor-pointer border-t border-border/60 transition-colors motion-reduce:transition-none ${
                activaSub ? "bg-surface-2" : "hover:bg-surface-2/60"
              }`}
            >
              <th scope="row" className="py-1 pl-7 pr-2 text-left font-normal text-text-muted">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onElegirSubfamilia(s.subfamilia);
                  }}
                  aria-pressed={activaSub}
                  className={`min-w-0 max-w-full truncate rounded px-1 py-0.5 text-left focus-visible:outline-2 focus-visible:outline-brand-500 ${
                    activaSub ? "font-semibold text-text" : "text-text-muted hover:text-text"
                  }`}
                >
                  {s.subfamilia}
                </button>
              </th>
              <td className="py-1 pr-2">
                <span className="recuadro block h-1.5 overflow-hidden rounded">
                  <span
                    className="block h-full rounded-r opacity-75"
                    style={{ width: `${(s.n / maxFamiliaN) * 100}%`, background: COLOR_INCIDENCIA }}
                  />
                </span>
              </td>
              <td className="py-1 text-right">{num(s.n, 0)}</td>
              <td className="py-1 text-right text-text-muted">{pctSub === null ? "—" : `${num(pctSub)} %`}</td>
              <td className="py-1 text-right text-text-muted">{num(s.minutos, 0)} min</td>
            </tr>
          );
        })}
    </>
  );
}

// ─── Pestaña 4: Incidencias por operario ─────────────────────────────────────

function IncidenciasPorOperario({
  datos,
  et,
  sombreados,
  nombre,
  color,
  esHistorico,
}: {
  datos: RespuestaMetricasEquipo;
  et: (clave: string, largo: boolean) => string;
  sombreados: ReadonlySet<string>;
  nombre: (e: string) => string;
  color: (e: string, i: number) => string;
  esHistorico: (e: string) => boolean;
}) {
  const { metricas: m } = datos;
  const [orden, setOrden] = useState<{ columna: ColumnaOrdenInc; asc: boolean }>({
    columna: "incidencias",
    asc: false,
  });
  const [modoGrafica, setModoGrafica] = useState<ModoIncidenciasOp>("minutos");
  const [resaltadoRaw, setResaltado] = useState<string | null>(null);

  const codigos = useMemo(() => m.tecnicos.map((t) => t.empleado), [m.tecnicos]);
  const codigosSet = useMemo(() => new Set(codigos), [codigos]);

  // Si el resaltado ya no está en el periodo, se limpia sin efecto.
  const resaltado =
    resaltadoRaw && (resaltadoRaw === "otros" || codigosSet.has(resaltadoRaw)) ? resaltadoRaw : null;

  const minPorIncidencia = (t: ResumenTecnico) => (t.incidencias > 0 ? redondear1(t.minutosIncidencia / t.incidencias) : null);

  const pedirOrden = (columna: ColumnaOrdenInc) =>
    setOrden((actual) =>
      actual.columna === columna
        ? { columna, asc: !actual.asc }
        : { columna, asc: columna === "tecnico" },
    );

  const tecnicosOrdenados = useMemo(() => {
    const dir = orden.asc ? 1 : -1;
    const cmpNum = (a: number | null, b: number | null) => {
      if (a === null && b === null) return 0;
      if (a === null) return 1;
      if (b === null) return -1;
      return (a - b) * dir;
    };
    return [...m.tecnicos].sort((a, b) => {
      let c = 0;
      if (orden.columna === "tecnico") c = nombre(a.empleado).localeCompare(nombre(b.empleado), "es") * dir;
      else if (orden.columna === "ofs") c = (a.ofs - b.ofs) * dir;
      else if (orden.columna === "incidencias") c = (a.incidencias - b.incidencias) * dir;
      else if (orden.columna === "pct") c = cmpNum(a.pctIncidencias, b.pctIncidencias);
      else if (orden.columna === "minutos") c = (a.minutosIncidencia - b.minutosIncidencia) * dir;
      else if (orden.columna === "minPorInc") c = cmpNum(minPorIncidencia(a), minPorIncidencia(b));
      return c || b.minutosIncidencia - a.minutosIncidencia || nombre(a.empleado).localeCompare(nombre(b.empleado), "es");
    });
  }, [m.tecnicos, orden, nombre]);

  // Serie temporal para «Otros / sin autor», derivada de metricas.incidencias.
  const otrosPorClave = useMemo(() => {
    const mapa = new Map<string, { ordenes: Set<string>; minutos: number }>();
    for (const inc of m.incidencias) {
      if (inc.empleado && codigosSet.has(inc.empleado)) continue;
      const k = claveDe(inc.fecha, m.agrupar);
      const bucket = mapa.get(k) ?? { ordenes: new Set<string>(), minutos: 0 };
      bucket.ordenes.add(inc.orden);
      bucket.minutos += inc.minutos;
      mapa.set(k, bucket);
    }
    return mapa;
  }, [m.incidencias, codigosSet, m.agrupar]);

  const incluirOtros = m.otros.incidencias > 0 || m.otros.minutosIncidencia > 0 || resaltado === "otros";
  const codigosEnGrafica = useMemo(
    () =>
      m.tecnicos
        .filter((t) => t.incidencias > 0 || t.minutosIncidencia > 0 || resaltado === t.empleado)
        .map((t) => t.empleado),
    [m.tecnicos, resaltado],
  );

  const seriesGrafica: SerieMetricas[] = [
    ...codigosEnGrafica.map((c) => ({ etiqueta: nombre(c), color: color(c, codigos.indexOf(c)) })),
    ...(incluirOtros ? [{ etiqueta: "Otros / sin autor", color: COLOR_OTROS }] : []),
  ];

  const puntosGrafica = useMemo(
    () =>
      m.general.map((g, i) => ({
        mes: g.clave,
        valores: [
          ...codigosEnGrafica.map((c) => {
            const p = m.porTecnico[c]?.[i];
            if (!p) return 0;
            return modoGrafica === "minutos" ? p.minutosIncidencia : p.incidencias;
          }),
          ...(incluirOtros
            ? [
                modoGrafica === "minutos"
                  ? redondear1(otrosPorClave.get(g.clave)?.minutos ?? 0)
                  : otrosPorClave.get(g.clave)?.ordenes.size ?? 0,
              ]
            : []),
        ],
      })),
    [m.general, m.porTecnico, codigosEnGrafica, incluirOtros, modoGrafica, otrosPorClave],
  );

  const etiquetaResaltada = resaltado ? (resaltado === "otros" ? "Otros / sin autor" : nombre(resaltado)) : null;

  const thOrden = (col: ColumnaOrdenInc, rotulo: string, alinear: "left" | "right" = "right") => {
    const activo = orden.columna === col;
    return (
      <th
        scope="col"
        aria-sort={activo ? (orden.asc ? "ascending" : "descending") : "none"}
        className={`py-1 font-semibold ${alinear === "left" ? "text-left" : "text-right"}`}
      >
        <button
          type="button"
          onClick={() => pedirOrden(col)}
          className={`inline-flex items-center gap-1 rounded px-1 py-0.5 uppercase tracking-[.08em] hover:text-text focus-visible:outline-2 focus-visible:outline-brand-500 ${
            activo ? "text-text" : "text-text-muted"
          }`}
        >
          <span>{rotulo}</span>
          <span aria-hidden className="text-[8px]">
            {activo ? (orden.asc ? "▲" : "▼") : ""}
          </span>
        </button>
      </th>
    );
  };

  const alternarResaltado = (id: string) => setResaltado((actual) => (actual === id ? null : id));

  return (
    <>
      <Panel titulo="Incidencias por técnico" extra="Pulsa un técnico para resaltarlo en la gráfica" alto="auto">
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead className="text-[10px]">
              <tr>
                {thOrden("tecnico", "Técnico", "left")}
                {thOrden("ofs", "OF finalizadas")}
                {thOrden("incidencias", "OF con incidencia")}
                {thOrden("pct", "%")}
                {thOrden("minutos", "Minutos")}
                {thOrden("minPorInc", "Min/incidencia")}
              </tr>
            </thead>
            <tbody>
              {tecnicosOrdenados.map((t) => {
                const col = color(t.empleado, codigos.indexOf(t.empleado));
                const activo = resaltado === t.empleado;
                return (
                  <tr
                    key={t.empleado}
                    onClick={() => alternarResaltado(t.empleado)}
                    className={`cursor-pointer border-t border-border transition-colors motion-reduce:transition-none ${
                      activo ? "bg-surface-2 font-semibold" : "hover:bg-surface-2/60"
                    }`}
                  >
                    <th scope="row" className="py-1 text-left font-semibold">
                      <button
                        type="button"
                        aria-pressed={activo}
                        onClick={(e) => {
                          e.stopPropagation();
                          alternarResaltado(t.empleado);
                        }}
                        title={esHistorico(t.empleado) ? `${nombre(t.empleado)} · técnico histórico` : undefined}
                        className="inline-flex items-center gap-1.5 rounded px-1 py-0.5 text-left text-text focus-visible:outline-2 focus-visible:outline-brand-500"
                      >
                        <i aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: col }} />
                        <span>{nombre(t.empleado)}</span>
                      </button>
                    </th>
                    <td className="py-1 text-right">{num(t.ofs, 0)}</td>
                    <td className="py-1 text-right">{num(t.incidencias, 0)}</td>
                    <td className="py-1 text-right">{t.pctIncidencias === null ? "—" : `${num(t.pctIncidencias)} %`}</td>
                    <td className="py-1 text-right">{num(t.minutosIncidencia, 0)}</td>
                    <td className="py-1 text-right">{num(minPorIncidencia(t))}</td>
                  </tr>
                );
              })}

              <tr
                onClick={() => alternarResaltado("otros")}
                className={`cursor-pointer border-t border-border text-text-muted transition-colors motion-reduce:transition-none ${
                  resaltado === "otros" ? "bg-surface-2 text-text" : "hover:bg-surface-2/60"
                }`}
                title="OF e incidencias sin técnico de OT asignado."
              >
                <th scope="row" className="py-1 text-left font-medium">
                  <button
                    type="button"
                    aria-pressed={resaltado === "otros"}
                    onClick={(e) => {
                      e.stopPropagation();
                      alternarResaltado("otros");
                    }}
                    className="inline-flex items-center gap-1.5 rounded px-1 py-0.5 text-left focus-visible:outline-2 focus-visible:outline-brand-500"
                  >
                    <i aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: COLOR_OTROS }} />
                    <span>Otros / sin autor</span>
                  </button>
                </th>
                <td className="py-1 text-right">{num(m.otros.ofs, 0)}</td>
                <td className="py-1 text-right">{num(m.otros.incidencias, 0)}</td>
                <td className="py-1 text-right">
                  {m.otros.pctIncidencias === null ? "—" : `${num(m.otros.pctIncidencias)} %`}
                </td>
                <td className="py-1 text-right">{num(m.otros.minutosIncidencia, 0)}</td>
                <td className="py-1 text-right">{num(minPorIncidencia(m.otros))}</td>
              </tr>

              <tr
                className="border-t border-border-strong font-bold"
                title="Totales de los técnicos de OT (sin «Otros / sin autor»)."
              >
                <th scope="row" className="py-1 pl-1 text-left font-bold">Equipo</th>
                <td className="py-1 text-right">{num(m.total.ofs, 0)}</td>
                <td className="py-1 text-right">{num(m.total.incidencias, 0)}</td>
                <td className="py-1 text-right">
                  {m.total.pctIncidencias === null ? "—" : `${num(m.total.pctIncidencias)} %`}
                </td>
                <td className="py-1 text-right">{num(m.total.minutosIncidencia, 0)}</td>
                <td className="py-1 text-right">{num(minPorIncidencia(m.total))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        titulo={modoGrafica === "minutos" ? "Minutos de incidencia por técnico" : "OF con incidencia por técnico"}
        accion={
          <div className="flex flex-wrap items-center gap-1.5">
            {etiquetaResaltada && (
              <button
                type="button"
                onClick={() => setResaltado(null)}
                aria-label={`Quitar resalte de ${etiquetaResaltada}`}
                className="glass-chip-activo inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold normal-case tracking-normal text-text focus-visible:outline-2 focus-visible:outline-brand-500"
              >
                <span>{etiquetaResaltada}</span>
                <span aria-hidden className="text-text-muted">×</span>
              </button>
            )}
            <TiraCompacta
              opciones={[["minutos", "Minutos"], ["ofs", "Nº OF"]]}
              valor={modoGrafica}
              onCambiar={setModoGrafica}
              etiqueta="Medida de incidencias"
            />
          </div>
        }
      >
        <MetricasGrafica
          titulo={modoGrafica === "minutos" ? "Minutos de incidencia por técnico" : "OF con incidencia por técnico"}
          tipo="columnas-apiladas"
          etiqueta={et}
          series={seriesGrafica}
          puntos={puntosGrafica}
          mostrarLeyenda={false}
          sombreados={sombreados}
          serieResaltada={etiquetaResaltada}
          formatearValor={modoGrafica === "minutos" ? fmtMinutos : fmtEntero}
          formatearEje={modoGrafica === "minutos" ? fmtEjeMiles : undefined}
          textoVacio="Sin incidencias en este periodo."
          llenar
        />
      </Panel>
    </>
  );
}

// ─── Piezas comunes ──────────────────────────────────────────────────────────

function TiraCompacta<T extends string>({
  opciones,
  valor,
  onCambiar,
  etiqueta,
}: {
  opciones: readonly (readonly [T, string])[];
  valor: T;
  onCambiar: (v: T) => void;
  etiqueta: string;
}) {
  return (
    <div
      data-sin-transicion
      className="tira-3d glass-chip inline-flex shrink-0 rounded-lg p-0.5 normal-case tracking-normal"
      role="group"
      aria-label={etiqueta}
    >
      {opciones.map(([v, l]) => (
        <button
          key={v}
          type="button"
          aria-pressed={valor === v}
          onClick={() => onCambiar(v)}
          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 motion-reduce:transition-none ${
            valor === v ? "pestana-activa" : "text-text-muted hover:text-text"
          }`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function Panel({
  titulo,
  extra,
  accion,
  alto = "grafica",
  children,
}: {
  titulo: string;
  extra?: string;
  accion?: ReactNode;
  alto?: "grafica" | "auto";
  children: ReactNode;
}) {
  return (
    <section
      className={`metricas-panel glass-panel flex min-w-0 flex-col overflow-hidden rounded-xl p-2.5 ${
        alto === "grafica" ? "min-h-[170px] flex-1" : "shrink-0"
      }`}
    >
      <div className="mb-1.5 flex shrink-0 flex-wrap items-center justify-between gap-2">
        <h3 className="flex flex-wrap items-baseline gap-2 text-[11px] font-semibold uppercase tracking-[.08em] text-text-muted">
          <span>{titulo}</span>
          {extra && <span className="text-[10px] font-normal normal-case tracking-normal">{extra}</span>}
        </h3>
        {accion}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

function Tile({
  titulo,
  valor,
  sub,
  ayuda,
}: {
  titulo: string;
  valor: string;
  sub: string;
  ayuda: string;
}) {
  return (
    <div className="glass-panel min-w-0 rounded-xl px-3 py-2" title={ayuda}>
      <div className="truncate text-[10px] font-semibold uppercase tracking-[.08em] text-text-muted">{titulo}</div>
      <div className="mt-0.5 text-xl leading-tight font-bold tracking-tight tabular-nums">{valor}</div>
      <div className="mt-0.5 truncate text-[11px] text-text-muted">{sub}</div>
    </div>
  );
}

function Vacio({ children }: { children: ReactNode }) {
  return <p className="flex flex-1 items-center justify-center py-4 text-center text-xs text-text-muted">{children}</p>;
}

function Cargando() {
  return (
    <div role="status" className="esqueleto-retrasado flex min-h-0 flex-1 flex-col gap-2">
      <span className="sr-only">Consultando RPS</span>
      <div className="grid shrink-0 grid-cols-2 gap-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Esqueleto key={i} className="h-[66px] rounded-xl" />
        ))}
      </div>
      <Esqueleto className="min-h-[170px] flex-1 rounded-xl" />
      <Esqueleto className="min-h-[170px] flex-1 rounded-xl" />
      <Esqueleto className="min-h-[170px] flex-1 rounded-xl" />
    </div>
  );
}
