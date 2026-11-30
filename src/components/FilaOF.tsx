"use client";

import type { MouseEvent, ReactNode } from "react";
import { CopiarCodigo } from "./CopiarCodigo";
import type { OF, Operario } from "@/lib/types";
import { tiempoTotalOF } from "@/lib/types";
import { ESTADO, ROL, fmtMin, fmtMinEnteros } from "@/lib/estado";
import { relativoA, type TonoFecha } from "@/lib/fechas";
import { correccionDe } from "@/lib/devolucion";
import { FamiliaIcon } from "./FamiliaTag";
import { LiveDot } from "./LiveBadge";
import { BotonDescripcion, TextoDescripcion, useDescripcion } from "./DetalleVenta";
import { MaterialCelda } from "./MaterialChip";
import { NotaDevolucion } from "./NotaDevolucion";

// ─── Las OF de un pedido, en tabla ───────────────────────────────────────────
// Nace en Pendientes y la usan también Revisiones y la consulta «En curso»: las
// tres abren un pedido para ver "qué hay dentro y cómo va cada OF".
//
// Rediseño del 30/11/2026 (comité Codex + Gemini, decidido por Iván): era una
// tarjeta por OF dentro de la tarjeta del pedido —recuadros sobre recuadros,
// más oscuros que su fondo—, con «Descripción» en un renglón propio aunque
// estuviera plegada, la píldora bailando según lo largo de la descripción y
// autor y revisor en círculos de iniciales. Ahora es una tabla: una fila por
// OF, columnas comunes a todas (subgrid: miden lo que pide la más larga), rayas
// finas, nombres con color solo en quien tiene el turno, y el material de cada
// OF en su botón, como la columna de la fila cerrada.

/** Color del texto de una fecha según su urgencia. Clases literales: Tailwind
 *  no compila las que se construyen concatenando. */
const TONO: Record<TonoFecha, string> = {
  vencida: "font-semibold text-error",
  hoy: "font-semibold text-amber-700 dark:text-amber-400",
  proxima: "text-text",
  lejana: "text-text-muted",
};

function Fecha({ iso, hoy }: { iso: string; hoy: string }) {
  const r = relativoA(iso, hoy);
  return (
    <span className={TONO[r.tono]} title={`${r.completa} · ${r.etiqueta}`}>
      {r.etiqueta}
    </span>
  );
}

/** Quién tiene el turno en una OF: el autor mientras se plantea o se corrige,
 *  el revisor mientras espera o está en revisión; nadie si ya está aprobada o
 *  anulada. Solo ese va en color. */
function turnoDeOF(of: OF): "plantear" | "revisar" | null {
  if (of.estado === "por_revisar" || of.estado === "en_revision") return "revisar";
  if (of.estado === "aprobada" || of.estado === "anulada") return null;
  return "plantear";
}

function Persona({ op, rol, leToca, vacio }: { op: Operario | undefined; rol: "plantear" | "revisar"; leToca: boolean; vacio: string }) {
  if (!op) return <span className="text-text-muted">{vacio}</span>;
  return (
    <span
      className={`truncate ${leToca ? `font-semibold ${ROL[rol].texto}` : "text-text-muted"}`}
      title={`${rol === "plantear" ? "Autor" : "Revisor"}: ${op.nombre}`}
    >
      {op.nombre}
    </span>
  );
}

/** Lo que sale del `pointer-events-none` de la fila del pedido no aplica aquí:
 *  el detalle es interactivo. El material se abre sin desplegar nada. */
const sinAccion = (e: MouseEvent<HTMLElement>) => e.stopPropagation();

const CELDA_RAYA = "border-l border-border pl-3";

export function TablaOFs({
  ofs,
  operarios,
  hoy,
  sinMaterial = false,
  conDevolucion = false,
  pie,
}: {
  ofs: readonly OF[];
  operarios: Operario[];
  hoy: string;
  /** Sin la columna de material: la consulta sin login no lo enseña. */
  sinMaterial?: boolean;
  /** «Qué corregir» de cada OF devuelta, para leer, debajo de su fila. No en
   *  Revisiones (pinta su propia nota) ni en la consulta sin login. */
  conDevolucion?: boolean;
  /** Una línea al pie de la tabla (piezas y tiempo del pedido). */
  pie?: ReactNode;
}) {
  const nombre = (id: string | null | undefined) => operarios.find((o) => o.id === id);
  // Columnas: OF · estado · artículo (con su «Descripción» detrás) · [material]
  // · hueco · autor · revisor · tiempo. El hueco se lleva lo que sobra: lo de
  // cada OF queda junto a la izquierda, y quién y cuánto, a la derecha.
  const columnas = sinMaterial
    ? "grid-cols-[auto_auto_minmax(0,max-content)_1fr_minmax(0,max-content)_minmax(0,max-content)_auto]"
    : "grid-cols-[auto_auto_minmax(0,max-content)_auto_1fr_minmax(0,max-content)_minmax(0,max-content)_auto]";
  const encabezado = "pb-1 text-[10px] font-semibold uppercase tracking-wide text-text-muted";

  return (
    <div className={`grid ${columnas} items-center gap-x-3 text-[11px]`}>
      <div className={`col-span-full grid grid-cols-subgrid border-b border-border ${encabezado}`}>
        <span>OF</span>
        <span>Estado</span>
        <span>Artículo</span>
        {!sinMaterial && <span>Material</span>}
        <span />
        <span className="pl-3">Autor</span>
        <span className="pl-3">Revisor</span>
        <span className="pl-3 text-right">Tiempo</span>
      </div>
      {ofs.map((of) => (
        <FilaDeOF
          key={of.id}
          of={of}
          hoy={hoy}
          nombre={nombre}
          sinMaterial={sinMaterial}
          conDevolucion={conDevolucion}
        />
      ))}
      {pie && <div className="col-span-full pt-1.5 text-text-muted">{pie}</div>}
    </div>
  );
}

