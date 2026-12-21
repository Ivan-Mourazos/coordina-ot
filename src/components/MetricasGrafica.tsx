import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";

export interface SerieMetricas {
  etiqueta: string;
  color: string;
  /** La cantidad que sale en la leyenda, al lado del nombre (Iván,
   *  21/10/2026: con las líneas solas no se sabía cuántas eran). */
  valor?: number | string;
  /** Apagada de entrada: está, pero solo se ve si alguien la enciende en la
   *  leyenda (Iván, 17/11/2026). */
  oculta?: boolean;
}

/** El paso de eje redondo (1, 2, 5, 10, 20, 25, 50…) que cubre `bruto`.
 *  Siempre entero: son OF, no hay media OF. */
export function pasoRedondo(bruto: number): number {
  const magnitud = 10 ** Math.floor(Math.log10(Math.max(1, bruto)));
  const opciones = magnitud >= 10 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10];
  return opciones.map((o) => o * magnitud).find((p) => p >= bruto) ?? 10 * magnitud;
}

const nombreMes = (mes: string, conAnio: boolean, largo = false) =>
  new Date(`${mes}-15T12:00:00`).toLocaleDateString("es", { month: largo ? "long" : "short", ...(conAnio ? { year: largo ? "numeric" : "2-digit" } : {}) });

/** Qué líneas ha encendido o apagado cada uno, por gráfica, en el navegador.
 *  Solo lo que tocó: una serie nueva entra con su valor por defecto. Sin
 *  `guardarComo`, la elección dura la visita. */
const oyentesElecciones = new Set<() => void>();
const enMemoria = new Map<string, string>();
function suscribirElecciones(avisar: () => void) {
  oyentesElecciones.add(avisar);
  window.addEventListener("storage", avisar);
  return () => { oyentesElecciones.delete(avisar); window.removeEventListener("storage", avisar); };
}
function leerElecciones(clave: string) {
  try { return localStorage.getItem(clave) ?? enMemoria.get(clave) ?? "{}"; } catch { return enMemoria.get(clave) ?? "{}"; }
}
function useElecciones(guardarComo?: string) {
  const clave = `coordina:grafica:${guardarComo ?? "visita"}`;
  const texto = useSyncExternalStore(suscribirElecciones, () => guardarComo ? leerElecciones(clave) : enMemoria.get(clave) ?? "{}", () => "{}");
  const elecciones = useMemo<Record<string, boolean>>(() => { try { return JSON.parse(texto) ?? {}; } catch { return {}; } }, [texto]);
  const elegir = (etiqueta: string, visible: boolean) => {
    const nuevas = JSON.stringify({ ...elecciones, [etiqueta]: visible });
    enMemoria.set(clave, nuevas);
    if (guardarComo) try { localStorage.setItem(clave, nuevas); } catch { /* sin almacenamiento: vale para esta visita */ }
    for (const o of oyentesElecciones) o();
  };
  return [elecciones, elegir] as const;
}

export type TipoMetricasGrafica = "linea" | "columnas" | "columnas-apiladas";

export interface ReferenciaMetricas {
  valor: number;
  etiqueta: string;
}

/** Un eje compartido y valores reales, incluidos los meses sin actividad.
 *
 *  `null` es «no hay dato» —un mes que aún no ha llegado, o de antes de que la
 *  web registrara nada— y no se pinta: dibujarlo a cero diría que ese mes no
 *  se trabajó. Un 0 de verdad sí se pinta.
 *
 *  Cada línea se enciende o apaga desde la leyenda y la escala se ajusta a las
 *  que se ven; al pasar el ratón (o con las flechas) una ficha da todas las
 *  líneas de ese mes (Iván, 17/11/2026). */
