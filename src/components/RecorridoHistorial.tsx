"use client";

import { Fragment, useEffect, useId, useRef, useState } from "react";
import { hoyEnOficina } from "@/lib/consulta";
import { repartirEtiquetasPx } from "@/lib/linea-tiempo";
import {
  calcularRecorrido, diaRecorrido, type FilaRecorrido, type HechosRecorrido, type PuntoRecorrido, type RegistroRecorrido,
} from "@/lib/recorrido-historial";
import type { SeccionId } from "@/lib/secciones";
import { AcentoBloque } from "./AcentoBloque";
import { PanelAlPasar } from "./PanelAlPasar";
import { CabeceraVentana } from "./VentanaAnclada";

const COLOR = {
  neutro: "var(--progress-pending)",
  normal: "var(--bloque-recorrido)",
  tarde: "var(--tramo-fuera)",
  devuelta: "var(--tramo-ajustado)",
  recuperada: "var(--tramo-trabajo)",
  // Los colores de fase de los aros de cada compañero.
  planteo: "var(--fase-planteando-relleno)",
  revision: "var(--fase-revision-relleno)",
  vacio: "transparent",
};
const ALTO_FILA = 20;
const ETAPA = { planteo: "Planteo", revision: "Revisión" };
const FOCO = "cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--hero-anillo)]";
const pct = (x: number) => `${x}%`;
type Recorrido = ReturnType<typeof calcularRecorrido>;

/** Planteado: una línea por tramo, «Planteo · 09:25 → 09:34 · Iván». */
function RegistrosPlanteo({ registros }: { registros: RegistroRecorrido[] }) {
  const variasOf = new Set(registros.map((r) => r.referencia)).size > 1;
  return (
    <ul className="divide-y divide-border text-[11px] leading-4 text-text">
      {registros.map((r, i) => (
        <Fragment key={i}>
          {variasOf && r.referencia !== registros[i - 1]?.referencia && (
            <li className="pb-0.5 pt-1.5 text-[10px] font-semibold text-text-muted">OF {r.referencia}</li>
          )}
          {r.tramo === "nota" || !r.tramo ? (
            <li className="py-1 pl-[4.5rem] text-[10.5px]"
              style={{ color: r.vuelve ? COLOR.recuperada : "var(--text-muted)" }}>{r.texto}</li>
          ) : (
            <li className="grid grid-cols-[4rem_10.5rem_1fr] items-baseline gap-x-2 py-1">
              <span className="flex items-center gap-1.5 font-semibold">
                <span aria-hidden="true" className="inline-block size-2 rounded-[2px]" style={{ background: COLOR[r.tramo] }} />
                {ETAPA[r.tramo]}
              </span>
              <span className="whitespace-nowrap tabular-nums text-text-muted">{r.cuando}</span>
              <span>
                <span style={r.devuelta ? { color: COLOR.devuelta } : undefined}>{r.texto}</span>
                {r.aviso && <span className="ml-2 text-text-muted">{r.aviso}</span>}
              </span>
            </li>
          )}
        </Fragment>
      ))}
    </ul>
  );
}

