"use client";

import type { Operario, Rol } from "@/lib/types";
import { agruparPorFase, fondoGrupo } from "@/lib/fases-tablero";
import type { Seccion } from "@/lib/secciones";
import { ROL } from "@/lib/estado";
import type { Facet } from "./PedidoCard";
import type { LiveInfo } from "./Board";
import { PedidoLinea } from "./PedidoLinea";
import { LiveDot } from "./LiveBadge";
import { RelojVivo } from "./RelojVivo";
import { BotonCerrarPanel, PanelFlotante } from "./PanelFlotante";
import { tintaSobre } from "@/lib/tinta";
import type { FacetRevision } from "@/lib/revision";
import { LineaRevisar } from "./LineaRevisar";
import { SoloLecturaProvider } from "./SoloLectura";

/** El trabajo de un compañero: sus fases EN LISTA, una debajo de otra y cada
 *  una en su bloque con relieve, con una línea por pedido.
 *
 *  En columnas —como tu propia zona— no cabía: cuatro fases repartiéndose el
 *  ancho del panel dejaban la línea del pedido sin sitio para el cliente, y
 *  aquí se viene justo a ver en qué anda alguien. A lo largo caben todas, y el
 *  panel ya trae su propio scroll.
 *
 *  Es de SOLO CONSULTA: sobre el trabajo de otro no se ficha ni se cambia de
 *  estado ni se reasigna nada. Cada pedido lleva un candado con el motivo
 *  (ver motivoBloqueo en lib/fases-tablero.ts), y el contenedor hace scroll
 *  (PanelFlotante) en vez de recortar la lista: se ve todo lo que tiene. */
