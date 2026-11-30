"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { CompraOF, MaterialAsignado, ResumenMaterial } from "@/lib/types";
import { comprasPendientes, estadoMaterial, resumenMaterial } from "@/lib/types";
import {
  type Anclaje,
  BOTON_DETALLE,
  CabeceraVentana,
  LINEA,
  LISTA,
  VentanaAnclada,
  useVentanaAnclada,
} from "./VentanaAnclada";
import { IconoCaja, IconoMaterial, IconoMedio, IconoVisto } from "./Iconos";

// ─── El recorrido del material de la OF ──────────────────────────────────────
// Tres manos, y en la oficina se llamaba "reservar" a la primera:
//
//   1. ASIGNAR   Al plantear: qué material lleva la OF.
//   2. RESERVAR  Almacén: mira lo asignado y lo aparta del stock.
//   3. COMPRAR   Compras: si no hay, lo pide. Ahí salen las fechas.
//
// Esto enseña los tres. Antes solo enseñaba el paso 2, así que una OF con
// material asignado y sin reservar parecía no llevar nada: pasó con
// AR.26.03981, con 20 m de lona y el panel en blanco.
//
// Y van en DOS listas, no en una cadena por línea, porque en RPS no encadenan:
// de las 44 compras de las OF del tablero (11/08/2026) solo UNA correspondía a
// un material asignado. Lo que Compras pide para una OF suele ser otra cosa
// —tubo, herrajes— o trabajo de fuera (lacado, vinilo, portes). Pintar flechas
// entre las dos sería inventarse un dato que no existe.
//
// La ventana es la misma que la del Historial (VentanaAnclada), y las palabras
// también: «asignado en la OF» y «reservado». La cabecera decía "Asignado por
// Oficina Técnica", y en Diseño no se ha comprobado quién apunta ese material:
// lo que sí es seguro es que está en la OF.

/** dd/mm de una fecha ISO, sin pasar por `new Date` (que se lleva el día por
 *  el huso horario). */
const dm = (iso?: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");

/** Cantidades como se leen: el escandallo trae decimales largos
 *  (3,9627416998 m de lona) y aquí solo estorban. */
const num = (n: number) =>
  Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "").replace(".", ",");

/** Días naturales de una fecha ISO a otra (positivo si `b` es posterior). */
const diasEntre = (a: string, b: string) =>
  Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86_400_000);

/** En qué punto está una compra, dicho como se pregunta: ¿ha llegado ya? */
function estadoCompra(c: CompraOF, hoy: string): { texto: string; clase: string } {
  if (c.recibida >= c.pedida && c.pedida > 0) {
    // Con el albarán (Historial, Producción) se dice cuándo llegó y si llegó
    // tarde; sin él (el tablero no lo lee), solo que está.
    if (!c.llego) return { texto: "recibido", clase: "text-emerald-700 dark:text-emerald-300" };
    const retraso = c.estimada ? diasEntre(c.estimada, c.llego) : 0;
    return retraso > 0
      ? {
          texto: `llegó ${dm(c.llego)}, ${retraso} día${retraso === 1 ? "" : "s"} tarde`,
          clase: "text-amber-700 dark:text-amber-300",
        }
      : { texto: `llegó ${dm(c.llego)}`, clase: "text-emerald-700 dark:text-emerald-300" };
  }
  const parcial = c.recibida > 0 ? ` (${c.recibida} de ${c.pedida})` : "";
  if (!c.estimada) return { texto: `pedido${parcial}`, clase: "text-amber-700 dark:text-amber-300" };
  // Tarde es tarde: si la fecha prevista ya pasó y no ha llegado, eso es lo
  // primero que hay que ver.
  const tarde = c.estimada < hoy;
  return {
    texto: `${tarde ? "debía llegar" : "llega"} ${dm(c.estimada)}${parcial}`,
    clase: tarde
      ? "text-red-700 dark:text-red-300"
      : "text-amber-700 dark:text-amber-300",
  };
}

