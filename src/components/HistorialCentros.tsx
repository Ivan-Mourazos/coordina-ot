"use client";

import type { HistorialOF, MaterialOF, PersonaConRol, ReservaVista, ReservasPedido } from "@/lib/historial";
import { fmtCantidad, personasConRol, personasDeOF, porMinutos, repartirMateriales, repartoDe, tiempoDePersona, type MaterialGastadoOF } from "@/lib/historial";
import { fmtMin, ROL } from "@/lib/estado";
import { fmtDiaMesAno, fmtFechaLarga, rangoDias } from "@/lib/fechas";
import type { SeccionId } from "@/lib/secciones";
import { TareasPorCentro } from "./HistorialTareas";
import { CENTRO_CORTO, CENTRO_TONO, NOMBRE_CENTRO, agruparCentros, agruparPorOF, rangoCentro, type OFConCentros } from "@/lib/historial-centros";
import { DetalleVenta } from "./DetalleVenta";
import { ANCHO_MATERIAL, PanelAlPasar } from "./PanelAlPasar";
import {
  botonDetalle,
  CabeceraVentana,
  LINEA,
  LISTA,
} from "./VentanaAnclada";
import { IconoAviso, IconoCaja, IconoCandado, IconoMaterial, IconoSalida } from "./Iconos";
import { ListaCompras } from "./MaterialChip";
import { hoyISO, type CompraOF } from "@/lib/types";

/** La misma pieza de Pendientes, también en la lista y la consulta pública.
 *  Los datos ya vienen del detalle: este adaptador solo añade lo que necesita
 *  el equipo (material y personas que no figuran en ninguna tarea). */
export function OFsDeLaFicha({
  ofs,
  seccion,
  gastado,
  compras,
  reservas,
  onReintentarGastado,
  conGastado = true,
  sinMaterial = false,
}: {
  ofs: HistorialOF[];
  seccion: SeccionId;
  conGastado?: boolean;
  sinMaterial?: boolean;
  gastado?: Record<string, MaterialGastadoOF[]> | null;
  /** Lo que Compras pidió, por OF. Sin dato (lista, consulta pública, o RPS
   *  no contestó) no sale el botón. */
  compras?: Record<string, CompraOF[]> | null;
  /** Lo que se vio reservado, del registro propio. Sin dato no sale el botón. */
  reservas?: ReservasPedido | null;
  onReintentarGastado?: () => void;
}) {
  // El material y el texto de venta pertenecen a la OF, no al centro: van en
  // la primera entrada DE LAS QUE SE PINTAN, en el orden de los centros
  // (`rangoCentro`). En el orden en que llegan, la «Descripción» salía en el
  // bloque de Diseño y no en el de OT, que va primero (Iván, 27/10/2026).
  const porCodigo = new Map<string, HistorialOF[]>();
  const enOrden = [...ofs].sort((a, b) => rangoCentro(a.centro ?? "ot", seccion) - rangoCentro(b.centro ?? "ot", seccion));
  for (const of of enOrden) {
    const entradas = porCodigo.get(of.codigo) ?? [];
    entradas.push(of);
    porCodigo.set(of.codigo, entradas);
  }

  if (!ofs.length) return <p className="py-1 text-xs text-text-muted">Sin OF vinculadas al pedido en RPS.</p>;

  return (
    <TareasPorCentro
      ofs={ofs}
      seccion={seccion}
      conColor
      // La descripción de venta en la línea de la OF, y solo en su primera
      // entrada (la OF puede salir en varios centros).
      cabeceraOF={(of) => {
        const delCodigo = porCodigo.get(of.codigo)!;
        if (delCodigo[0] !== of) return null;
        const venta = delCodigo.find((entrada) => entrada.detalleVenta)?.detalleVenta;
        return venta ? <DetalleVenta texto={venta} enFila /> : null;
      }}
      extraOF={(of) => {
        const delCodigo = porCodigo.get(of.codigo)!;
        const primera = delCodigo[0] === of;
        const entradas = primera ? delCodigo : [];
        const conMaterial = entradas.find((entrada) => entrada.materiales?.length || entrada.notasProduccion) ?? of;
        if (!personasSueltas(of).length && (!primera || sinMaterial)) return null;
        return (
          <>
            <PersonasSueltas of={of} />
            {/* Los botones del material: asignado, reservado, compras, gastado. La
                descripción de venta va arriba, en la línea de la OF
                (`cabeceraOF`). */}
            {primera && !sinMaterial && (
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                <Materiales
                  of={conMaterial}
                  gastadoOF={gastadoDe(gastado, of.codigo)}
                  comprasOF={compras?.[of.codigo]}
                  reservas={reservas}
                  onReintentarGastado={onReintentarGastado}
                  conGastado={conGastado}
                  className=""
                />
              </div>
            )}
          </>
        );
      }}
    />
  );
}

/** El gastado de UNA OF a partir de la respuesta del pedido. La respuesta solo
 *  trae las OF con salidas: una OF que no está es «sin salidas», no «aún
 *  cargando». Antes se quedaba en «Gastado…» para siempre y parecía que
 *  seguía buscando (Iván, 01/12/2026). */
