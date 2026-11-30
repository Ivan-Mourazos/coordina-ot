"use client";

import type { HistorialOF, MaterialOF, PersonaConRol, ReservaVista, ReservasPedido } from "@/lib/historial";
import { fmtCantidad, personasConRol, personasDeOF, repartirMateriales, repartoDe, tiempoDePersona, type MaterialGastadoOF } from "@/lib/historial";
import { fmtMin, ROL } from "@/lib/estado";
import { fmtDiaMesAno } from "@/lib/fechas";
import type { SeccionId } from "@/lib/secciones";
import { TareasDeOF, TareasPorCentro } from "./HistorialTareas";
import { CENTRO_TONO, NOMBRE_CENTRO, agruparCentros, agruparPorOF, rangoCentro, type OFConCentros } from "@/lib/historial-centros";
import { DetalleVenta } from "./DetalleVenta";
import {
  BOTON_DETALLE,
  CabeceraVentana,
  LINEA,
  LISTA,
  VentanaAnclada,
  useVentanaAnclada,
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
        const sueltas = personasSueltas(of);
        if (!sueltas.length && (!primera || sinMaterial)) return null;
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
                  gastadoOF={gastado === null ? null : gastado?.[of.codigo]}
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

/** El desplegado de la LISTA del Historial, por OF (comité, 30/11/2026).
 *
 *  Antes era el de la ficha: un bloque por centro y, dentro, sus OF. La misma
 *  OF salía en cuatro columnas a alturas distintas, su nombre cortado y
 *  repetido en cada una, y Diseño e Impresión dejaban media pantalla vacía
 *  mientras Taller la alargaba. Ahora cada OF sale UNA vez, a todo el ancho, y
 *  dentro lo que hizo cada centro: Oficina Técnica, Diseño e Impresión a la
 *  izquierda (suelen ser una tarea) y Taller a la derecha, con sitio para sus
 *  tareas y operarios sin recortar.
 *
 *  Los minutos de cada centro NO se suman en un total de la OF: 1 h de OT y
 *  23 h de Taller no dan un número que sirva a nadie. Arriba va el total de
 *  cada centro en el pedido.
 *
 *  Solo la lista, de momento: la ficha, la consulta sin login y Dirección
 *  siguen con `OFsDeLaFicha` hasta ver esto en uso. */
export function OFsPorOF({
  ofs,
  seccion,
  gastado,
  compras,
  reservas,
  onReintentarGastado,
}: {
  ofs: HistorialOF[];
  seccion: SeccionId;
  gastado?: Record<string, MaterialGastadoOF[]> | null;
  compras?: Record<string, CompraOF[]> | null;
  reservas?: ReservasPedido | null;
  onReintentarGastado?: () => void;
}) {
  if (!ofs.length) return <p className="py-1 text-xs text-text-muted">Sin OF vinculadas al pedido en RPS.</p>;
  const grupos = agruparPorOF(ofs, seccion);
  const centros = agruparCentros(ofs)
    .filter((c) => c.ofs.length && c.totalMin > 0)
    .sort((a, b) => rangoCentro(a.id, seccion) - rangoCentro(b.id, seccion));
  // Con una OF y un centro, el total ya está en la fila y en la propia OF.
  const conFranja = centros.length > 1 || (grupos.length > 1 && centros.length > 0);
  // La columna de Taller solo si alguna OF del pedido tiene tiempo en Taller.
  // En un pedido recién pasado no lo tiene ninguna, y cada OF usa el ancho
  // entero con su Taller en una línea.
  const columnaTaller = ofs.some((of) => of.centro === "taller" && of.tiempoImputadoMin > 0);
  return (
    <div className="@container">
      {conFranja && (
        <p
          className="flex flex-wrap items-center gap-x-5 gap-y-1 pb-2 text-xs"
          title="Tiempo imputado en RPS a cada centro, en todo el pedido"
        >
          {centros.map((c) => (
            <span key={c.id} className="flex items-center gap-1.5">
              <span className={`size-2 shrink-0 rounded-full ${CENTRO_TONO[c.id].punto}`} aria-hidden="true" />
              <span className="text-text-muted">{c.nombre}</span>
              <span className={`font-mono font-semibold tabular-nums ${CENTRO_TONO[c.id].texto}`}>{fmtMin(c.totalMin)}</span>
            </span>
          ))}
        </p>
      )}
      <div className={`divide-y divide-border ${conFranja ? "border-t border-border" : ""}`}>
        {grupos.map((g) => (
          <BandaOF
            key={g.codigo}
            grupo={g}
            columnaTaller={columnaTaller}
            gastadoOF={gastado === null ? null : gastado?.[g.codigo]}
            comprasOF={compras?.[g.codigo]}
            reservas={reservas}
            onReintentarGastado={onReintentarGastado}
          />
        ))}
      </div>
    </div>
  );
}

function BandaOF({
  grupo,
  columnaTaller,
  gastadoOF,
  comprasOF,
  reservas,
  onReintentarGastado,
}: {
  grupo: OFConCentros;
  columnaTaller: boolean;
  gastadoOF: MaterialGastadoOF[] | null | undefined;
  comprasOF?: CompraOF[];
  reservas?: ReservasPedido | null;
  onReintentarGastado?: () => void;
}) {
  const preparacion = grupo.entradas.filter((e) => (e.centro ?? "ot") !== "taller");
  const taller = grupo.entradas.find((e) => e.centro === "taller");
  const conMaterial = grupo.entradas.find((e) => e.materiales?.length || e.notasProduccion) ?? grupo.entradas[0];
  const tallerAparte = columnaTaller && taller && taller.tiempoImputadoMin > 0;
  return (
    <div className="py-2.5">
      {/* El nombre entero: es lo que distingue una OF de su vecina, y en la
          columna de 390 px se cortaba justo ahí. La descripción de venta
          (`order-last`) baja debajo de toda la línea al abrirse. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="min-w-0 text-xs font-semibold leading-snug" title={`${grupo.codigo} · ${grupo.descripcion}`}>
          <span className="font-mono text-brand-800 dark:text-brand-300">{grupo.codigo}</span>
          {grupo.descripcion && <> · {grupo.descripcion}</>}
        </span>
        {grupo.detalleVenta && <DetalleVenta texto={grupo.detalleVenta} enFila />}
        <Materiales
          of={conMaterial}
          gastadoOF={gastadoOF}
          comprasOF={comprasOF}
          reservas={reservas}
          onReintentarGastado={onReintentarGastado}
          discreto
          className="ml-auto"
        />
      </div>
      <div
        className={`mt-1.5 grid gap-y-2 ${
          columnaTaller ? "gap-x-6 @[52rem]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" : ""
        }`}
      >
        <div className="min-w-0 space-y-2 empty:hidden">
          {preparacion.map((of) => <CentroDeOF key={of.centro ?? "ot"} of={of} />)}
          {taller && !tallerAparte && <TallerSinTiempo of={taller} />}
        </div>
        {tallerAparte && (
          <div className="min-w-0 @[52rem]:col-start-2 @[52rem]:border-l @[52rem]:border-border @[52rem]:pl-6">
            <CentroDeOF of={taller} />
          </div>
        )}
      </div>
    </div>
  );
}

/** Lo que hizo un centro en una OF: su nombre, su tiempo y sus tareas. */
function CentroDeOF({ of }: { of: HistorialOF }) {
  const id = of.centro ?? "ot";
  const tono = CENTRO_TONO[id];
  // Con una tarea y una persona, el tiempo ya va junto a su nombre: el del
  // centro salía repetido justo encima (1h 43m arriba y 1h 43m abajo).
  const tareasConTiempo = (of.tareas ?? []).filter((t) => t.tiempoImputadoMin > 0).length;
  const personasConTiempo = (of.personas ?? []).filter((p) => p.min > 0).length;
  const repite = tareasConTiempo <= 1 && personasConTiempo <= 1;
  return (
    <section className="min-w-0 text-[11px]">
      <h5 className="flex items-center gap-1.5 font-semibold" title="Tiempo imputado en RPS">
        <span className={`size-2 shrink-0 rounded-full ${tono.punto}`} aria-hidden="true" />
        <span className="flex-1 text-text-muted">{NOMBRE_CENTRO[id]}</span>
        {!repite && <span className={`font-mono tabular-nums ${tono.texto}`}>{fmtMin(of.tiempoImputadoMin)}</span>}
      </h5>
      <TareasDeOF of={of} conColor claseTiempo={tono.texto} claseBarra={tono.punto} />
      <PersonasSueltas of={of} />
    </section>
  );
}

/** Taller sin un minuto en esta OF: una línea, con sus tareas. Una tarjeta
 *  entera con «0m» solo decía que no había nada. */
function TallerSinTiempo({ of }: { of: HistorialOF }) {
  const tareas = (of.tareas ?? []).map((t) => t.descripcion.trim() || t.codigo);
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-text-muted" title={tareas.join("\n") || undefined}>
      <span className={`size-2 shrink-0 rounded-full ${CENTRO_TONO.taller.punto}`} aria-hidden="true" />
      <span className="shrink-0 font-semibold">{NOMBRE_CENTRO.taller}</span>
      <span className="min-w-0 truncate">
        · Sin fichajes{tareas.length ? `: ${tareas.join(" · ")}` : ""}
      </span>
    </p>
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
  discreto = false,
  className = "mt-1",
}: {
  of: HistorialOF;
  /** «Gastado» sin salidas, como texto apagado y no como botón con un 0. */
  discreto?: boolean;
  comprasOF?: CompraOF[];
  reservas?: ReservasPedido | null;
  className?: string;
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
    <div className={`${className} flex flex-wrap gap-1.5`}>
      {asignados > 0 && (
        <MaterialHistorico of={of.codigo} reservados={apartados} resto={apuntados} />
      )}
      {reservas && (reservadas.length > 0 || asignados > 0) && (
        <ReservadoHistorico of={of.codigo} lineas={reservadas} registroDesde={reservas.registroDesde} />
      )}
      {comprasOF && comprasOF.length > 0 && <ComprasHistorico of={of.codigo} compras={comprasOF} />}
      {conGastado && <MaterialGastado of={of.codigo} lineas={gastadoOF} onReintentar={onReintentarGastado} discreto={discreto} />}
      {of.notasProduccion && <NotasProduccion of={of.codigo} texto={of.notasProduccion} />}
    </div>
  );
}

function MaterialHistorico({
  of,
  reservados,
  resto,
}: {
  of: string;
  reservados: MaterialOF[];
  resto: MaterialOF[];
}) {
  const { anclaje, alternar, cerrar } = useVentanaAnclada();
  const total = reservados.length + resto.length;
  const conReserva = reservados.length > 0;
  return (
    <>
      <button
        type="button"
        onClick={(e) => alternar(e.currentTarget)}
        aria-expanded={anclaje !== null}
        aria-haspopup="dialog"
        title="Material asignado en la OF. Se marca el que sigue reservado en RPS; la reserva se borra al consumir el material."
        className={`${BOTON_DETALLE} ${conReserva ? "text-teal-700 dark:text-teal-300" : "text-text-muted"}`}
      >
        <IconoMaterial />
        Asignado
        <span className="rounded-full bg-text-muted/15 px-1.5 text-[10px] font-bold text-text ring-1 ring-border-strong">
          {total}
        </span>
      </button>
      {anclaje && (
        <VentanaAnclada anclaje={anclaje} onCerrar={cerrar} etiqueta={`Material de la OF ${of}`}>
          <CabeceraVentana
            titulo="Asignado en la OF"
            cuantos={total}
            nota={conReserva ? `${reservados.length} sigue${reservados.length === 1 ? "" : "n"} reservado${reservados.length === 1 ? "" : "s"}` : "Sin reserva viva hoy"}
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
                  {m.apartado && (
                    <span className="block text-[10px] text-teal-700 dark:text-teal-300">
                      sigue reservado
                    </span>
                  )}
                </span>
                {m.nombre && m.cantidad && (
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono font-semibold ring-1 ${
                      m.apartado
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
        </VentanaAnclada>
      )}
    </>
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
  const { anclaje, alternar, cerrar } = useVentanaAnclada();
  const vivas = lineas.filter((l) => l.hasta === null).length;
  const desde = lineas.reduce<string | null>((min, l) => (!min || l.desde < min ? l.desde : min), null);
  const nota =
    lineas.length === 0
      ? "No consta"
      : vivas > 0
        ? `${vivas} sigue${vivas === 1 ? "" : "n"} reservado${vivas === 1 ? "" : "s"}`
        : "Ya no queda reserva";
  return (
    <>
      <button
        type="button"
        onClick={(e) => alternar(e.currentTarget)}
        aria-expanded={anclaje !== null}
        aria-haspopup="dialog"
        title={`Material que se vio reservado en RPS para esta OF${desde ? `, desde el ${diaMadrid(desde)}` : ""}. ${nota}.`}
        className={`${BOTON_DETALLE} ${vivas > 0 ? "text-teal-700 dark:text-teal-300" : "text-text-muted"}`}
      >
        <IconoCandado className="size-3.5" />
        Reservado
        <span className="rounded-full bg-text-muted/15 px-1.5 text-[10px] font-bold text-text ring-1 ring-border-strong">
          {lineas.length}
        </span>
      </button>
      {anclaje && (
        <VentanaAnclada anclaje={anclaje} onCerrar={cerrar} etiqueta={`Material reservado de la OF ${of}`}>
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
                      {m.hasta ? ` · ya no está desde el ${diaMadrid(m.hasta)}` : " · sigue reservado"}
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
        </VentanaAnclada>
      )}
    </>
  );
}

/** Lo que Compras pidió para la OF (30/11/2026): qué, a quién, cuándo se
 *  esperaba y cuándo llegó de verdad. Va entre lo asignado y lo gastado, que
 *  es el orden en que pasa. El color del botón dice lo que importa de un vistazo:
 *  rojo si algo sigue sin llegar con la fecha pasada, ámbar si sigue sin
 *  llegar, apagado si todo llegó. */
function ComprasHistorico({ of, compras }: { of: string; compras: CompraOF[] }) {
  const { anclaje, alternar, cerrar } = useVentanaAnclada();
  const hoy = hoyISO();
  const pendientes = compras.filter((c) => c.recibida < c.pedida);
  const tarde = pendientes.filter((c) => c.estimada && c.estimada < hoy).length;
  const nota =
    pendientes.length === 0
      ? "Todo recibido"
      : `${pendientes.length} sin llegar${tarde > 0 ? `, ${tarde} con la fecha pasada` : ""}`;
  return (
    <>
      <button
        type="button"
        onClick={(e) => alternar(e.currentTarget)}
        aria-expanded={anclaje !== null}
        aria-haspopup="dialog"
        title={`Lo que Compras pidió para esta OF. ${nota}.`}
        className={`${BOTON_DETALLE} ${
          tarde > 0
            ? "text-red-700 dark:text-red-300"
            : pendientes.length > 0
              ? "text-amber-700 dark:text-amber-300"
              : "text-text-muted"
        }`}
      >
        <IconoCaja />
        Compras
        <span className="rounded-full bg-text-muted/15 px-1.5 text-[10px] font-bold text-text ring-1 ring-border-strong">
          {compras.length}
        </span>
      </button>
      {anclaje && (
        <VentanaAnclada anclaje={anclaje} onCerrar={cerrar} etiqueta={`Compras de la OF ${of}`}>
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
        </VentanaAnclada>
      )}
    </>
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
  discreto = false,
}: {
  of: string;
  lineas: MaterialGastadoOF[] | null | undefined;
  onReintentar?: () => void;
  /** Sin salidas (o sin saberlo todavía): texto apagado en vez del botón con
   *  un 0, que en la lista ocupaba lo mismo que un «Gastado 10» sin decir
   *  nada (comité, 30/11/2026). Sigue abriendo la ventana que lo explica. */
  discreto?: boolean;
}) {
  const { anclaje, alternar, cerrar } = useVentanaAnclada();
  const cargando = lineas === undefined;
  const error = lineas === null;
  const n = lineas?.length ?? 0;
  const ultimaSalida = (lineas ?? []).reduce<string | null>(
    (max, m) => (m.ultimaSalida && (!max || m.ultimaSalida > max) ? m.ultimaSalida : max),
    null,
  );
  const silencioso = discreto && n === 0;
  return (
    <>
      {silencioso ? (
        <button
          type="button"
          onClick={(e) => alternar(e.currentTarget)}
          aria-expanded={anclaje !== null}
          aria-haspopup="dialog"
          title="Material que salió del almacén para esta OF, según RPS."
          className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-text-muted hover:text-text hover:underline"
        >
          <IconoSalida />
          {cargando ? "Gastado…" : error ? "Gastado: sin respuesta" : "Sin salidas"}
        </button>
      ) : (
        <button
          type="button"
          onClick={(e) => alternar(e.currentTarget)}
          aria-expanded={anclaje !== null}
          aria-haspopup="dialog"
          title="Material que salió del almacén para esta OF, según RPS."
          className={`${BOTON_DETALLE} ${n > 0 ? "text-teal-700 dark:text-teal-300" : "text-text-muted"}`}
        >
          <IconoSalida />
          Gastado
          <span className="rounded-full bg-text-muted/15 px-1.5 text-[10px] font-bold text-text ring-1 ring-border-strong">
            {n}
          </span>
        </button>
      )}
      {anclaje && (
        <VentanaAnclada anclaje={anclaje} onCerrar={cerrar} etiqueta={`Material gastado de la OF ${of}`}>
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
        </VentanaAnclada>
      )}
    </>
  );
}

function NotasProduccion({ of, texto }: { of: string; texto: string }) {
  const { anclaje, alternar, cerrar } = useVentanaAnclada();
  return (
    <>
      <button
        type="button"
        onClick={(e) => alternar(e.currentTarget)}
        aria-expanded={anclaje !== null}
        aria-haspopup="dialog"
        title="Nota que Producción dejó escrita en la OF."
        className={`${BOTON_DETALLE} text-text-muted`}
      >
        <IconoAviso />
        Notas de Producción
      </button>
      {anclaje && (
        <VentanaAnclada
          anclaje={anclaje}
          onCerrar={cerrar}
          etiqueta={`Notas de Producción de la OF ${of}`}
        >
          <CabeceraVentana titulo="Notas de Producción" />
          <p className="whitespace-pre-line">{texto}</p>
        </VentanaAnclada>
      )}
    </>
  );
}
