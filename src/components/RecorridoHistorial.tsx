"use client";

import { useEffect, useId, useRef, useState } from "react";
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
};
const FOCO = "cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--hero-anillo)]";
const pct = (x: number) => `${x}%`;
type Recorrido = ReturnType<typeof calcularRecorrido>;

function Registros({ registros }: { registros: RegistroRecorrido[] }) {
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
        etiqueta={etiqueta} ancho={340}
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

function Fila({ fila }: { fila: FilaRecorrido }) {
  const panel = <PanelFase fila={fila} />;
  // Los tramos que la meta parte en dos siguen teniendo un solo disparador.
  const bandas = new Map<number, FilaRecorrido["tramos"]>();
  for (const tramo of fila.tramos) bandas.set(tramo.vuelta, [...(bandas.get(tramo.vuelta) ?? []), tramo]);
  return (
    <div className="relative grid h-[17px] grid-cols-subgrid items-center [grid-column:1/-1]">
      <PanelAlPasar
        etiqueta={fila.titulo} contenido={panel} ancho={340}
        claseBoton={`${FOCO} h-[17px] w-full text-left text-[11px] leading-none hover:bg-[var(--hero-relleno)]`}
        claseContenedor="w-full"
      >
        {fila.fase}
      </PanelAlPasar>
      <div className="relative h-full">
        <span aria-hidden="true" className="absolute inset-x-0 top-1/2 border-t border-border" />
        {[...bandas].map(([vuelta, partes]) => {
          const x = partes[0].x;
          const ultima = partes.at(-1)!;
          const ancho = ultima.x + ultima.ancho - x;
          return (
            <div key={vuelta} className="absolute inset-y-0 z-10" style={{ left: pct(x), width: pct(ancho) }}>
              <PanelAlPasar
                etiqueta={fila.titulo} contenido={panel} ancho={340}
                claseContenedor="h-full w-full"
                claseBoton={`${FOCO} relative h-full w-full hover:bg-[var(--hero-relleno)]`}
              >
                <span className="sr-only">{fila.fase}, {vuelta}.ª vuelta. Ver fase completa</span>
                <span aria-hidden="true" className="absolute inset-x-0 top-1/2 flex h-1 -translate-y-1/2 overflow-hidden rounded-full">
                  {partes.map((t) => (
                    <span
                      key={t.x}
                      className="h-full"
                      style={{
                        width: pct(t.ancho / ancho * 100),
                        background: vuelta > 1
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
        {fila.puntos.map((p) => <Punto key={p.fecha} punto={p} fase={fila.fase} />)}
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
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-full" style={{ height: recorrido.filas.length * 17 }}>
          {referencias.map((r, i) => (
            <span key={i} className="absolute inset-y-0 z-[1] border-l border-dashed" style={{ left: pct(r.x), borderColor: r.color }} />
          ))}
        </div>
      </div>
      {recorrido.filas.map((f) => <Fila key={f.fase} fila={f} />)}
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