function gastadoDe(
  gastado: Record<string, MaterialGastadoOF[]> | null | undefined,
  codigo: string,
): MaterialGastadoOF[] | null | undefined {
  if (gastado === null) return null;
  if (gastado === undefined) return undefined;
  return gastado[codigo] ?? [];
}

/** Quien echó tiempo a la OF sin figurar en ninguna de sus tareas (minutos sin
 *  tarea, o el papel deducido de las horas de RPS con menos de un minuto). */
function personasSueltas(of: HistorialOF): PersonaConRol[] {
  const reparto = repartoDe([of]);
  const enTareas = new Set((of.tareas ?? []).flatMap((t) => t.personas.map((p) => p.nombre)));
  const conTiempo = personasConRol(personasDeOF(of), reparto.autores, reparto.revisores, reparto.consta, reparto.registrados);
  const deducidos: PersonaConRol[] = !reparto.consta && of.rolDeducido
    ? [...of.rolDeducido.quienPlanteo, ...of.rolDeducido.quienReviso]
      .filter((nombre) => !conTiempo.some((p) => p.nombre === nombre))
      .map((nombre) => ({ nombre, min: 0 }))
    : [];
  return [...conTiempo, ...deducidos].filter((p) => !enTareas.has(p.nombre));
}

function PersonasSueltas({ of }: { of: HistorialOF }) {
  const personas = personasSueltas(of);
  if (!personas.length) return null;
  const reparto = repartoDe([of]);
  return (
    <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-text-muted">
      {personas.map((p) => {
        const rol = p.rol;
        const deducido = !reparto.consta
          ? of.rolDeducido?.quienPlanteo.includes(p.nombre) ? "Autor" : of.rolDeducido?.quienReviso.includes(p.nombre) ? "Revisor" : null
          : null;
        return (
          <span key={p.nombre}>
            {rol && <span className={ROL[rol].texto}>{rol === "plantear" ? "Autor" : "Revisor"} </span>}
            {deducido && <span title="Deducido de las horas de RPS" className="rounded bg-text-muted/15 px-1 text-[9px] font-bold uppercase text-text-muted ring-1 ring-border-strong">{deducido}</span>}
            {" "}{p.nombre} {deducido && p.min === 0 ? "<1m" : tiempoDePersona(p)}
          </span>
        );
      })}
    </p>
  );
}

/** Las OF del pedido en TARJETAS, una por OF (Iván, 01/12/2026: «parecido a
 *  lo que tenemos pero por OF, compactar lo máximo»). La lista y la ficha del
 *  Historial.
 *
 *  Por centro, la misma OF salía hasta en cuatro columnas a alturas distintas
 *  y no se leía qué le pasó. Aquí cada OF es UNA tarjeta, y dentro una fila
 *  por centro: a la izquierda el centro y su tiempo, a la derecha sus tareas
 *  con quién las echó. Las tarjetas van en columnas que se rellenan de arriba
 *  abajo (`columns`), sin huecos bajo las cortas; en la ficha, estrecha, cabe
 *  una y van una debajo de otra.
 *
 *  Los minutos de cada centro no se suman en un total de la OF: 1 h de OT y
 *  23 h de Taller no dan un número que sirva a nadie.
 *
 *  La consulta sin login y Dirección siguen con `OFsDeLaFicha`. */
export function OFsEnTarjetas({
  ofs,
  seccion,
  gastado,
  compras,
  reservas,
  onReintentarGastado,
  enFicha = false,
  soloTareas = false,
}: {
  ofs: HistorialOF[];
  seccion: SeccionId;
  gastado?: Record<string, MaterialGastadoOF[]> | null;
  compras?: Record<string, CompraOF[]> | null;
  reservas?: ReservasPedido | null;
  onReintentarGastado?: () => void;
  /** En la ficha del pedido el fondo ya es gris: allí cada OF va en blanco,
   *  como los paneles de Notas y Documentos. */
  enFicha?: boolean;
  /** Sin descripción ni material: «Tareas y tiempos» de la ficha de Pendientes. */
  soloTareas?: boolean;
}) {
  if (!ofs.length) return <p className="py-1 text-xs text-text-muted">Sin OF vinculadas al pedido en RPS.</p>;
  const grupos = agruparPorOF(ofs, seccion);
  // Los que tienen tareas en el pedido, aunque no hayan fichado aún (Iván,
  // 01/12/2026): «OT 30m» suelto no se sabía de qué era.
  const centros = agruparCentros(ofs)
    .filter((c) => c.totalMin > 0 || c.ofs.some((o) => o.tareas?.length))
    .sort((a, b) => rangoCentro(a.id, seccion) - rangoCentro(b.id, seccion));
  return (
    <div>
      {/* El total de cada centro en el pedido: lo que antes decía la cabecera
          de cada columna. Con una OF sobra, va en su tarjeta. */}
      {grupos.length > 1 && (
        <p
          className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 px-0.5 text-[11px]"
          title="Tiempo imputado en RPS a cada centro, en todo el pedido"
        >
          {centros.map((c) => (
            // El nombre corto («OT», «Diseño»), el mismo de las filas: con el
            // largo, en la ficha no cabía en una línea (Iván, 01/12/2026).
            <span key={c.id} className="flex items-center gap-1.5" title={c.nombre}>
              <span className={`size-2 shrink-0 rounded-full ${CENTRO_TONO[c.id].punto}`} aria-hidden="true" />
              <span className="text-text-muted">{CENTRO_CORTO[c.id]}</span>
              <span className={`font-mono tabular-nums ${c.totalMin > 0 ? `font-semibold ${CENTRO_TONO[c.id].texto}` : "text-text-muted"}`}>
                {c.totalMin > 0 ? fmtMin(c.totalMin) : "—"}
              </span>
            </span>
          ))}
        </p>
      )}
      <div className="columns-[38rem] gap-8 [column-rule:1px_solid_var(--border)]">
        {grupos.map((g) => (
          <TarjetaOF
            key={g.codigo}
            grupo={g}
            seccion={seccion}
            gastadoOF={gastadoDe(gastado, g.codigo)}
            comprasOF={compras?.[g.codigo]}
            reservas={reservas}
            onReintentarGastado={onReintentarGastado}
            enFicha={enFicha}
            soloTareas={soloTareas}
          />
        ))}
      </div>
    </div>
  );
}