function DetalleMaterial({
  materiales,
  compras,
  hoy,
}: {
  materiales: readonly MaterialAsignado[];
  compras: readonly CompraOF[];
  hoy: string;
}) {
  const reservadas = materiales.filter((m) => estadoMaterial(m) === "reservado").length;

  return (
    <>
      {materiales.length > 0 && (
        <>
          <CabeceraVentana
            titulo="Asignado en la OF"
            cuantos={materiales.length}
            nota={
              reservadas > 0
                ? `${reservadas} reservado${reservadas === 1 ? "" : "s"} por Almacén`
                : "Almacén aún no ha reservado"
            }
            claseNota="text-teal-700 dark:text-teal-300"
          />
          <ul className={LISTA}>
            {materiales.map((m, i) => {
              const estado = estadoMaterial(m);
              return (
                <li
                  key={`${m.descripcion}-${i}`}
                  className={`${LINEA} flex items-start justify-between gap-2`}
                >
                  <span className="min-w-0 text-text">
                    {m.descripcion}
                    {/* Cubierto: no se repite la cantidad, que ya está a la
                        derecha. Lo que hay que ver es lo que NO está. */}
                    {estado === "reservado" && (
                      <span className="block text-[10px] text-teal-700 dark:text-teal-300">
                        reservado por Almacén
                      </span>
                    )}
                    {estado === "aMedias" && (
                      <span className="block text-[10px] text-amber-700 dark:text-amber-300">
                        reservado {num(m.reservada)} de {num(m.cantidad)} · faltan{" "}
                        {num(m.cantidad - m.reservada)}
                      </span>
                    )}
                  </span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono font-semibold ring-1 ${
                      estado === "reservado"
                        ? "bg-teal-600/12 text-teal-700 ring-teal-500/40 dark:text-teal-300"
                        : "bg-surface-2 text-text ring-border"
                    }`}
                  >
                    {num(m.cantidad)}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {compras.length > 0 && (
        <>
          {/* Aparte del material asignado y no debajo de cada línea: en RPS no
              van encadenados (ver la cabecera del fichero). Aquí se pide lo que
              falta, y también trabajo de fuera: lacado, vinilo, portes. */}
          <CabeceraVentana
            titulo="Pedido por Compras"
            cuantos={compras.length}
            separada={materiales.length > 0}
          />
          <ListaCompras compras={compras} hoy={hoy} />
        </>
      )}
    </>
  );
}

/** Las líneas de compra de una OF: qué, cuándo se pidió, a quién y si ha
 *  llegado. La misma lista en Pendientes y en el Historial. */
export function ListaCompras({ compras, hoy }: { compras: readonly CompraOF[]; hoy: string }) {
  return (
    <ul className={LISTA}>
      {compras.map((c, i) => {
        const estado = estadoCompra(c, hoy);
        return (
          <li
            key={`${c.articulo}-${i}`}
            className={`${LINEA} flex items-start justify-between gap-2`}
          >
            <span className="min-w-0 text-text">
              {c.articulo}
              <span className={`block text-[10px] ${estado.clase}`}>
                {estado.texto}
                {c.fechaPedido && (
                  <span className="text-text-muted"> · se pidió {dm(c.fechaPedido)}</span>
                )}
                {c.proveedor && <span className="text-text-muted"> · {c.proveedor}</span>}
              </span>
            </span>
            <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono font-semibold text-text ring-1 ring-border">
              {c.pedida}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Botón que resume el recorrido del material de la OF y abre el detalle.
 *
 *  El resumen son dos números y, si hay algo comprado sin llegar, un aviso: es
 *  lo que se pregunta de un pedido antes de ponerse con él. */
export function MaterialChip({
  materiales,
  compras = [],
  hoy,
  enFila = false,
}: {
  materiales?: readonly MaterialAsignado[];
  compras?: readonly CompraOF[];
  /** En la línea de datos de la OF, junto a otros: «Sin material», corto y
   *  sin la sangría de las líneas sueltas. */
  enFila?: boolean;
  /** Hoy en ISO, para saber si una entrega llega tarde. Se pasa de fuera para
   *  no leer el reloj en el render (y para poder probarlo). */
  hoy: string;
}) {
  const { anclaje, alternar, cerrar } = useVentanaAnclada();

  const lista = materiales ?? [];
  if (lista.length === 0 && compras.length === 0) {
    return (
      // px-2.5: el icono en la misma columna que el resto de líneas de la OF.
      <span
        className={`inline-flex items-center gap-1.5 text-[11px] text-text-muted ${enFila ? "" : "px-2.5"}`}
        title={enFila ? "Sin material asignado en RPS" : undefined}
      >
        <IconoMaterial /> {enFila ? "Sin material" : "Sin material asignado"}
      </span>
    );
  }

  // Solo cuentan las CUBIERTAS: una reservada a medias no esta resuelta.
  const reservadas = lista.filter((m) => estadoMaterial(m) === "reservado").length;
  const aMedias = lista.filter((m) => estadoMaterial(m) === "aMedias").length;
  const todoReservado = lista.length > 0 && reservadas === lista.length;
  // Lo que se ha comprado y no ha llegado: es lo único de aquí que puede parar
  // el trabajo, así que sale en el propio botón sin tener que abrirlo. Se cuenta
  // con el mismo helper que la esquina de la miniatura (types.ts), para que las
  // dos no puedan decir cosas distintas del mismo pedido.
  const { porLlegar, tarde } = comprasPendientes([{ compras: [...compras] }], hoy);

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          alternar(e.currentTarget);
        }}
        aria-expanded={anclaje !== null}
        aria-haspopup="dialog"
        title={
          lista.length === 0
            ? "Sin material asignado, pero con compras para esta OF"
            : todoReservado
              ? "Almacén ha reservado todo el material"
              : [
                  `${lista.length - reservadas} de ${lista.length} sin reservar por Almacén`,
                  aMedias > 0 && `${aMedias} reservado${aMedias === 1 ? "" : "s"} a medias`,
                ]
                  .filter(Boolean)
                  .join(" · ")
        }
        className={`${BOTON_DETALLE} ${
          todoReservado ? "text-teal-700 dark:text-teal-300" : "text-text-muted"
        }`}
      >
        <IconoMaterial />
        Material
        {/* Dos números porque son dos pasos: lo asignado en la OF y lo que
            Almacén ha apartado. Con uno solo no se sabe si falta reservar. */}
        {lista.length > 0 && (
          <span
            className={`rounded-full px-1.5 text-[10px] font-bold text-white ${
              // -700 y no -600/-500: con texto blanco de 10 px, el teal-600 daba
              // 3,7:1 y el ámbar-500 2,2:1. Estos pasan de 5.
              todoReservado ? "bg-teal-700" : aMedias > 0 ? "bg-amber-700" : "bg-gray-600"
            }`}
          >
            {reservadas}/{lista.length}
          </span>
        )}
        {porLlegar > 0 && (
          <span
            className={`inline-flex items-center gap-0.5 rounded-full px-1.5 text-[10px] font-bold text-white ${
              tarde > 0 ? "bg-red-600" : "bg-amber-700"
            }`}
            title={
              tarde > 0
                ? `${tarde} compra${tarde === 1 ? "" : "s"} con la fecha de entrega pasada`
                : `${porLlegar} compra${porLlegar === 1 ? "" : "s"} por llegar`
            }
          >
            <IconoCaja className="size-3" />
            {porLlegar}
          </span>
        )}
      </button>

      {anclaje && (
        <VentanaAnclada anclaje={anclaje} onCerrar={cerrar} etiqueta="Material y compras de la OF">
          <DetalleMaterial materiales={lista} compras={compras} hoy={hoy} />
        </VentanaAnclada>
      )}
    </>
  );
}

// ─── La celda de Material de la Lista (Iván, 30/11/2026) ─────────────────────
// Tres pasos, y solo se ve el último al que ha llegado el pedido:
//
//   ✓  Asignado      hay material en la OF; Almacén aún no ha reservado.
//   ✓✓ Reservado     Almacén lo ha cubierto todo.
//   ◐  Reserva 2/5   reservado a medias (aunque sea en otra OF del pedido).
//
// Y si Compras tiene algo pedido sin llegar, la reserva pierde el visto (el
// pedido no está listo) y debajo sale la compra con su fecha: «llega 12/12», o
// en rojo «debía llegar 26/11». Sin material ni compras pendientes: «—».
//
// Al pasar el ratón (o con el foco) se abre la misma ventana que el botón
// «Material» de cada OF, con el material y las compras por OF.

type OFMaterial = {
  id: string;
  codigo: string;
  descripcion: string;
  materiales?: MaterialAsignado[];
  compras?: CompraOF[];
};

/** Qué dice la celda, en palabras, para el lector de pantalla y el `title`. */
function textoResumen(r: ResumenMaterial): string {
  const partes: string[] = [];
  if (r.paso === "asignado") partes.push("Material asignado, sin reservar");
  if (r.paso === "parcial") partes.push(`Reservadas ${r.cubiertas} de ${r.lineas} líneas de material`);
  if (r.paso === "reservado") partes.push("Material reservado por Almacén");
  const { porLlegar, tarde, fecha } = r.compras;
  if (porLlegar > 0) {
    const n = `${porLlegar} compra${porLlegar === 1 ? "" : "s"} sin llegar`;
    partes.push(
      tarde > 0
        ? `${n}, ${tarde} con la fecha pasada (debía llegar el ${dm(fecha)})`
        : fecha
          ? `${n}, todo llega el ${dm(fecha)}`
          : `${n}, alguna sin fecha prevista`,
    );
  }
  return partes.join(" · ") || "Sin material asignado";
}

/** Detalle por OF: el mismo contenido que el botón «Material» de cada una,
 *  con el código de la OF encima cuando el pedido tiene varias. */
function DetallePorOF({ ofs, hoy }: { ofs: readonly OFMaterial[]; hoy: string }) {
  const con = ofs.filter((o) => (o.materiales?.length ?? 0) > 0 || (o.compras?.length ?? 0) > 0);
  if (con.length === 1) {
    return <DetalleMaterial materiales={con[0].materiales ?? []} compras={con[0].compras ?? []} hoy={hoy} />;
  }
  return (
    <div className="space-y-3">
      {con.map((o) => (
        <section key={o.id}>
          <p className="mb-1 truncate text-[11px] font-bold text-text" title={o.descripcion}>
            {o.codigo}
            <span className="font-normal text-text-muted"> · {o.descripcion}</span>
          </p>
          <div className="rounded-lg bg-surface-2 p-2">
            <DetalleMaterial materiales={o.materiales ?? []} compras={o.compras ?? []} hoy={hoy} />
          </div>
        </section>
      ))}
    </div>
  );
}

const ESPERA_ABRIR = 250;
const ESPERA_CERRAR = 150;

export function MaterialCelda({
  ofs,
  hoy,
  onClick,
}: {
  ofs: readonly OFMaterial[];
  hoy: string;
  /** Clic en la celda (no dentro de la ventana): la Lista despliega la fila. */
  onClick?: (e: MouseEvent<HTMLElement>) => void;
}) {
  const r = resumenMaterial(ofs, hoy);
  const [anclaje, setAnclaje] = useState<Anclaje | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(temporizador.current), []);

  const { porLlegar, tarde, fecha } = r.compras;
  if (r.paso === null && porLlegar === 0) {
    return (
      <span className="text-[11px] text-text-muted" title="Sin material asignado en las OF">
        —
      </span>
    );
  }

  const abrirEn = (el: HTMLElement, espera: number) => {
    clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => setAnclaje({ rect: el.getBoundingClientRect(), el }), espera);
  };
  const cerrarEn = (espera: number) => {
    clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => setAnclaje(null), espera);
  };
  const conCompras = porLlegar > 0;
  const resumen = textoResumen(r);

  return (
    <span
      tabIndex={0}
      aria-label={resumen}
      aria-haspopup="dialog"
      aria-expanded={anclaje !== null}
      className="pointer-events-auto relative inline-flex cursor-default flex-col gap-0.5 rounded text-[11px] leading-4 outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
      onPointerEnter={(e) => (anclaje ? clearTimeout(temporizador.current) : abrirEn(e.currentTarget, ESPERA_ABRIR))}
      onPointerLeave={() => cerrarEn(ESPERA_CERRAR)}
      onFocus={(e) => {
        if (e.target === e.currentTarget) abrirEn(e.currentTarget, 0);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) cerrarEn(0);
      }}
      onClick={(e) => {
        // Lo que se pulse dentro de la ventana no despliega la fila.
        if ((e.target as Element).closest("[popover]")) return;
        onClick?.(e);
      }}
    >
      {r.paso && (
        <span
          aria-hidden
          className={`inline-flex items-center gap-1 ${
            r.paso === "parcial"
              ? "font-semibold text-amber-700 dark:text-amber-300"
              : conCompras
                ? "text-text-muted"
                : r.paso === "reservado"
                  ? "font-semibold text-teal-700 dark:text-teal-300"
                  : // Asignado sin reservar, en gris como en el Historial
                    // (30/11/2026): en verde era un verde más en la fila
                    // (fase, autor, plazo) sin decir nada urgente.
                    "text-text-muted"
          }`}
        >
          {r.paso === "parcial" ? (
            <IconoMedio className="size-3" />
          ) : conCompras ? (
            <IconoMaterial className="size-3" />
          ) : (
            <IconoVisto className="size-3" doble={r.paso === "reservado"} />
          )}
          {r.paso === "asignado"
            ? "Asignado"
            : r.paso === "reservado"
              ? "Reservado"
              : `Reserva ${r.cubiertas}/${r.lineas}`}
        </span>
      )}
      {conCompras && (
        <span
          aria-hidden
          className={`inline-flex items-center gap-1 whitespace-nowrap ${
            tarde > 0 ? "font-semibold text-red-700 dark:text-red-300" : "text-amber-700 dark:text-amber-300"
          }`}
        >
          <IconoCaja className="size-3" />
          {tarde > 0 ? `debía llegar ${dm(fecha)}` : fecha ? `llega ${dm(fecha)}` : "pedido, sin fecha"}
        </span>
      )}

      {anclaje && (
        <VentanaAnclada anclaje={anclaje} onCerrar={() => setAnclaje(null)} etiqueta="Material y compras del pedido" ancho={340}>
          <DetallePorOF ofs={ofs} hoy={hoy} />
        </VentanaAnclada>
      )}
    </span>
  );
}