export function MetricasGrafica({
  puntos,
  series,
  titulo,
  resaltar,
  llenar = false,
  guardarComo,
  etiqueta,
  tipo = "linea",
  mostrarLeyenda = true,
  sombreados,
  referencia,
  formatearValor,
  formatearEje,
  serieResaltada,
  textoVacio,
}: {
  puntos: { mes: string; valores: (number | null)[] }[];
  series: readonly SerieMetricas[];
  titulo: string;
  /** El mes elegido arriba ("2026-10"), con una franja detrás. */
  resaltar?: string;
  /** Ocupa todo el alto de su panel (Métricas sin scroll, 04/11/2026). */
  llenar?: boolean;
  /** Dónde recordar qué líneas se ven. Sin él, la elección dura la visita. */
  guardarComo?: string;
  /** Cómo se lee cada punto si no son meses (`puntos[].mes` lleva entonces un
   *  día o una semana): corto en el eje, `largo` en la ficha. Métricas del
   *  equipo, 17/12/2026. Sin él, meses como siempre. */
  etiqueta?: (clave: string, largo: boolean) => string;
  /** Tipo de representación: línea (por defecto), columnas agrupadas o apiladas. */
  tipo?: TipoMetricasGrafica;
  /** Enseña la leyenda interactiva arriba de la gráfica. Con `false`, todas las
   *  series visibles salen controladas desde fuera sin compartir estado local. */
  mostrarLeyenda?: boolean;
  /** Claves (`puntos[].mes`) que llevan fondo sombreado suave (fines de semana y festivos). */
  sombreados?: ReadonlySet<string>;
  /** Línea horizontal discontinua de referencia (p. ej. media del periodo). */
  referencia?: ReferenciaMetricas | null;
  /** Formato de los valores en la ficha flotante y en el lector de pantalla. */
  formatearValor?: (valor: number) => string;
  /** Formato de las marcas del eje Y. */
  formatearEje?: (valor: number) => string;
  /** Etiqueta de una serie que se resalta atenuando el resto. */
  serieResaltada?: string | null;
  /** Mensaje cuando no hay actividad en el periodo. */
  textoVacio?: string;
}) {
  const [elecciones, elegir] = useElecciones(guardarComo);
  const visible = mostrarLeyenda
    ? series.map((s) => elecciones[s.etiqueta] ?? !s.oculta)
    : series.map((s) => !s.oculta);
  const sinActividad = !puntos.some((p) => p.valores.some((n) => (n ?? 0) > 0));
  const contenedor = useRef<HTMLDivElement>(null);
  const [{ ancho, alto }, setMedida] = useState({ ancho: 720, alto: 144 });
  const [activo, setActivo] = useState<number | null>(null);
  useEffect(() => {
    const elemento = contenedor.current;
    if (!elemento) return;
    const observador = new ResizeObserver(([entrada]) => {
      const ancho = Math.max(200, Math.round(entrada.contentRect.width));
      const alto = Math.max(70, Math.round(entrada.contentRect.height));
      setMedida((antes) => antes.ancho === ancho && antes.alto === alto ? antes : { ancho, alto });
    });
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [sinActividad]);

  const esBarras = tipo !== "linea";
  // La escala, de las series que se ven: apagar la grande deja leer las pequeñas.
  const maxDatos = tipo === "columnas-apiladas"
    ? Math.max(
        1,
        ...puntos.map((p) =>
          p.valores.reduce<number>((s, n, j) => s + (visible[j] && n !== null && n !== undefined && n > 0 ? n : 0), 0),
        ),
      )
    : Math.max(1, ...puntos.flatMap((p) => p.valores.map((n, j) => (visible[j] ? n ?? 0 : 0))));
  const max = Math.max(maxDatos, referencia && Number.isFinite(referencia.valor) ? referencia.valor : 0);

  // Marcas REDONDAS (0 · 100 · 200 · 300), unas cuatro. Antes el techo era el
  // máximo redondeado a decenas y solo se marcaba la mitad: salían 165 y 330,
  // que no se leen de un vistazo (Iván, 21/10/2026).
  const paso = pasoRedondo(max / 4);
  const techo = Math.ceil(max / paso) * paso;
  const marcas = Array.from({ length: Math.round(techo / paso) + 1 }, (_, i) => i * paso);
  const textoEje = (n: number) => (formatearEje ? formatearEje(n) : String(n));
  const maxCharsEje = Math.max(...marcas.map((n) => textoEje(n).length));
  const izq = !formatearEje && maxCharsEje <= 3 ? 34 : Math.max(34, Math.ceil(maxCharsEje * 5.6 + 12));
  const derecha = ancho - 12;
  const anchoPlot = Math.max(1, derecha - izq);
  const banda = puntos.length > 0 ? anchoPlot / puntos.length : anchoPlot;
  const x = (i: number) =>
    esBarras
      ? izq + (i + 0.5) * banda
      : puntos.length === 1
        ? (izq + derecha) / 2
        : izq + i * anchoPlot / (puntos.length - 1);
  const y = (n: number) => alto - 22 - (n / techo) * (alto - 32);
  const yCero = y(0);
  const pasoEtiqueta = Math.max(1, Math.ceil(puntos.length / Math.max(2, Math.floor(anchoPlot / 40))));
  const variosAnios = puntos[0]?.mes.slice(0, 4) !== puntos.at(-1)?.mes.slice(0, 4);
  const etiquetaDe = (clave: string, largo: boolean) => etiqueta ? etiqueta(clave, largo) : nombreMes(clave, largo || variosAnios, largo);
  const valorTexto = (v: number | null | undefined) =>
    v === null || v === undefined ? "—" : formatearValor ? formatearValor(v) : String(v);
  const valorA11y = (v: number | null | undefined) =>
    v === null || v === undefined ? "sin dato" : formatearValor ? formatearValor(v) : String(v);

  // Tramos seguidos con dato: un hueco (null) corta la línea.
  const tramos = (j: number) => {
    const salida: string[] = [];
    let actual: string[] = [];
    puntos.forEach((p, i) => {
      const v = p.valores[j];
      if (v === null || v === undefined) { if (actual.length) salida.push(actual.join(" ")); actual = []; return; }
      actual.push(`${x(i)},${y(v)}`);
    });
    if (actual.length) salida.push(actual.join(" "));
    return salida;
  };
  const iResaltado = resaltar ? puntos.findIndex((p) => p.mes === resaltar) : -1;
  const medio = esBarras
    ? banda / 2
    : puntos.length > 1
      ? anchoPlot / (puntos.length - 1) / 2
      : 20;
  // El punto más cercano al ratón: se apunta a una fecha, no a una línea de 2 px.
  const alMover = (e: PointerEvent<SVGSVGElement>) => {
    if (!puntos.length) return;
    const caja = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - caja.left) * ancho) / caja.width;
    const i = esBarras
      ? Math.floor((px - izq) / banda)
      : puntos.length === 1
        ? 0
        : Math.round((px - izq) / (anchoPlot / (puntos.length - 1)));
    setActivo(Math.min(puntos.length - 1, Math.max(0, i)));
  };
  const conDato = (i: number) => puntos[i]?.valores.some((v, j) => visible[j] && v !== null && v !== undefined);
  const alTeclear = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "Escape") { setActivo(null); return; }
    const salto = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!salto || !puntos.length) return;
    e.preventDefault();
    setActivo((a) => Math.min(puntos.length - 1, Math.max(0, (a ?? (salto > 0 ? -1 : puntos.length)) + salto)));
  };
  // Al entrar con el tabulador, el punto elegido o el último con datos.
  const alEnfocar = () => setActivo((a) => a ?? (iResaltado >= 0 ? iResaltado : Math.max(0, puntos.findLastIndex((_, i) => conDato(i)))));
  const iActivo = activo !== null && activo < puntos.length ? activo : null;
  const filaActiva = iActivo === null ? null : puntos[iActivo];
  const aLaIzquierda = iActivo !== null && x(iActivo) > ancho * 0.6;
  const enVista = series.map((s, j) => ({ s, j })).filter(({ j }) => visible[j]);
  const hayResalteSerie = !!serieResaltada && enVista.some(({ s }) => s.etiqueta === serieResaltada);
  const opacidadSerie = (etiquetaSerie: string) =>
    !hayResalteSerie || etiquetaSerie === serieResaltada ? 1 : 0.2;

  // Geometría de barras.
  const anchoGrupo = esBarras ? Math.max(2, Math.min(36, banda * 0.74)) : 0;
  const separacionBarra = enVista.length > 1 && anchoGrupo > enVista.length * 3 ? 1.5 : 0;
  const anchoBarraAgrupada =
    tipo === "columnas" && enVista.length > 0
      ? Math.max(1.5, (anchoGrupo - separacionBarra * (enVista.length - 1)) / enVista.length)
      : 0;
  const anchoBarraApilada = tipo === "columnas-apiladas" ? Math.max(2, Math.min(28, banda * 0.68)) : 0;

  // Filas mostradas en el tooltip: en apiladas con muchas series, solo las que
  // aportan en ese punto (más la resaltada si está encendida) y el total.
  const filasTooltip = (() => {
    if (!filaActiva) return [];
    if (tipo !== "columnas-apiladas" || enVista.length <= 5) return enVista;
    const relevantes = enVista.filter(
      ({ s, j }) => (filaActiva.valores[j] ?? 0) > 0 || (hayResalteSerie && s.etiqueta === serieResaltada),
    );
    return relevantes;
  })();
  const totalApiladoActivo =
    tipo === "columnas-apiladas" && filaActiva
      ? enVista.reduce((acc, { j }) => acc + Math.max(0, filaActiva.valores[j] ?? 0), 0)
      : null;

  return <div className={`metricas-grafica flex min-h-0 flex-col gap-1.5 ${llenar ? "flex-1" : "shrink-0"}`}>
    {mostrarLeyenda && (
      <div className="flex flex-wrap gap-x-1 gap-y-0.5 text-[10px] text-text-muted" role="group" aria-label={`Líneas de ${titulo}`}>
        {series.map((s, j) => <button key={s.etiqueta} type="button" aria-pressed={visible[j]} onClick={() => elegir(s.etiqueta, !visible[j])}
          title={visible[j] ? `Ocultar ${s.etiqueta}` : `Mostrar ${s.etiqueta}`}
          className={`flex items-center gap-1.5 rounded-md px-1.5 py-0.5 transition-opacity hover:bg-surface-2 motion-reduce:transition-none ${visible[j] ? "" : "opacity-45"}`}>
          <i className="h-1.5 w-3 rounded-full border-[1.5px]" style={{ borderColor: s.color, background: visible[j] ? s.color : "transparent" }} />
          <span className={visible[j] ? "" : "line-through"}>{s.etiqueta}</span>
          {s.valor !== undefined && <strong className="font-bold tabular-nums text-text">{s.valor}</strong>}
        </button>)}
      </div>
    )}
    {sinActividad ? <p className="flex flex-1 items-center justify-center py-6 text-center text-xs text-text-muted">{textoVacio ?? "Sin actividad en este periodo."}</p> :
      <div ref={contenedor} className={`relative w-full min-w-0 ${llenar ? "min-h-[70px] flex-1" : "h-[var(--alto-grafica,144px)] shrink-0"}`}>
        <svg viewBox={`0 0 ${ancho} ${alto}`} className="size-full touch-none overflow-visible rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus" role="img" tabIndex={0}
          onPointerMove={alMover} onPointerLeave={() => setActivo(null)} onKeyDown={alTeclear} onFocus={alEnfocar} onBlur={() => setActivo(null)}
          aria-label={`${titulo}. Flechas para recorrer los ${etiqueta ? "puntos" : "meses"}. ${puntos.filter((p) => p.valores.some((v, j) => visible[j] && v !== null)).map((p) => `${etiquetaDe(p.mes, true)}: ${enVista.map(({ s, j }) => `${s.etiqueta} ${valorA11y(p.valores[j])}`).join(", ")}`).join("; ")}`}>
          {sombreados && sombreados.size > 0 && puntos.map((p, i) => {
            if (!sombreados.has(p.mes)) return null;
            const xIni = Math.max(izq, x(i) - medio);
            const xFin = Math.min(derecha, x(i) + medio);
            return xFin > xIni ? <rect key={`s-${p.mes}`} x={xIni} y={4} width={xFin - xIni} height={alto - 26} fill="var(--surface-2)" opacity={0.75} /> : null;
          })}
          {iResaltado >= 0 && <rect x={x(iResaltado) - medio} y={4} width={medio * 2} height={alto - 26} rx={4} fill="var(--surface-2)" opacity={0.7} />}
          {marcas.map((n) => <g key={n}><line x1={izq} x2={derecha} y1={y(n)} y2={y(n)} stroke="var(--border)" strokeOpacity={n === 0 ? 1 : 0.6} /><text x={izq - 8} y={y(n) + 3} fill="var(--text-muted)" fontSize="9" textAnchor="end">{textoEje(n)}</text></g>)}
          {iActivo !== null && (esBarras
            ? <rect x={Math.max(izq, x(iActivo) - medio)} y={4} width={Math.min(derecha, x(iActivo) + medio) - Math.max(izq, x(iActivo) - medio)} height={alto - 26} rx={3} fill="var(--text)" opacity={0.06} />
            : <line x1={x(iActivo)} x2={x(iActivo)} y1={4} y2={alto - 22} stroke="var(--text-muted)" strokeOpacity={0.5} />)}
          {tipo === "linea" && enVista.map(({ s, j }) => <g key={s.etiqueta} opacity={opacidadSerie(s.etiqueta)}>
            {tramos(j).map((pts) => <polyline key={pts} points={pts} fill="none" stroke={s.color} strokeWidth={hayResalteSerie && s.etiqueta === serieResaltada ? 2.5 : 2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
            {puntos.map((p, i) => p.valores[j] === null || p.valores[j] === undefined ? null : <circle key={p.mes} cx={x(i)} cy={y(p.valores[j]!)} r={i === iActivo ? 4 : i === iResaltado ? 3.5 : 2.5} fill={s.color} stroke={i === iActivo ? "var(--surface)" : undefined} strokeWidth={2} />)}
          </g>)}
          {tipo === "columnas" && enVista.map(({ s, j }, k) => <g key={s.etiqueta} opacity={opacidadSerie(s.etiqueta)}>
            {puntos.map((p, i) => {
              const v = p.valores[j];
              if (v === null || v === undefined || v <= 0) return null;
              const yTop = y(v);
              const h = Math.max(1, yCero - yTop);
              const bx = x(i) - anchoGrupo / 2 + k * (anchoBarraAgrupada + separacionBarra);
              return <rect key={p.mes} x={bx} y={yTop} width={anchoBarraAgrupada} height={h} rx={Math.min(2.5, anchoBarraAgrupada / 2)} fill={s.color} opacity={i === iActivo ? 1 : 0.88} />;
            })}
          </g>)}
          {tipo === "columnas-apiladas" && puntos.map((p, i) => {
            let acum = 0;
            const bx = x(i) - anchoBarraApilada / 2;
            const segmentos = enVista
              .map(({ s, j }) => ({ s, v: p.valores[j] }))
              .filter((item): item is { s: SerieMetricas; v: number } => item.v !== null && item.v !== undefined && item.v > 0);
            return <g key={p.mes}>
              {segmentos.map(({ s, v }, idx) => {
                const yBot = y(acum);
                acum += v;
                const yTop = y(acum);
                const h = Math.max(1, yBot - yTop);
                const esTope = idx === segmentos.length - 1;
                return <rect key={s.etiqueta} x={bx} y={yTop} width={anchoBarraApilada} height={h}
                  rx={esTope ? Math.min(2.5, anchoBarraApilada / 2) : 0}
                  fill={s.color}
                  opacity={opacidadSerie(s.etiqueta) * (i === iActivo ? 1 : 0.9)} />;
              })}
            </g>;
          })}
          {referencia && Number.isFinite(referencia.valor) && (
            <g pointerEvents="none">
              <line x1={izq} x2={derecha} y1={y(referencia.valor)} y2={y(referencia.valor)} stroke="var(--text-muted)" strokeWidth="1.25" strokeDasharray="4 3" strokeOpacity={0.85} />
              <text x={derecha - 2} y={Math.max(12, y(referencia.valor) - 4)} fill="var(--text-muted)" fontSize="9" fontWeight="600" textAnchor="end">{referencia.etiqueta}</text>
            </g>
          )}
          {puntos.map((p, i) => i % pasoEtiqueta === 0 || i === puntos.length - 1 ? <text key={p.mes} x={x(i)} y={alto - 6} fill={i === iResaltado || i === iActivo ? "var(--text)" : "var(--text-muted)"} fontWeight={i === iResaltado ? 700 : 400} fontSize="9" textAnchor="middle">{etiquetaDe(p.mes, false)}</text> : null)}
        </svg>
        {filaActiva && <div aria-hidden className="glass-panel-strong pointer-events-none absolute top-1 z-10 min-w-32 rounded-lg px-2.5 py-1.5 text-[11px] shadow-lg"
          style={aLaIzquierda ? { right: ancho - x(iActivo!) + 10 } : { left: x(iActivo!) + 10 }}>
          <div className="mb-1 font-semibold text-text first-letter:uppercase">{etiquetaDe(filaActiva.mes, true)}</div>
          {enVista.length === 0 ? <div className="text-text-muted">Ninguna línea encendida</div> : filasTooltip.length === 0 ? <div className="text-text-muted">Sin actividad</div> : <>
            {filasTooltip.map(({ s, j }) => <div key={s.etiqueta} className={`flex items-center gap-2 ${hayResalteSerie && s.etiqueta === serieResaltada ? "font-semibold" : ""}`}>
              <i className="h-1 w-3 shrink-0 rounded-full" style={{ background: s.color }} />
              <strong className="min-w-6 text-right font-bold tabular-nums text-text">{valorTexto(filaActiva.valores[j])}</strong>
              <span className="text-text-muted">{s.etiqueta}</span>
            </div>)}
            {totalApiladoActivo !== null && filasTooltip.length > 1 && (
              <div className="mt-1 flex items-center gap-2 border-t border-border pt-1">
                <i className="h-1 w-3 shrink-0" />
                <strong className="min-w-6 text-right font-bold tabular-nums text-text">{valorTexto(totalApiladoActivo)}</strong>
                <span className="text-text-muted">Total</span>
              </div>
            )}
          </>}
        </div>}
        <span className="sr-only" aria-live="polite">{filaActiva ? `${etiquetaDe(filaActiva.mes, true)}: ${enVista.map(({ s, j }) => `${s.etiqueta} ${valorA11y(filaActiva.valores[j])}`).join(", ")}` : ""}</span>
      </div>}
  </div>;
}