function TarjetaOF({
  grupo,
  seccion,
  gastadoOF,
  comprasOF,
  reservas,
  onReintentarGastado,
  enFicha,
  soloTareas,
}: {
  grupo: OFConCentros;
  seccion: SeccionId;
  gastadoOF: MaterialGastadoOF[] | null | undefined;
  comprasOF?: CompraOF[];
  reservas?: ReservasPedido | null;
  onReintentarGastado?: () => void;
  enFicha: boolean;
  soloTareas: boolean;
}) {
  const conMaterial = grupo.entradas.find((e) => e.materiales?.length || e.notasProduccion) ?? grupo.entradas[0];
  return (
    // CADA OF EN SU BLOQUE (Iván, 01/12/2026). Con solo una raya entre OF era
    // «todo muy plano»; con tarjeta (sombra, rayas de color) no convencía. Un
    // fondo liso, sin sombra ni borde, y dentro las rayas finas de los datos.
    // En oscuro, `--hero-relleno`: `surface-2` casi no se distingue del
    // desplegado (#29292e sobre #26262b).
    <article
      className={`mb-3 last:mb-0 break-inside-avoid rounded-lg text-xs dark:bg-[var(--hero-relleno)] ${enFicha ? "bg-surface" : "bg-surface-2"}`}
    >
      {/* El nombre en su línea y los botones debajo (Iván, 01/12/2026): en la
          misma, cuatro botones no le dejaban más que «YURTA :T…». Debajo
          siempre, también si cabrían: con unas OF de una forma y otras de otra,
          las tarjetas no casaban. */}
      <div className="@container border-b border-border px-2.5 pt-2 pb-1.5">
        {/* El escalón de arriba: la OF a 14 px. Los centros, rótulos pequeños;
            las tareas, a 12; quién, apagado. Todo a 11 px no se distinguía. */}
        <p className="truncate text-sm leading-snug" title={`${grupo.codigo} · ${grupo.descripcion}`}>
          <span className="font-mono font-bold text-brand-800 dark:text-brand-300">{grupo.codigo}</span>
          {grupo.descripcion && <span className="font-semibold text-text"> · {grupo.descripcion}</span>}
        </p>
        {!soloTareas && <div className="fila-botones mt-0.5 flex flex-wrap gap-y-0.5">
          {grupo.detalleVenta && <DetalleVenta texto={grupo.detalleVenta} enFila />}
          <Materiales
            of={conMaterial}
            gastadoOF={gastadoOF}
            comprasOF={comprasOF}
            reservas={reservas}
            onReintentarGastado={onReintentarGastado}
            conNotas={!enFicha}
            className="grupo-material contents!"
          />
        </div>}
      </div>
      {/* UNA REJILLA para todos los centros de la OF, con columnas comunes
          (subgrid): centro · tarea · quién · tiempo, y la raya fina delante de
          quién y del tiempo, como en Pendientes. Tu sección, con el detalle;
          los demás centros, resumidos en una línea y con el detalle al pasar
          el ratón (Iván, 01/12/2026). */}
      <div className="grid grid-cols-[5.5rem_fit-content(18rem)_minmax(0,1fr)_auto] items-baseline gap-x-3 px-2.5 py-1.5">
        {grupo.entradas.map((of) => (
          <FilasCentro key={of.centro ?? "ot"} of={of} resumido={(of.centro ?? "ot") !== seccion} />
        ))}
      </div>
    </article>
  );
}

const CELDA_RAYA = "border-l border-border pl-3";
type TareaHistorial = NonNullable<HistorialOF["tareas"]>[number];

/** El papel de cada persona en la OF, si se sabe: registrado en Coordina, o
 *  deducido de las horas de RPS (en gris). El mismo criterio que `TareasDeOF`. */
function rolesDe(of: HistorialOF): (nombre: string) => { rol: "plantear" | "revisar"; deducido: boolean } | undefined {
  const reparto = repartoDe([of]);
  const deducido = of.rolDeducido;
  if (!reparto.consta && !deducido) return () => undefined;
  const autores = reparto.consta ? reparto.autores : deducido?.quienPlanteo;
  const revisores = reparto.consta ? reparto.revisores : deducido?.quienReviso;
  return (nombre) => {
    if (autores?.includes(nombre)) return { rol: "plantear", deducido: !reparto.consta };
    if (revisores?.includes(nombre)) return { rol: "revisar", deducido: !reparto.consta };
    return undefined;
  };
}