function Registros({ registros }: { registros: RegistroRecorrido[] }) {
  if (registros.some((r) => r.tramo)) return <RegistrosPlanteo registros={registros} />;
  return (
    <ul className="divide-y divide-border text-[11px] leading-4 text-text">
      {registros.map((r, i) => (
        <li key={i} className="grid grid-cols-[2.4rem_1fr] gap-x-2 py-1">
          <span className="tabular-nums text-text-muted">{r.fecha ? diaRecorrido(r.fecha) : "—"}</span>
          <div className="flex flex-wrap items-baseline gap-x-2">
            {r.referencia && <strong className="font-semibold">{r.referencia}</strong>}
            <span style={r.devuelta ? { color: COLOR.devuelta } : undefined}>{r.texto}{r.por && ` por ${r.por}`}</span>
            {r.aviso && <span className="text-text-muted">{r.aviso}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function PanelFase({ fila }: { fila: FilaRecorrido }) {
  return (
    <>
      <CabeceraVentana titulo={fila.titulo} nota={fila.resumen} />
      {fila.estado && <p className="mb-1 text-[11px] font-semibold text-text">{fila.estado}</p>}
      {fila.grupos.map((g) => (
        <div key={g.numero} className="mt-1.5">
          {g.separador && <p className="text-[11px] font-semibold" style={{ color: COLOR.recuperada }}>{g.separador}</p>}
          <p className="border-b border-border py-0.5 text-[10px] font-semibold text-text-muted">{g.subtitulo}</p>
          <Registros registros={g.registros} />
          {g.cancelacion && <p className="text-[11px] text-text-muted">{g.cancelacion}</p>}
        </div>
      ))}
    </>
  );
}

function Punto({ punto, fase }: { punto: PuntoRecorrido; fase: string }) {
  const fecha = diaRecorrido(punto.fecha);
  const etiqueta = `${fase} · ${fecha} · ${punto.registros.map((r) => r.referencia || r.texto).join(", ")}`;
  const tam = punto.grande ? 9 : punto.hueco || punto.tono === "devuelta" ? 7 : 6;
  return (
    <div className="absolute top-1/2 z-20 flex -translate-1/2 focus-within:z-30" style={{ left: pct(punto.x) }}>
      <PanelAlPasar
        etiqueta={etiqueta} ancho={400}
        claseBoton={`${FOCO} grid size-6 place-items-center`}
        contenido={<><CabeceraVentana titulo={fase} nota={fecha} /><Registros registros={punto.registros} /></>}
      >
        <span className="sr-only">{etiqueta}</span>
        <span
          aria-hidden="true"
          className="rounded-full border"
          style={{
            width: tam, height: tam,
            borderColor: punto.hueco ? COLOR[punto.tono] : "var(--surface)",
            borderWidth: punto.hueco ? 1.5 : 1,
            background: punto.hueco ? "var(--surface)" : COLOR[punto.tono],
          }}
        />
      </PanelAlPasar>
    </div>
  );
}

const anchoTexto = (texto: string) => texto.length * 5.6;
/** Lo mínimo que ocupa una barra de n tramos: 6 px cada uno y 3 de hueco.
 *  Con pocos días la barra se estira más allá de su fecha final, y los
 *  rótulos tienen que empezar después de lo que se ve, no de la fecha. */
const anchoMinimoBarra = (tramos: number) => Math.max(1, tramos) * 6 + Math.max(0, tramos - 1) * 3;

function Rotulo({ lado, x, margen, fechas, extra }: { lado: "izq" | "der"; x: number; margen: number; fechas: string; extra?: string }) {
  // margen: px desde el borde de la barra (incluye lo que se estira por su ancho mínimo).
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 z-10 -translate-y-1/2 whitespace-nowrap text-[10px] leading-none tabular-nums text-text-muted"
      style={lado === "der" ? { left: `calc(${pct(x)} + ${margen}px)` } : { right: `calc(${pct(100 - x)} + ${margen}px)` }}
    >
      <span className="font-semibold text-text">{fechas}</span>{extra && ` · ${extra}`}
    </span>
  );
}

/** Las fechas al lado de cada barra (inicio a la izquierda, fin a la derecha)
 *  o del punto. Si no caben, se juntan en un lado; si pisan las de la vuelta
 *  anterior, se omiten: siguen en el panel. */
function Rotulos({ fila, ancho }: { fila: FilaRecorrido; ancho: number }) {
  let ocupado = -Infinity;
  return fila.grupos.flatMap((g) => {
    if (!g.desde || !g.hasta || g.x0 === undefined || g.x1 === undefined) return [];
    const barra = g.desde < g.hasta;
    const margen = barra ? 5 : 7;
    const ini = diaRecorrido(g.desde);
    const fin = diaRecorrido(g.hasta);
    const x0 = g.x0 / 100 * ancho;
    const tramos = fila.tramos.filter((t) => t.vuelta === g.numero).length;
    // Fin visible: la barra nunca mide menos que sus tramos mínimos.
    const estirado = barra && tramos ? Math.max(0, x0 + anchoMinimoBarra(tramos) - g.x1 / 100 * ancho) : 0;
    const x1 = g.x1 / 100 * ancho + estirado;
    const conExtra = (t: string) => anchoTexto(g.extra ? `${t} · ${g.extra}` : t);
    const cabeDer = (t: string) => !ancho || x1 + margen + conExtra(t) <= ancho + 8;
    const cabeIzq = (w: number) => !ancho || x0 - margen - w >= 0;
    let piezas: { lado: "izq" | "der"; fechas: string; extra?: string; desde: number; hasta: number }[];
    const der = (fechas: string) => ({ lado: "der" as const, fechas, extra: g.extra, desde: x1 + margen, hasta: x1 + margen + conExtra(fechas) });
    const izq = (fechas: string, extra?: string) => {
      const w = anchoTexto(extra ? `${fechas} · ${extra}` : fechas);
      return { lado: "izq" as const, fechas, extra, desde: x0 - margen - w, hasta: x0 - margen };
    };
    if (!barra) piezas = [cabeDer(ini) || !cabeIzq(conExtra(ini)) ? der(ini) : izq(ini, g.extra)];
    else if (cabeIzq(anchoTexto(ini)) && cabeDer(fin)) piezas = [izq(ini), der(fin)];
    else if (cabeDer(`${ini} → ${fin}`) || !cabeIzq(conExtra(`${ini} → ${fin}`))) piezas = [der(`${ini} → ${fin}`)];
    else piezas = [izq(`${ini} → ${fin}`, g.extra)];
    if (ancho && Math.min(...piezas.map((p) => p.desde)) < ocupado + 4) return [];
    ocupado = Math.max(ocupado, ...piezas.map((p) => p.hasta));
    return piezas.map((p) => (
      <Rotulo key={`${g.numero}-${p.lado}`} lado={p.lado} x={p.lado === "der" ? g.x1! : g.x0!}
        margen={p.lado === "der" ? margen + estirado : margen} fechas={p.fechas} extra={p.extra} />
    ));
  });
}

function Fila({ fila, ancho }: { fila: FilaRecorrido; ancho: number }) {
  const panel = <PanelFase fila={fila} />;
  // Una barra por vuelta: los tramos que la parten (planteo y revisión, o la
  // meta) siguen teniendo un solo disparador.
  const bandas = new Map<number, FilaRecorrido["tramos"]>();
  for (const tramo of fila.tramos) bandas.set(tramo.vuelta, [...(bandas.get(tramo.vuelta) ?? []), tramo]);
  // Dentro de una barra no hay puntos: la barra ya dice cuándo empieza y acaba.
  const puntos = fila.puntos.filter((p) => !bandas.has(p.registros.at(-1)!.vuelta));
  return (
    <div className="relative grid grid-cols-subgrid items-center [grid-column:1/-1]" style={{ height: ALTO_FILA }}>
      <PanelAlPasar
        etiqueta={fila.titulo} contenido={panel} ancho={400}
        claseBoton={`${FOCO} w-full text-left text-[11px] leading-none hover:bg-[var(--hero-relleno)]`}
        claseContenedor="w-full"
      >
        <span className="block leading-[20px]">{fila.fase}</span>
      </PanelAlPasar>
      <div className="relative h-full">
        {/* El carril, como el de los aros de cada compañero: se ve la fila
            aunque la fase esté vacía (Iván, 15/12/2026). */}
        <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full"
          style={{ background: "var(--hero-relleno, var(--glass-highlight))" }} />
        {[...bandas].map(([vuelta, partes]) => {
          const x = partes[0].x;
          const ultima = partes.at(-1)!;
          const largo = ultima.x + ultima.ancho - x;
          return (
            <div key={vuelta} className="group absolute inset-y-0 z-10" style={{ left: pct(x), width: pct(largo), minWidth: anchoMinimoBarra(partes.length) }}>
              <PanelAlPasar
                etiqueta={fila.titulo} contenido={panel} ancho={400}
                claseContenedor="h-full w-full"
                claseBoton={`${FOCO} relative h-full w-full`}
              >
                <span className="sr-only">{fila.fase}, {vuelta}.ª vuelta. Ver fase completa</span>
                {/* Tramos como los arcos del aro: remate redondo, un hueco entre
                    ellos y, al pasar el ratón, engordan. */}
                <span aria-hidden="true"
                  className="absolute inset-x-0 top-1/2 flex h-1.5 -translate-y-1/2 gap-[3px] transition-[height] duration-100 group-hover:h-2.5">
                  {partes.map((t) => (
                    <span
                      key={t.x}
                      className="h-full min-w-1.5 rounded-full"
                      style={{
                        flex: `${largo ? t.ancho / largo : 1} 1 0`,
                        background: vuelta > 1 && t.tono !== "vacio"
                          ? `repeating-linear-gradient(135deg, ${COLOR[t.tono]} 0 2px, transparent 2px 4px)`
                          : COLOR[t.tono],
                      }}
                    />
                  ))}
                </span>
              </PanelAlPasar>
            </div>
          );
        })}
        {puntos.map((p) => <Punto key={p.fecha} punto={p} fase={fila.fase} />)}
        <Rotulos fila={fila} ancho={ancho} />
      </div>
    </div>
  );
}

function Gantt({ recorrido }: { recorrido: Recorrido }) {
  const medida = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(0);
  useEffect(() => {
    if (!medida.current) return;
    const observador = new ResizeObserver(([entrada]) => setAncho(entrada.contentRect.width));
    observador.observe(medida.current);
    return () => observador.disconnect();
  }, []);

  const meta = recorrido.meta;
  const referencias = [
    ...(meta ? [{ x: meta.x, texto: meta.texto, color: meta.tarde ? COLOR.tarde : "var(--text-muted)", rombo: true }] : []),
    ...recorrido.recuperaciones.map((r) => ({
      x: r.x, texto: `↺ ${diaRecorrido(r.fecha)}`, color: COLOR.recuperada, rombo: false, panel: r,
    })),
    ...(recorrido.hoy !== null ? [{ x: recorrido.hoy, texto: "Hoy", color: "var(--text-muted)", rombo: false }] : []),
  ];
  // Si faltan píxeles, continuamos en otra línea. Las rayas conservan su fecha.
  const bandas: (typeof referencias)[] = [[]];
  const anchoRef = (r: (typeof referencias)[number]) => r.texto.length * 5.4 + (r.rombo ? 14 : 4);
  for (const ref of referencias) {
    const ultima = bandas.at(-1)!;
    if (ancho && ultima.length && ultima.reduce((n, r) => n + anchoRef(r) + 6, 0) + anchoRef(ref) > ancho) {
      bandas.push([ref]);
    } else ultima.push(ref);
  }
  const alto = Math.max(14, bandas.length * 14);
  const visibles = recorrido.marcas.filter((_, i, todas) => ancho >= 350 || i === 0 || i === todas.length - 1
    || (i % 2 === 0 && (ancho >= 220 || i === 2)));
  const marcas = repartirEtiquetasPx(visibles.map((m) => ({ x: m.x / 100 * ancho, w: m.etiqueta.length * 5.6 })), ancho, 3);
  const hueco = recorrido.hueco;
  const rotulo = hueco ? `— ${hueco.dias} d sin actividad —` : "";
  const anchoRotulo = rotulo.length * 5.7;
  const centroRotulo = hueco ? (hueco.desde + hueco.hasta) / 200 * ancho : 0;
  let rotuloPendiente = !!hueco && anchoRotulo + 12 <= (hueco.hasta - hueco.desde) / 100 * ancho;
  const referenciasColocadas = bandas.map((banda) => {
    const tamaños = banda.map((r) => ({
      x: (r.x / 100) * ancho - (r.rombo ? r.texto.length * 2.7 : 0),
      w: anchoRef(r),
    }));
    // El rótulo comparte la banda superior con las referencias. Si repartir
    // las etiquetas lo saca del centro del hueco, se prueba otra línea.
    if (rotuloPendiente) {
      const posiciones = repartirEtiquetasPx([...tamaños, { x: centroRotulo, w: anchoRotulo }], ancho, 6);
      const inicioRotulo = centroRotulo - anchoRotulo / 2;
      const cabe = tamaños.every(({ w }, i) => posiciones[i] + w <= inicioRotulo - 5
        || posiciones[i] >= inicioRotulo + anchoRotulo + 5);
      if (cabe && Math.abs(posiciones.at(-1)! - inicioRotulo) < 0.5) {
        rotuloPendiente = false;
        return { banda, etiquetas: posiciones.slice(0, -1), mostrarRotulo: true };
      }
    }
    return { banda, etiquetas: repartirEtiquetasPx(tamaños, ancho, 6), mostrarRotulo: false };
  });

  return (
    <div
      className="relative grid grid-cols-[80px_minmax(0,1fr)] gap-x-2 pr-2"
      onFocusCapture={(e) => {
        const boton = e.target;
        if (!(boton instanceof HTMLButtonElement) || !boton.matches('[aria-haspopup="dialog"]:focus-visible')) return;
        const anterior = e.currentTarget.querySelector<HTMLElement>('[popover]:popover-open');
        // Al tabular deprisa, el panel anterior puede seguir abierto hasta que
        // se procese su blur. El siguiente disparador tiene que poder abrir ya.
        if (anterior && anterior.id !== boton.getAttribute("aria-controls")) anterior.hidePopover();
      }}
    >
      <div aria-hidden="true" className="col-start-1" />
      <div ref={medida} className="relative col-start-2" style={{ height: alto }}>
        {referenciasColocadas.map(({ banda, etiquetas, mostrarRotulo }, fila) => (
          <div key={fila}>
            {mostrarRotulo && (
              <span className="absolute -translate-x-1/2 whitespace-nowrap text-center text-[10px] leading-[14px] text-text-muted"
                style={{ left: centroRotulo, top: fila * 14, width: anchoRotulo }}>{rotulo}</span>
            )}
            {banda.map((r, i) => (
              <div key={r.texto + i} className="absolute z-30 whitespace-nowrap text-[10px] font-semibold leading-[14px]"
                style={{ left: ancho ? etiquetas[i] : pct(r.x), top: fila * 14, color: r.color }}>
                {"panel" in r ? (
                  <PanelAlPasar
                    etiqueta={r.panel.texto}
                    ancho={340}
                    claseBoton={FOCO}
                    contenido={<><CabeceraVentana titulo="Recuperación" /><p className="text-[11px]">{r.panel.texto}</p>
                      {r.panel.cancelacion && <p className="text-[11px] text-text-muted">{r.panel.cancelacion}</p>}</>}
                  >{r.texto}<span className="sr-only"> · {r.panel.texto}</span></PanelAlPasar>
                ) : <>{r.rombo && <span aria-hidden="true" className="mr-1 inline-block size-1.5 rotate-45 bg-current" />}{r.texto}</>}
              </div>
            ))}
          </div>
        ))}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-full" style={{ height: recorrido.filas.length * ALTO_FILA }}>
          {referencias.map((r, i) => (
            <span key={i} className="absolute inset-y-0 z-[1] border-l border-dashed" style={{ left: pct(r.x), borderColor: r.color }} />
          ))}
        </div>
      </div>
      {recorrido.filas.map((f) => <Fila key={f.fase} fila={f} ancho={ancho} />)}
      <div className="relative col-start-2 h-4 border-t border-border text-[10px] tabular-nums text-text-muted">
        {visibles.map((m, i) => (
          <div key={m.fecha}>
            <span aria-hidden="true" className="absolute top-0 h-0.5 border-l border-border" style={{ left: pct(m.x) }} />
            <span className="absolute top-0.5 whitespace-nowrap" style={{ left: ancho ? marcas[i] : pct(m.x) }}>{m.etiqueta}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function RecorridoHistorial({ pedido, seccion }: { pedido: string; seccion: SeccionId }) {
  const titulo = useId();
  const [recorrido, setRecorrido] = useState<Recorrido | "error" | null>(null);
  useEffect(() => {
    const controlador = new AbortController();
    fetch(`/api/historial/${encodeURIComponent(pedido)}/recorrido?seccion=${seccion}`, { signal: controlador.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const hechos = await r.json() as HechosRecorrido;
        if (!controlador.signal.aborted) setRecorrido(calcularRecorrido(hechos, hoyEnOficina()));
      }).catch(() => {
        if (!controlador.signal.aborted) setRecorrido("error");
      });
    return () => controlador.abort();
  }, [pedido, seccion]);
  const datos = recorrido && recorrido !== "error" ? recorrido : null;
  const recuperaciones = datos?.recuperaciones.length ?? 0;
  return (
    <section aria-labelledby={titulo} aria-busy={recorrido === null}
      className={`bloque-3d mb-4 rounded-xl px-3 py-2 bajo:mb-2${datos ? "" : " min-h-[150px]"}`}>
      <div className="mb-0.5 flex flex-wrap items-baseline justify-between gap-x-2 text-[11px]">
        <h3 id={titulo} data-bloque="recorrido" className="cabecera-bloque flex items-center gap-2 font-semibold uppercase tracking-wide text-text">
          <AcentoBloque tipo="recorrido" />Recorrido del pedido
        </h3>
        {datos && (datos.veredicto || recuperaciones > 0) && (
          <p className="font-semibold">
            {datos.veredicto && <span style={{ color: datos.veredicto.tarde ? COLOR.tarde : "var(--tramo-holgado)" }}>{datos.veredicto.texto}</span>}
            {recuperaciones > 0 && <span style={{ color: COLOR.recuperada }}>
              {datos.veredicto && " · "}{recuperaciones} {recuperaciones === 1 ? "recuperación" : "recuperaciones"}
            </span>}
          </p>
        )}
      </div>
      {recorrido === null && <div role="status" className="mt-2 text-xs text-text-muted">Cargando el recorrido…</div>}
      {recorrido === "error" && <p role="status" className="mt-2 text-xs text-text-muted">No se pudo cargar el recorrido</p>}
      {datos && (datos.filas.length
        ? <Gantt recorrido={datos} />
        : <p className="mt-2 text-xs text-text-muted">Sin datos del recorrido</p>)}
    </section>
  );
}