/** Una OF de la tabla. Es una fila de la rejilla común (`subgrid`), así que
 *  sus celdas caen en las mismas columnas que las de las demás OF. */
function FilaDeOF({
  of,
  hoy,
  nombre,
  sinMaterial,
  conDevolucion,
}: {
  of: OF;
  hoy: string;
  nombre: (id: string | null | undefined) => Operario | undefined;
  sinMaterial: boolean;
  conDevolucion: boolean;
}) {
  const meta = ESTADO[of.estado];
  const turno = turnoDeOF(of);
  const total = tiempoTotalOF(of);
  const correccion = conDevolucion ? correccionDe(of) : null;
  const descripcion = useDescripcion();
  return (
    <div className="col-span-full grid grid-cols-subgrid items-center gap-y-1 border-b border-border py-1.5 last:border-b-0">
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        <FamiliaIcon familia={of.familia} className="size-3.5 shrink-0" />
        <span className="font-mono text-[13px] font-bold tracking-[0.02em] text-text">{of.codigo}</span>
        <CopiarCodigo texto={of.codigo} className="-ml-1" />
        {of.fichandoRol && (
          <span title={of.fichandoRol === "revisar" ? "Revisando ahora" : "Planteando ahora"} className="inline-flex">
            <LiveDot rol={of.fichandoRol} />
          </span>
        )}
      </span>
      {/* La misma píldora que la fase del pedido en la fila cerrada. */}
      <span className="inline-flex w-max items-center gap-1.5 rounded-full bg-[var(--hero-relleno)] px-2 py-0.5 text-[10px] font-semibold leading-3 text-text ring-1 ring-border">
        <span className={`size-1.5 shrink-0 rounded-full ${meta.dot}`} aria-hidden />
        {meta.label}
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate text-text" title={of.descripcion}>
          {of.descripcion}
        </span>
        {of.piezas > 1 && <span className="shrink-0 text-text-muted">· {of.piezas} pzs</span>}
        {/* «Descripción» justo detrás del nombre (Iván, 30/11/2026): en su
            propia columna quedaba lejos de lo que describe. */}
        {of.detalleVenta && <BotonDescripcion {...descripcion} />}
        {of.ajenaOT && (
          <span
            className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold uppercase text-text-muted ring-1 ring-border"
            title="Entra por una tarea de taller (PLANTEAR EN TALLER): no es trabajo de OT. Se recupera asignándole autor."
          >
            Taller
          </span>
        )}
        {of.detenida && (
          <span
            className="shrink-0 rounded bg-red-600/12 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-700 dark:text-red-300"
            title="Detenida por Producción: no se puede fichar"
          >
            Detenida
          </span>
        )}
        {sinMaterial && of.materialPendienteHasta && (
          <span className="shrink-0 whitespace-nowrap text-text-muted" title="Llegada del material pedido">
            Material <Fecha iso={of.materialPendienteHasta} hoy={hoy} />
          </span>
        )}
      </span>
      {!sinMaterial && (
        <span className="min-w-0 text-[11px]">
          <MaterialCelda ofs={[of]} hoy={hoy} onClick={sinAccion} />
        </span>
      )}
      <span aria-hidden />
      <span className={`flex min-w-0 items-center gap-1 ${CELDA_RAYA}`}>
        <Persona op={nombre(of.autorId)} rol="plantear" leToca={turno === "plantear"} vacio="sin autor" />
      </span>
      <span className={`flex min-w-0 items-center gap-1 ${CELDA_RAYA}`}>
        <Persona
          op={nombre(of.revisorId)}
          rol="revisar"
          leToca={turno === "revisar"}
          vacio={turno === "revisar" ? "sin revisor" : "—"}
        />
      </span>
      <span
        // Sin caja: era la única cifra de la fila con fondo y borde, y se
        // leía como un botón (Iván, 16/10/2026).
        className={`${CELDA_RAYA} min-w-14 text-right font-semibold tabular-nums text-text`}
        title={`Planteo ${fmtMin(of.tiempoPlanteoMin)} · Revisión ${fmtMin(of.tiempoRevisionMin)}`}
      >
        {/* Menos de un minuto no es cero: «0m» decía que nadie la había
            tocado. */}
        {total <= 0 ? "—" : total < 1 ? "<1m" : fmtMinEnteros(total)}
      </span>
      {/* Lo que se vendió, abierto: en un renglón entero debajo de la fila. */}
      {of.detalleVenta && (
        <TextoDescripcion
          id={descripcion.id}
          abierto={descripcion.abierto}
          texto={of.detalleVenta}
          className={descripcion.abierto ? "col-span-full max-w-[100ch]" : "hidden"}
        />
      )}
      {/* «Qué corregir», para leer, en la OF devuelta (30/11/2026). */}
      {correccion && (
        <div className="col-span-full max-w-[80ch]">
          <NotaDevolucion
            observacion={of.observacion!}
            enviada={correccion === "enviada"}
            devolucion={of.devolucion}
            devueltaPor={nombre(of.devolucion?.por ?? null)?.nombre.split(" ")[0]}
          />
        </div>
      )}
    </div>
  );
}
