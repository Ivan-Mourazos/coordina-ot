"use client";

import { memo, useRef } from "react";
import type { Operario, Rol } from "@/lib/types";
import { ROL } from "@/lib/estado";
import type { Facet } from "./PedidoCard";
import { PanelCompanero } from "./PanelCompanero";
import { LiveDot } from "./LiveBadge";
import { RelojVivo } from "./RelojVivo";
import type { LiveInfo } from "./Board";
import { agruparPorFase } from "@/lib/fases-tablero";
import { bloquesDeCarga, type ItemCarga } from "@/lib/equipo";
import type { FacetRevision } from "@/lib/revision";
import type { Seccion } from "@/lib/secciones";
import { tintaSobre } from "@/lib/tinta";
import type { FueraHoy } from "@/lib/disponibilidad";
import { ChipFuera } from "./Disponibilidad";

/** Tarjeta compacta de un compañero: nombre, si está fichando AHORA (y con
 *  qué rol), y una barra con la distribución de sus OF por fase. Zona
 *  droppable (arrastra un parte encima para asignárselo). Al pulsar,
 *  despliega sus partes agrupados sin robar sitio a la bandeja. */
export const TecnicoCard = memo(function TecnicoCard({
  operario,
  facets,
  revisiones,
  porRevisar = [],
  operarios = [],
  seccion,
  live,
  expanded,
  onToggle,
  onClose,
  onOpen,
  onFichar,
  onDesficharVarias,
  completarPedido,
  onCoger,
  fuera = null,
  hoy = "",
}: {
  /** Si hoy está fuera (o en casa) según Bizneo. */
  fuera?: FueraHoy | null;
  /** Hoy, para decir cuándo vuelve («mañana», «el lun 24»). */
  hoy?: string;
  operario: Operario;
  facets: Facet[];
  /** Pedidos que le toca revisar (por_revisar o en_revision a su nombre). */
  revisiones: ItemCarga[];
  /** Los mismos pedidos enteros, para el bloque «Por revisar» del panel. */
  porRevisar?: FacetRevision[];
  /** Para el avatar del autor en cada línea de «Por revisar». */
  operarios?: Operario[];
  /** De qué sección es lo que se está pintando. De ella sale el ORDEN de las
   *  columnas (ver `ordenFases` en lib/secciones.ts). */
  seccion: Seccion;
  live: LiveInfo | null;
  expanded: boolean;
  onToggle: () => void;
  onClose: () => void;
  onOpen: (f: Facet) => void;
  onFichar: (ofIds: string[], rol: Rol) => void;
  /** Para el reloj en varias OF a la vez; lo usa la pausa por pedido de
   *  PedidoLinea (ver desficharVarias en Board). */
  onDesficharVarias: (ofIds: string[]) => void;
  completarPedido: (pedidoId: string) => void;
  /** Quedarse con un pedido suyo, desde su panel. Lo pregunta el Board. */
  onCoger?: (f: Facet) => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);

  // La barra cuenta PEDIDOS, no OFs, para que case con el "N ped" de al lado:
  // dos números distintos midiendo lo mismo obligan a mirar dos veces.
  const porFase = agruparPorFase(facets, seccion).map((g) => ({ ...g, n: g.items.length }));
  const bloques = bloquesDeCarga({
    revisiones,
    grupos: porFase.map((g) => ({
      label: g.label,
      color: g.relleno,
      items: g.items.map((f) => ({ id: f.pedido.id, atrasado: !!f.atrasado })),
    })),
    vivo: live ? { id: live.pedido.id, revisando: live.rol === "revisar" } : null,
    colorRevisar: ROL.revisar.relleno,
  });
  const tarde = bloques.filter((b) => b.atrasado).length;
  // La barra se reparte entre LOS SUYOS, no contra el más cargado del equipo:
  // hay quien coge doce de golpe y quien los coge de dos en dos, así que
  // comparar cuántos tiene asignados cada uno no dice quién va más cargado.
  // Cuántos lo dice el «N ped»; la barra dice en qué está.
  //
  // Con muchos pedidos el bloque se queda en unos pocos px y el hueco de 1 px
  // se comería la mitad: entonces van pegados y se lee por tramos de color.
  const ancho = `${100 / Math.max(1, bloques.length)}%`;
  const conHueco = bloques.length <= 30;
  const resumen = [
    revisiones.length > 0 ? `Por revisar: ${revisiones.length}` : null,
    ...porFase.filter((f) => f.n).map((f) => `${f.label}: ${f.n}`),
    tarde > 0 ? `Fuera de fecha: ${tarde}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      ref={rootRef}
      // 170 px de mínimo y no 230: con 230, en una pantalla de 1024 px la
      // quinta persona bajaba sola a otra fila y ocupaba todo el ancho. El
      // nombre ya se recorta (truncate) si no cabe.
      className="relative min-w-[170px] flex-1"
    >
      <button
        onClick={onToggle}
        aria-expanded={expanded}
        className={`glass-panel w-full rounded-xl px-3 py-2 text-left bajo:py-1.5 transition-colors ${expanded ? "ring-1 ring-brand-400" : ""} ${live ? `fila-fichando-${live.rol}` : ""}`}
      >
        <div className="flex items-center gap-1.5">
          <span
            className="grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white"
            style={{ background: operario.color, color: tintaSobre(operario.color) }}
          >
            {operario.iniciales}
          </span>
          <span className="truncate text-xs font-semibold text-text">{operario.nombre}</span>

          {/* Cuánto lleva. En qué está cargado lo dice la barra de abajo, así
              que aquí no se repiten distintivos por fase. */}
          <span className="ml-auto shrink-0 text-[10px] text-text-muted">
            {facets.length} ped
            {revisiones.length > 0 && (
              <>
                {" · "}
                <span className={ROL.revisar.texto}>{revisiones.length} rev</span>
              </>
            )}
            {tarde > 0 && (
              <>
                {" · "}
                <span className="font-semibold text-error">{tarde} tarde</span>
              </>
            )}
          </span>

          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className={`size-3 shrink-0 text-text-muted transition-transform ${expanded ? "rotate-180" : ""}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>

        {/* QUÉ ESTÁ FICHANDO AHORA, en su propia línea y con el reloj al
            segundo: que se vea que de verdad está trabajando en ello. En la
            línea del nombre no cabía y se quedaba en «Tamara Vi… AR.26.0…»
            (Iván, 16/10/2026). */}
        {live && (
          <div
            className={`mt-1 flex min-w-0 items-center gap-1.5 text-[11px] font-semibold ${ROL[live.rol].texto}`}
            title={live.pedidos.map((p) => `${p.codigo} · ${p.cliente}`).join("\n")}
          >
            <LiveDot rol={live.rol} className="size-1.5" />
            <span className="shrink-0">{live.rol === "revisar" ? "Revisando" : "Planteando"}</span>
            {/* Con VARIOS pedidos a la vez, cuántos y sus códigos (el cliente
                ya no cabe; sale al pasar el ratón). Con uno, código y cliente. */}
            {live.pedidos.length > 1 ? (
              <span className="min-w-0 truncate">
                {live.pedidos.length} pedidos{" "}
                <span className="font-normal text-text-muted">· {live.pedidos.map((p) => p.codigo).join(" · ")}</span>
              </span>
            ) : (
              <span className="min-w-0 truncate">
                {live.pedido.codigo} <span className="font-normal text-text-muted">· {live.pedido.cliente}</span>
              </span>
            )}
            <RelojVivo desde={live.desde} previoSeg={live.previoSeg} parte={live.parte} className="ml-auto shrink-0 font-bold" />
          </div>
        )}
        {/* La línea va en TODAS, también sin reloj: si solo la llevaran las de
            quien ficha, las tarjetas de una misma fila salían de dos alturas
            (Iván, 16/10/2026). Y de paso se ve quién está parado. */}
        {!live && (
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-text-muted">
            <span className="size-1.5 shrink-0 rounded-full bg-text-muted/40" aria-hidden="true" />
            <span className="shrink-0">Sin fichar ahora</span>
            {/* Vacaciones, ausente, unas horas fuera o en casa (Bizneo): que se
                vea antes de pasarle trabajo. En esta misma línea para no
                descuadrar la altura de la fila. Quien ficha ya está aquí. */}
            {fuera && <ChipFuera f={fuera} hoy={hoy} className="ml-auto min-w-0" />}
          </div>
        )}

        {/* Barra de carga: un bloque por pedido, del color de su columna y en
            el orden de la zona de arriba (ver bloquesDeCarga). Dice EN QUÉ
            está cargado cada uno; cuánto lo dice el número de arriba. El relleno
            permanece opaco: el pulso lo apagaba y LiveDot ya señala la actividad
            junto al código. Los fuera de fecha llevan una raya roja debajo,
            que el color de la fase ya está cogido. */}
        <div className="mt-1.5 bajo:mt-1" title={resumen}>
          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--glass-highlight)] ring-1 ring-inset ring-black/10 dark:ring-white/10">
            {bloques.map((b) => (
              <span key={`${b.fase}-${b.id}`} className={`h-full shrink-0 last:pr-0 ${conHueco ? "pr-px" : ""}`} style={{ width: ancho }}>
                <span
                  className="block h-full"
                  style={{ background: b.color }}
                />
              </span>
            ))}
          </div>
          {tarde > 0 && (
            <div aria-hidden="true" className="mt-px flex h-0.5 w-full">
              {bloques.map((b) => (
                <span key={`${b.fase}-${b.id}`} className={`h-full shrink-0 last:pr-0 ${conHueco ? "pr-px" : ""}`} style={{ width: ancho }}>
                  {b.atrasado && <span className="block h-full rounded-full bg-red-600" />}
                </span>
              ))}
            </div>
          )}
        </div>
      </button>

      {/* El panel se pinta aquí, pero se posiciona y se cierra solo: eso lo
          lleva PanelFlotante, compartido con el desplegable «+N más». */}
      {expanded && (
        <PanelCompanero
          operario={operario}
          facets={facets}
          seccion={seccion}
          live={live}
          porRevisar={porRevisar}
          operarios={operarios}
          onOpen={onOpen}
          onCerrar={onClose}
          onFichar={onFichar}
          onDesficharVarias={onDesficharVarias}
          completarPedido={completarPedido}
          onCoger={onCoger}
        />
      )}
    </div>
  );
});
