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
import { cargaDelAnillo, type ItemCarga } from "@/lib/equipo";
import { AnilloCarga } from "./AnilloCarga";
import type { FacetRevision } from "@/lib/revision";
import type { Seccion } from "@/lib/secciones";
import type { FueraHoy } from "@/lib/disponibilidad";
import { ChipFuera } from "./Disponibilidad";

/** Tarjeta compacta de un compañero: su anillo de carga alrededor del avatar
 *  (ver AnilloCarga), su nombre y lo que está fichando AHORA. Zona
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

  // Cuenta PEDIDOS, no OFs: un pedido con varias OF es un pedido.
  const porFase = agruparPorFase(facets, seccion);
  const carga = cargaDelAnillo({
    revisiones,
    grupos: porFase.map((g) => ({
      id: g.id,
      label: g.label,
      color: g.relleno,
      items: g.items.map((f) => ({ id: f.pedido.id, atrasado: !!f.atrasado })),
    })),
    colorRevisar: ROL.revisar.relleno,
  });
  const tarde = carga.tarde;
  const resumen = [
    `${operario.nombre}: ${carga.total} ${carga.total === 1 ? "pedido" : "pedidos"} en su panel`,
    revisiones.length > 0 ? `${revisiones.length} por revisar` : null,
    ...carga.propios.map((t) => `${t.label}: ${t.n}`),
    tarde > 0 ? `fuera de fecha: ${tarde}` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <div
      ref={rootRef}
      // 170 px de mínimo y no 230: con 230, en una pantalla de 1024 px la
      // quinta persona bajaba sola a otra fila y ocupaba todo el ancho. El
      // nombre ya se recorta (truncate) si no cabe.
      // 200 px de mínimo: el anillo se lleva 60 y a la derecha tiene que caber
      // «Revisando 0:15:46». Con 170 el reloj se montaba encima del verbo. El
      // nombre y el cliente se recortan (truncate) si no caben.
      className="relative min-w-[200px] flex-1"
    >
      <button
        onClick={onToggle}
        aria-expanded={expanded}
        // `tarjeta-companero`: al pasar el ratón se oscurece un poco, como los
        // chips y botones de la casa, para que se vea que se abre (ver hero.css).
        className={`tarjeta-companero glass-panel flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left bajo:py-1.5 transition-colors ${expanded ? "ring-1 ring-brand-400" : ""} ${live ? `fila-fichando-${live.rol}` : ""}`}
      >
        {/* El anillo manda en la altura (60 px): a la derecha caben como mucho
            tres líneas, así que todas las tarjetas de una fila miden lo mismo,
            fiche o no (Iván, 16/10/2026). */}
        <AnilloCarga
          carga={carga}
          titulo={`${operario.nombre} · ${carga.total} ${carga.total === 1 ? "pedido" : "pedidos"}`}
          resumen={resumen}
          // En el centro, cuántos pedidos tiene en su panel (los suyos y los
          // que revisa), sin más: el anillo dice de qué color es cada uno y el
          // nombre ya dice quién es, así que las iniciales sobraban (Iván,
          // 03/12/2026).
          centro={
            <span className="relative text-[17px] font-bold leading-none tabular-nums text-text" aria-hidden="true">
              {carga.total}
            </span>
          }
        />

        {/* Dos renglones de altura fija, SIEMPRE, con un solo borde izquierdo:
            quién y su estado (qué ficha con su reloj, ausencia o sin fichar).
            Así caen a la misma altura en todas las tarjetas de la fila (Iván,
            02-03/12/2026: «bien colocado, escuadrado»). La carga no se repite
            en texto: la cuenta el anillo. */}
        <div className="grid min-w-0 flex-1 grid-rows-[1.5rem_1rem] content-center items-center gap-y-0.5">
          {/* El nombre manda: es lo que se busca al mirar la fila (Iván,
              03/12/2026). Sin flecha al lado: la tarjeta no despliega nada,
              abre su panel. */}
          <span className="truncate text-[15px] font-bold leading-6 tracking-tight text-text">{operario.nombre}</span>

          {/* Renglón 2, SU ESTADO. Fichando: el verbo y el pedido juntos, que
              se lean de una vez —«Revisando AR.26.05844»—, y el reloj al
              segundo a la derecha. Con el pedido en otra línea no se entendía
              que el «Revisando» iba con él (Iván, 03/12/2026). El cliente, al
              pasar el ratón: con cinco compañeros como mucho cabe el código,
              no los dos. Sin reloj: la ausencia de Bizneo (vacaciones, fuera
              unas horas, en casa), que se vea antes de pasarle trabajo; si
              no la hay, «Sin fichar ahora». */}
          {live ? (
            <div
              className={`flex min-w-0 items-center gap-1.5 text-[11px] leading-4 ${ROL[live.rol].texto}`}
              title={live.pedidos.map((p) => `${p.codigo} · ${p.cliente}`).join("\n")}
            >
              <span className="min-w-0 truncate">
                <span className="font-semibold">{live.rol === "revisar" ? "Revisando" : "Planteando"}</span>{" "}
                <span className="font-medium text-text">
                  {live.pedidos.length > 1 ? `${live.pedidos.length} pedidos` : live.pedido.codigo}
                </span>
              </span>
              {/* El punto vivo, con el reloj y no delante del verbo: delante
                  sangraba la línea y los textos no caían en el mismo borde. */}
              <LiveDot rol={live.rol} className="ml-auto size-1.5" />
              <RelojVivo desde={live.desde} previoSeg={live.previoSeg} parte={live.parte} className="shrink-0 font-bold tabular-nums" />
            </div>
          ) : fuera ? (
            <div className="min-w-0">
              <ChipFuera f={fuera} hoy={hoy} className="w-fit max-w-full" />
            </div>
          ) : (
            <div className="truncate text-[11px] leading-4 text-text-muted">Sin fichar ahora</div>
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
          fueraDeFecha={tarde}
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