/** «Cortar» y no «CORTAR»: en el resumen, una tras otra, las mayúsculas de RPS
 *  se leían como un solo bloque. */
const tareaCorta = (t: TareaHistorial) => {
  const d = t.descripcion.trim().toLowerCase();
  return d ? d.charAt(0).toUpperCase() + d.slice(1) : t.codigo;
};

/** Las filas de un centro en la rejilla de la OF.
 *
 *  Con detalle (la sección que se consulta): una fila por tarea, con quién y
 *  cuánto. El total del centro va bajo su nombre si suma varias tareas. Las
 *  tareas sin un minuto ni nadie se juntan en una línea al final.
 *
 *  Resumido (los demás centros): UNA línea con sus tareas y tiempos, y el total
 *  a la derecha. Quién echó cada tarea, al pasar el ratón. */
function FilasCentro({ of, resumido }: { of: HistorialOF; resumido: boolean }) {
  const id = of.centro ?? "ot";
  const tono = CENTRO_TONO[id];
  const rolDe = rolesDe(of);
  const tareas = of.tareas ?? [];
  const sinNadie = (t: TareaHistorial) =>
    t.tiempoImputadoMin <= 0 && !t.personas.some((p) => p.min > 0 || rolDe(p.nombre));
  const personasDe = (t: TareaHistorial) => t.personas.filter((p) => p.min > 0 || rolDe(p.nombre)).sort(porMinutos);
  const conTiempo = tareas.filter((t) => t.tiempoImputadoMin > 0).length;
  const sueltas = personasSueltas(of);

  const celdaCentro = (i: number) => (
    <span className="col-start-1 flex min-w-0 items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-text-muted">
      {i === 0 && (
        <>
          <span className={`size-2 shrink-0 rounded-full ${tono.punto}`} aria-hidden="true" />
          {CENTRO_CORTO[id]}
        </>
      )}
      {/* El total del centro, en la segunda línea, si suma más de una tarea. */}
      {i === 1 && conTiempo > 1 && (
        <span className={`pl-3.5 font-mono text-[11px] normal-case tracking-normal tabular-nums ${tono.texto}`}>{fmtMin(of.tiempoImputadoMin)}</span>
      )}
    </span>
  );

  if (resumido) {
    const conAlgo = tareas.filter((t) => !sinNadie(t));
    const vacias = tareas.filter(sinNadie);
    // Con una sola tarea con trabajo, cabe también quién la hizo.
    const unaSola = conAlgo.length === 1 ? personasDe(conAlgo[0]).map((p) => p.nombre).join(", ") : "";
    // EL DETALLE AL PASAR EL RATÓN, maquetado (Iván, 01/12/2026: con el
    // `title`, todo salía en un párrafo seguido y no se leía): cada tarea en
    // su línea con su tiempo a la derecha y, debajo, quién la echó.
    const detalle = (
      <div className="divide-y divide-border text-[11px] leading-snug">
        {tareas.map((t) => {
          const ps = personasDe(t);
          return (
            <div key={t.codigo} className="py-1">
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-medium">
                  <span className="font-mono text-[10px] opacity-60">{t.codigo}</span> {tareaCorta(t)}
                </span>
                <span className="shrink-0 font-mono font-semibold tabular-nums">
                  {t.tiempoImputadoMin > 0 ? fmtMin(t.tiempoImputadoMin) : "—"}
                </span>
              </div>
              {ps.length > 0 && (
                <div className="mt-0.5 opacity-75">
                  {ps.map((p) => `${p.nombre} ${p.min > 0 ? fmtMin(p.min) : "<1m"}`).join(" · ")}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
    return (
      <div className="col-span-full grid grid-cols-subgrid border-b border-border py-1.5 last:border-b-0">
        {celdaCentro(0)}
        {/* La misma ventana que Asignado, Reservado y compañía (Iván,
            01/12/2026): era el globo negro de los iconos, y junto a la blanca
            de los botones parecían cosas distintas. */}
        <PanelAlPasar
          etiqueta={`Tareas y tiempos de ${NOMBRE_CENTRO[id]} en la OF ${of.codigo}`}
          ancho={ANCHO_MATERIAL}
          alto={400}
          claseContenedor="col-span-2"
          claseBoton="block w-full min-w-0 cursor-pointer truncate rounded text-left text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hero-anillo)]"
          contenido={
            <>
              <CabeceraVentana titulo={NOMBRE_CENTRO[id]} nota={of.tiempoImputadoMin > 0 ? fmtMin(of.tiempoImputadoMin) : undefined} claseNota={`font-mono tabular-nums ${tono.texto}`} />
              {tareas.length ? detalle : <p className="text-text-muted">Sin tareas en RPS.</p>}
            </>
          }
        >
          {conAlgo.length === 0 ? (
            <>
              <span className="font-semibold">Sin fichajes</span>
              {vacias.length > 0 && `: ${vacias.map(tareaCorta).join(" · ")}`}
            </>
          ) : (
            <>
              {conAlgo.map((t, i) => (
                <span key={t.codigo}>
                  {i > 0 && " · "}
                  <span className="text-text">{tareaCorta(t)}</span>
                  {t.tiempoImputadoMin > 0 && conAlgo.length > 1 && (
                    <span className="tabular-nums"> {fmtMin(t.tiempoImputadoMin)}</span>
                  )}
                </span>
              ))}
              {unaSola && <span> · {unaSola}</span>}
            </>
          )}
        </PanelAlPasar>
        <span className={`text-right font-mono tabular-nums ${CELDA_RAYA} ${of.tiempoImputadoMin > 0 ? `font-semibold ${tono.texto}` : "text-text-muted"}`}>
          {of.tiempoImputadoMin > 0 ? fmtMin(of.tiempoImputadoMin) : "—"}
        </span>
      </div>
    );
  }

  const vacias = tareas.filter(sinNadie);
  const juntas = vacias.length >= 2;
  const visibles = juntas ? tareas.filter((t) => !vacias.includes(t)) : tareas;
  // Con UNA sola tarea, su nombre no dice nada: en OT siempre es «Plantear y
  // preparar archivos…» (Iván, 01/12/2026). Al pasar el ratón sigue saliendo.
  // Con dos o más, sí, que se vea cuál es cuál (la trampa de la 2 y la 02).
  const sinNombre = tareas.length === 1;
  return (
    <div className="col-span-full grid grid-cols-subgrid border-b border-border py-1 last:border-b-0">
      {visibles.map((tarea, i) => {
        const personas = personasDe(tarea);
        const vacia = tarea.tiempoImputadoMin <= 0;
        return (
          <div
            key={tarea.codigo}
            className={`col-span-full grid grid-cols-subgrid py-0.5 ${vacia ? "text-text-muted" : ""}`}
            title={sinNombre ? `${tarea.codigo} ${tarea.descripcion}` : undefined}
          >
            {celdaCentro(i)}
            {!sinNombre && (
              <span className="min-w-0 truncate" title={`${tarea.codigo} ${tarea.descripcion}`}>
                <span className="font-mono text-[10px] text-text-muted">{tarea.codigo}</span> {tarea.descripcion}
              </span>
            )}
            {/* Sin nombre de tarea, quién ocupa su hueco y empieza donde el
                texto de los demás centros. */}
            <span className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-text-muted ${sinNombre ? "col-span-2" : CELDA_RAYA}`}>
              {personas.map((p) => {
                const papel = rolDe(p.nombre);
                const dias = p.desde && p.hasta
                  ? p.desde === p.hasta
                    ? `Imputado el ${fmtFechaLarga(p.desde)}`
                    : `Imputado del ${fmtFechaLarga(p.desde)} al ${fmtFechaLarga(p.hasta)} (${rangoDias(p.desde, p.hasta, hoyISO())})`
                  : undefined;
                return (
                  // Sin etiqueta «Autor»/«Revisor» (Iván, 01/12/2026): como en
                  // la tabla de OF de Pendientes, el nombre y, en color, su
                  // papel —verde planteó, violeta revisó—; escrito, al pasar el
                  // ratón. Deducido de las horas de RPS, sin color.
                  <span
                    key={p.nombre}
                    className="flex items-center gap-1 whitespace-nowrap"
                    title={[
                      papel && `${papel.rol === "plantear" ? "Autor" : "Revisor"}${papel.deducido ? " (deducido de las horas de RPS)" : ""}: ${p.nombre}`,
                      dias,
                    ].filter(Boolean).join("\n") || undefined}
                  >
                    <span className={papel && !papel.deducido ? `font-medium ${ROL[papel.rol].texto}` : "text-text"}>{p.nombre}</span>
                    {/* Solo, su tiempo es el de la tarea, que va a la derecha. */}
                    {!(personas.length === 1 && p.min === tarea.tiempoImputadoMin && p.min > 0) && (
                      <span className="tabular-nums">{p.min > 0 ? fmtMin(p.min) : "<1m"}</span>
                    )}
                  </span>
                );
              })}
            </span>
            <span className={`text-right font-mono tabular-nums ${CELDA_RAYA} ${vacia ? "" : `font-semibold ${tono.texto}`}`}>
              {vacia ? "—" : fmtMin(tarea.tiempoImputadoMin)}
            </span>
          </div>
        );
      })}
      {juntas && (
        <div className="col-span-full grid grid-cols-subgrid py-0.5 text-text-muted">
          {celdaCentro(visibles.length)}
          <span className="col-span-3 min-w-0 truncate" title={vacias.map((t) => `${t.codigo} ${t.descripcion}`).join("\n")}>
            <span className="font-semibold">Sin tiempo:</span> {vacias.map(tareaCorta).join(" · ")}
          </span>
        </div>
      )}
      {!tareas.length && (
        <div className="col-span-full grid grid-cols-subgrid py-0.5 text-text-muted">
          {celdaCentro(0)}
          <span className="col-span-3">Sin tareas en RPS{of.tiempoImputadoMin > 0 ? ` · ${fmtMin(of.tiempoImputadoMin)}` : ""}</span>
        </div>
      )}
      {sueltas.length > 0 && (
        <div className="col-span-3 col-start-2 pb-0.5">
          <PersonasSueltas of={of} />
        </div>
      )}
    </div>
  );
}

/** Material que lleva la OF y lo que Producción apuntó en ella, tras botones
 *  con cantidad. La ventana es la misma que la de Pendientes (VentanaAnclada).
 *
 *  Y las palabras también: «asignado en la OF» es el material que lleva;
 *  «reservado», que sigue habiendo reserva viva en RPS. Aquí se llamaban
 *  "Apuntado" y "Apartado", y el mismo material se nombraba de dos maneras
 *  según la pestaña.
 *
 *  Lo que aquí NO puede decirse es "sin reservar": la reserva se borra al
 *  consumir el material, así que en un pedido cerrado que no quede ninguna no
 *  demuestra que nunca la hubiera. Por eso la línea sin reserva no lleva marca
 *  y la cabecera habla de HOY.
 *
 *  Casi nunca quedará reserva: de las 36 918 OF de OT ya terminadas, 140
 *  conservan reserva y 14 419 conservan material asignado. La reserva viva
 *  sale en los pedidos recién cerrados, que es justo cuando alguien la mira. */
function Materiales({
  of,
  gastadoOF,
  comprasOF,
  reservas,
  onReintentarGastado,
  conGastado = true,
  conNotas = true,
  className = "mt-1",
}: {
  of: HistorialOF;
  comprasOF?: CompraOF[];
  reservas?: ReservasPedido | null;
  className?: string;
  /** En la ficha, las notas de Producción ya van en la cabecera. */
  conNotas?: boolean;
  /** El botón de Gastado. Desde el 30/11/2026 lo llevan la ficha y el
   *  desplegable de la lista del Historial; no la casa de Dirección. */
  conGastado?: boolean;
  /** undefined = todavía cargando; null = RPS no contestó; [] = cargado y sin líneas. */
  gastadoOF: MaterialGastadoOF[] | null | undefined;
  onReintentarGastado?: () => void;
}) {
  const { apartados, apuntados } = repartirMateriales(of.materiales);
  const asignados = apartados.length + apuntados.length;
  const reservadas = reservas?.porOF[of.codigo] ?? [];
  // El botón de Gastado sale SIEMPRE (ver MaterialGastado); el resto,
  // solo si dice algo. Reservado sale si hay registro de la OF, o si lleva
  // material asignado: ahí decir «no consta» (y desde cuándo se guarda)
  // también es un dato.
  return (
    <div className={`${className} flex flex-wrap gap-x-3.5 gap-y-0.5`}>
      {asignados > 0 && (
        <MaterialHistorico of={of.codigo} reservados={apartados} resto={apuntados} marcarReserva={!reservas} />
      )}
      {reservas && (reservadas.length > 0 || asignados > 0) && (
        <ReservadoHistorico of={of.codigo} lineas={reservadas} registroDesde={reservas.registroDesde} />
      )}
      {comprasOF && comprasOF.length > 0 && <ComprasHistorico of={of.codigo} compras={comprasOF} />}
      {conGastado && <MaterialGastado of={of.codigo} lineas={gastadoOF} onReintentar={onReintentarGastado} />}
      {conNotas && of.notasProduccion && <NotasProduccion of={of.codigo} texto={of.notasProduccion} />}
    </div>
  );
}

function MaterialHistorico({
  of,
  reservados,
  resto,
  marcarReserva,
}: {
  of: string;
  reservados: MaterialOF[];
  resto: MaterialOF[];
  /** Decir aquí qué sigue reservado. Solo donde no hay botón «Reservado»
   *  (Dirección): con él al lado se repetía en cada línea (Iván, 01/12/2026). */
  marcarReserva: boolean;
}) {
  const total = reservados.length + resto.length;
  const conReserva = marcarReserva && reservados.length > 0;
  return (
    <PanelAlPasar
      etiqueta={`Material de la OF ${of}`}
      ancho={ANCHO_MATERIAL}
      alto={400}
      claseBoton={botonDetalle(true, conReserva ? "text-teal-700 dark:text-teal-300" : undefined)}
      contenido={
        <>
          <CabeceraVentana
            titulo="Asignado en la OF"
            cuantos={total}
            nota={conReserva ? `${reservados.length} sigue${reservados.length === 1 ? "" : "n"} reservado${reservados.length === 1 ? "" : "s"}` : marcarReserva ? "Sin reserva viva hoy" : undefined}
            claseNota={conReserva ? "text-teal-700 dark:text-teal-300" : "text-text-muted"}
            tituloNota="La reserva se borra al consumir el material: que hoy no quede ninguna no quiere decir que no se reservara."
          />
          <ul className={LISTA}>
            {/* Lo reservado primero. La clave lleva el índice porque el texto
                puede repetirse: una misma OF puede apuntar dos veces la misma
                lona en cantidades distintas (la 0230706 lleva la misma "LONA
                PLASTEL …" con 72,6 y con 2,4). */}
            {/* La cantidad en su casilla a la derecha, como en Pendientes
                (MaterialChip): pegada al final del texto se perdía. */}
            {[...reservados, ...resto].map((m, i) => (
              <li key={`${i}-${m.texto}`} className={`${LINEA} flex items-start justify-between gap-2`}>
                <span className="min-w-0 text-text">
                  {m.nombre ?? m.texto}
                  {marcarReserva && m.apartado && (
                    <span className="block text-[10px] text-teal-700 dark:text-teal-300">
                      sigue reservado
                    </span>
                  )}
                </span>
                {m.nombre && m.cantidad && (
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono font-semibold ring-1 ${
                      marcarReserva && m.apartado
                        ? "bg-teal-600/12 text-teal-700 ring-teal-500/40 dark:text-teal-300"
                        : "bg-surface-2 text-text ring-border"
                    }`}
                  >
                    {m.cantidad}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      }
    >
      <IconoMaterial />
      Asignado
      <span className="rounded-full bg-text-muted/15 px-1.5 text-[10px] font-bold text-text ring-1 ring-border-strong">
        {total}
      </span>
    </PanelAlPasar>
  );
}

/** Día de un instante ISO, en hora de Madrid («30/11/26»). */
function diaMadrid(iso: string): string {
  return fmtDiaMesAno(new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" }));
}

/** Lo que se vio reservado en RPS para la OF (30/11/2026). RPS borra la
 *  reserva al gastar el material o al liberarla Almacén, así que esto sale del
 *  registro propio (server/reservas-db.ts): cuándo se vio reservada cada línea
 *  y cuándo dejó de estar. Lo de antes de que existiera el registro no se
 *  puede recuperar, y la ventana lo dice. */
function ReservadoHistorico({
  of,
  lineas,
  registroDesde,
}: {
  of: string;
  lineas: ReservaVista[];
  registroDesde: string | null;
}) {
  const vivas = lineas.filter((l) => l.hasta === null).length;
  const nota =
    lineas.length === 0
      ? "No consta"
      : vivas > 0
        ? // Si siguen todas no hace falta decirlo: cada línea ya dice cuándo.
          vivas < lineas.length
          ? `${vivas} de ${lineas.length} siguen`
          : undefined
        : "Ya no queda reserva";
  return (
    <PanelAlPasar
      etiqueta={`Material reservado de la OF ${of}`}
      ancho={ANCHO_MATERIAL}
      alto={400}
      claseBoton={botonDetalle(lineas.length > 0, vivas > 0 ? "text-teal-700 dark:text-teal-300" : undefined)}
      contenido={
        <>
          <CabeceraVentana
            titulo="Reservado en el almacén"
            cuantos={lineas.length}
            nota={nota}
            claseNota={vivas > 0 ? "text-teal-700 dark:text-teal-300" : "text-text-muted"}
            tituloNota="Que una reserva ya no esté suele querer decir que el material se gastó; también puede que Almacén la liberara."
          />
          {lineas.length === 0 ? (
            <p className="text-[11px] text-text-muted">
              {registroDesde
                ? `No se vio ninguna reserva. Se guardan desde el ${diaMadrid(registroDesde)}; las de antes ya las borró RPS.`
                : "Todavía no hay registro de reservas. Se empieza a guardar al actualizar la web; las de antes ya las borró RPS."}
            </p>
          ) : (
            <ul className={LISTA}>
              {lineas.map((m, i) => (
                <li key={`${i}-${m.material}`} className={`${LINEA} flex items-start justify-between gap-2`}>
                  <span className="min-w-0 text-text">
                    {m.material}
                    <span
                      className={`block text-[10px] ${m.hasta ? "text-text-muted" : "text-teal-700 dark:text-teal-300"}`}
                    >
                      reservado el {diaMadrid(m.desde)}
                      {m.hasta && ` · ya no está desde el ${diaMadrid(m.hasta)}`}
                    </span>
                  </span>
                  <span
                    title={`Reservado ${fmtCantidad(m.reservada)} de ${fmtCantidad(m.cantidad)} asignado`}
                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono font-semibold tabular-nums ring-1 ${
                      m.hasta
                        ? "bg-surface-2 text-text ring-border"
                        : "bg-teal-600/12 text-teal-700 ring-teal-500/40 dark:text-teal-300"
                    }`}
                  >
                    {fmtCantidad(m.reservada)}/{fmtCantidad(m.cantidad)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      }
    >
      <IconoCandado className="size-3.5" />
      Reservado
      <span className={lineas.length > 0 ? "rounded-full bg-text-muted/15 px-1.5 text-[10px] font-bold text-text ring-1 ring-border-strong" : "tabular-nums"}>
        {lineas.length}
      </span>
    </PanelAlPasar>
  );
}

/** Lo que Compras pidió para la OF (30/11/2026): qué, a quién, cuándo se
 *  esperaba y cuándo llegó de verdad. Va entre lo asignado y lo gastado, que
 *  es el orden en que pasa. El color del botón dice lo que importa de un vistazo:
 *  rojo si algo sigue sin llegar con la fecha pasada, ámbar si sigue sin
 *  llegar, apagado si todo llegó. */
function ComprasHistorico({ of, compras }: { of: string; compras: CompraOF[] }) {
  const hoy = hoyISO();
  const pendientes = compras.filter((c) => c.recibida < c.pedida);
  const tarde = pendientes.filter((c) => c.estimada && c.estimada < hoy).length;
  const nota =
    pendientes.length === 0
      ? "Todo recibido"
      : `${pendientes.length} sin llegar${tarde > 0 ? `, ${tarde} con la fecha pasada` : ""}`;
  return (
    <PanelAlPasar
      etiqueta={`Compras de la OF ${of}`}
      ancho={ANCHO_MATERIAL}
      alto={400}
      claseBoton={botonDetalle(
        true,
        tarde > 0
          ? "text-red-700 dark:text-red-300"
          : pendientes.length > 0
            ? "text-amber-700 dark:text-amber-300"
            : undefined,
      )}
      contenido={
        <>
          <CabeceraVentana
            titulo="Pedido por Compras"
            cuantos={compras.length}
            nota={nota}
            claseNota={
              tarde > 0
                ? "text-red-700 dark:text-red-300"
                : pendientes.length > 0
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-text-muted"
            }
          />
          <ListaCompras compras={compras} hoy={hoy} />
        </>
      }
    >
      <IconoCaja />
      Compras
      <span className="rounded-full bg-text-muted/15 px-1.5 text-[10px] font-bold text-text ring-1 ring-border-strong">
        {compras.length}
      </span>
    </PanelAlPasar>
  );
}

/** Lo que salió de verdad del almacén (RPS, `CPRImputationMaterialMO`). Sale
 *  SIEMPRE, también en una OF sin nada asignado: con el 57 % de las OF que
 *  gastan sin nada apuntado, escondiendo el botón se perdía justo lo que esto
 *  viene a enseñar (spec §1, "Cómo se ve"). */
function MaterialGastado({
  of,
  lineas,
  onReintentar,
}: {
  of: string;
  lineas: MaterialGastadoOF[] | null | undefined;
  onReintentar?: () => void;
}) {
  const cargando = lineas === undefined;
  const error = lineas === null;
  const n = lineas?.length ?? 0;
  const ultimaSalida = (lineas ?? []).reduce<string | null>(
    (max, m) => (m.ultimaSalida && (!max || m.ultimaSalida > max) ? m.ultimaSalida : max),
    null,
  );
  return (
    <PanelAlPasar
      etiqueta={`Material gastado de la OF ${of}`}
      ancho={ANCHO_MATERIAL}
      alto={400}
      // Sin salidas, la misma caja que los demás, apagada y sin número (Iván,
      // 01/12/2026: primero en texto suelto; al lado de los botones, desigual).
      claseBoton={botonDetalle(n > 0)}
      contenido={
        <>
          <CabeceraVentana
            titulo="Salido del almacén"
            cuantos={cargando ? undefined : n}
            nota={ultimaSalida ? `Última salida ${fmtDiaMesAno(ultimaSalida)}` : undefined}
          />
          {error && (
            <p className="text-[11px] text-error">
              No se pudo consultar el material gastado.{" "}
              <button type="button" onClick={onReintentar} className="underline">
                Reintentar
              </button>
            </p>
          )}
          {!error && cargando && <p className="text-[11px] text-text-muted">Consultando…</p>}
          {!error && !cargando && n === 0 && (
            <div className="text-[11px] text-text-muted">
              <p>Todavía no hay salidas apuntadas para esta OF.</p>
              <p className="mt-1">
                El almacén las apunta según sale el material. Las reparaciones y manipulaciones no suelen llevarlo.
              </p>
            </div>
          )}
          {!error && n > 0 && (
            <ul className={LISTA}>
              {lineas!.map((m, i) => (
                <li key={`${i}-${m.material}`} className={`${LINEA} flex items-start justify-between gap-2`}>
                  <span className="min-w-0 text-text">
                    {m.material}
                    {m.gastado < 0 && (
                      <span className="block text-[10px] text-amber-700 dark:text-amber-300">
                        devuelto al almacén
                      </span>
                    )}
                    {m.codigo && <span className="block text-[10px] text-text-muted">{m.codigo}</span>}
                  </span>
                  <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono font-semibold tabular-nums text-text ring-1 ring-border">
                    {fmtCantidad(m.gastado)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      }
    >
      <IconoSalida />
      {n > 0 ? (
        <>
          Gastado
          <span className="rounded-full bg-text-muted/15 px-1.5 text-[10px] font-bold text-text ring-1 ring-border-strong">
            {n}
          </span>
        </>
      ) : cargando ? "Gastado…" : error ? "Gastado: sin respuesta" : "Sin salidas"}
    </PanelAlPasar>
  );
}

function NotasProduccion({ of, texto }: { of: string; texto: string }) {
  return (
    <PanelAlPasar
      etiqueta={`Notas de Producción de la OF ${of}`}
      ancho={ANCHO_MATERIAL}
      alto={400}
      claseBoton={botonDetalle(true)}
      contenido={
        <>
          <CabeceraVentana titulo="Notas de Producción" />
          <p className="whitespace-pre-line">{texto}</p>
        </>
      }
    >
      <IconoAviso />
      {/* «Notas» a secas: con los otros cinco, entero saltaba de línea. */}
      Notas
    </PanelAlPasar>
  );
}