export function PanelCompanero({
  operario,
  facets,
  seccion,
  live,
  porRevisar = [],
  fueraDeFecha = 0,
  operarios = [],
  onOpen,
  onCerrar,
  onFichar,
  onDesficharVarias,
  completarPedido,
  onCoger,
}: {
  operario: Operario;
  facets: Facet[];
  /** De qué sección es lo que se está pintando. De ella sale el ORDEN de las
   *  columnas (ver `ordenFases` en lib/secciones.ts). */
  seccion: Seccion;
  live: LiveInfo | null;
  /** Lo que le toca revisar (por_revisar o en_revision a su nombre). */
  porRevisar?: FacetRevision[];
  /** Pedidos distintos fuera de fecha (suyos o que revisa). La tarjeta ya no
   *  lo marca: se dice aquí, al abrirla (Iván, 02/12/2026). */
  fueraDeFecha?: number;
  /** Para el avatar del autor en cada línea de «Por revisar». */
  operarios?: Operario[];
  onOpen: (f: Facet) => void;
  onCerrar: () => void;
  onFichar: (ofIds: string[], rol: Rol) => void;
  /** Para el reloj en varias OF a la vez; lo usa la pausa por pedido de
   *  PedidoLinea (ver desficharVarias en Board). */
  onDesficharVarias: (ofIds: string[]) => void;
  completarPedido: (pedidoId: string) => void;
  /** Quedarse con uno de sus pedidos. Lo pregunta el Board. */
  onCoger?: (f: Facet) => void;
}) {
  const grupos = agruparPorFase(facets, seccion);
  const conItems = grupos.filter((g) => g.items.length > 0);
  const nOFs = facets.reduce((n, f) => n + f.ofs.length, 0);
  // La ficha se abre por el pedido: el resto del Facet no se usa al abrir.
  const abrirRevision = (f: FacetRevision) =>
    onOpen({ pedido: f.pedido, locationId: null, ofs: f.ofs, atrasado: false });

  return (
    <PanelFlotante titulo={operario.nombre} onCerrar={onCerrar}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span
          className="grid size-7 place-items-center rounded-full text-[11px] font-bold text-white"
          style={{ background: operario.color, color: tintaSobre(operario.color) }}
        >
          {operario.iniciales}
        </span>
        <h2 className="text-sm font-semibold text-text">{operario.nombre}</h2>
        <span className="text-[11px] text-text-muted">
          {facets.length} pedido{facets.length === 1 ? "" : "s"} · {nOFs} OF
          {fueraDeFecha > 0 && (
            <>
              {" · "}
              <span className="font-semibold text-error">{fueraDeFecha} fuera de fecha</span>
            </>
          )}
        </span>

        {live && (
          <span
            className={`flex items-center gap-1.5 text-[11px] font-semibold ${ROL[live.rol].texto}`}
          >
            <LiveDot rol={live.rol} className="size-1.5" />
            {ROL[live.rol].label} {live.pedidos.length > 1 ? `${live.pedidos.length} pedidos` : live.pedido.codigo}
            <RelojVivo desde={live.desde} previoSeg={live.previoSeg} parte={live.parte} className="font-normal opacity-90" />
          </span>
        )}

        {/* Del contexto y no del `onCerrar` de arriba: ese desmonta el panel en
            seco y se saltaría la animación de salida. */}
        <BotonCerrarPanel className="ml-auto" />
      </div>

      {/* Lo que le toca revisar, delante como en tu zona («Te toca revisar»):
          la tarjeta ya lo contaba («N rev») y aquí no salía. Misma línea que
          la tuya, con el avatar del autor; en solo lectura para que no
          aparezca «Empezar revisión» sobre la revisión de otro. */}
      {/* UN solo `filas-alineadas` para «Por revisar» y las fases: con uno por
          bloque, cada cual calculaba su columna de familias y no casaban. */}
      <div className="filas-alineadas">
      {porRevisar.length > 0 && (
        <section className="bloque-3d mb-2.5 rounded-xl p-2.5" style={{ background: fondoGrupo(ROL.revisar.relleno) }}>
          <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--fase-revision-texto)" }}>
            <span className="size-2 rounded-full" style={{ background: ROL.revisar.relleno }} />
            Por revisar · {porRevisar.length}
          </h3>
          <SoloLecturaProvider value={true}>
            <div className="flex flex-col gap-1">
              {porRevisar.map((f) => (
                <LineaRevisar
                  key={f.pedido.id}
                  facet={f}
                  miId={operario.id}
                  operarios={operarios}
                  onOpen={() => abrirRevision(f)}
                  onEmpezar={() => {}}
                  onFichar={onFichar}
                  onDesficharVarias={onDesficharVarias}
                />
              ))}
            </div>
          </SoloLecturaProvider>
        </section>
      )}

      {conItems.length === 0 ? (
        porRevisar.length > 0 ? null : (
        <p className="py-2 text-[11px] text-text-muted">Sin pedidos asignados.</p>
        )
      ) : (
        // Las fases EN LISTA, una debajo de otra y cada una en su bloque con
        // relieve. En columnas repartidas el ancho no daba: el cliente del
        // pedido se recortaba o desaparecía, y aquí se viene justo a ver en qué
        // anda un compañero. A lo ancho solo caben tres o cuatro fases; a lo
        // largo caben todas, y el panel ya tiene su propio scroll.
        <div className="flex flex-col gap-2.5">
          {conItems.map((g) => (
            // Caja de la fase (tintada en claro, carbón hundido en oscuro) y cabecera en su tinta: las
            // filas destacan sobre ella (ver `fondoGrupo`).
            <section key={g.id} className="bloque-3d rounded-xl p-2.5" style={{ background: fondoGrupo(g.relleno) }}>
              <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide" style={{ color: g.tinta }}>
                <span className="size-2 rounded-full" style={{ background: g.relleno }} />
                {g.label} · {g.items.length}
              </h3>
              {/* Sin tope: el contenedor (PanelFlotante) ya hace scroll con
                  max-h-[60vh], así que recortar aquí solo escondería pedidos
                  que el scroll podría alcanzar igualmente. */}
              <div className="flex flex-col gap-1">
                {g.items.map((f) => (
                  <PedidoLinea
                    key={f.pedido.id}
                    facet={f}
                    fase={g.id}
                    onOpen={onOpen}
                    onFichar={onFichar}
                    onDesficharVarias={onDesficharVarias}
                    completarPedido={completarPedido}
                    soloConsulta
                    onCoger={onCoger}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      </div>
    </PanelFlotante>
  );
}
