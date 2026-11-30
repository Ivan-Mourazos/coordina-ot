"use client";

import { PedidoCodigo } from "./PedidoCodigo";

import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { Operario, Pedido, ResumenMaterial } from "@/lib/types";
import {
  estaFinalizado,
  familiasDe,
  hoyISO,
  piezasTotal,
  resumenMaterial,
  tiempoTotalOF,
} from "@/lib/types";
import { MaterialCelda } from "./MaterialChip";
import { ESTADO, fmtMin, fmtMinEnteros, PRIORIDAD, ROL } from "@/lib/estado";
import { FASES, faseDePedido } from "@/lib/fases-tablero";
import { estadoDePedido, type TramoEstado } from "@/lib/frase-estado";
import {
  ETIQUETA_CORTA,
  TRAMO,
  agruparMismoDia,
  ayudaHitos,
  ayudaHoy,
  type HitoLinea,
  fueraDeOrden,
  lineaTiempo,
  partirEnSolicitada,
  pctSolicitada,
  repartirEtiquetasPx,
  urgenciaRecorrido,
} from "@/lib/linea-tiempo";
import { anchoTexto, useAncho } from "@/lib/medir-texto";
import type { OrdenLista } from "@/lib/filtros";
import { FamiliaIcon, FamiliaTag } from "./FamiliaTag";
import { familiaMeta } from "@/lib/familia";
import type { Fase } from "@/lib/fases-tablero";
import type { Rol } from "@/lib/types";
import { LiveDot } from "./LiveBadge";
import { BloqueLista } from "./BloqueLista";
import { FilaDesplegable } from "./FilaDesplegable";
import { useAcordeon } from "./Acordeon";
import { FilaOF } from "./FilaOF";
import { negocioAparte } from "@/lib/negocio";
import { ChipComprometida } from "./ChipComprometida";
import { comprometidaVencida } from "@/lib/comprometida";
import { useFechasOcultas } from "@/lib/recorrido-fechas";
import { IconoAviso } from "./Iconos";

// ─── Vista Lista ─────────────────────────────────────────────────────────────
// La consulta densa: todo lo que aún no ha pasado a Producción, para mirar de
// un vistazo en qué anda cada pedido, para cuándo es y cuánto lleva. No se
// trabaja desde aquí (eso es el tablero); por eso no hay acciones, solo datos.
//
// Cinco decisiones que vienen de ver la vista llena de pedidos reales:
//   · La columna de estado habla el MISMO idioma que el tablero (las cuatro
//     fases), no los siete estados internos de la OF. Los estados de OF siguen
//     estando, pero dentro del despliegue, que es donde se mira el detalle.
//   · El badge rojo "ATRASADO" salía en casi todas las filas —basta con que la
//     planificación sea de ayer— y con él el código y la fecha también en rojo:
//     tres avisos para el mismo dato, y ninguno decía CUÁNTO. Ahora hay un solo
//     sitio donde mirarlo, la fecha, y dice "-1 d" o "-28 d".
//   · El orden lo mandan las CABECERAS, no el desplegable de la barra de
//     filtros: ver abajo, en el bloque "Orden por cabecera".
//   · Pedido, cliente y familias son UNA celda de dos renglones y no tres
//     columnas seguidas: se leen siempre juntos ("el AR.26.03914 de toldos de
//     Mahou") y sueltos se comían el ancho que necesita el recorrido, que es a
//     lo que de verdad se viene aquí. Ver "La celda de identidad".
//   · Un pedido desplegado se marca con una barra a la izquierda que recorre su
//     fila y su detalle. Solo se abre uno a la vez (Iván, 15/10/2026).
//     Eso lo pone `FilaDesplegable`, que es
//     de donde salen también el chevron y la animación.

// ─── El ancho del recorrido ──────────────────────────────────────────────────
// La línea de tiempo vivía en 260 px, apretada entre Cliente y Familias. Al
// fundir esas dos con Pedido en una sola celda de identidad se libera sitio, y
// todo se lo queda el recorrido: es lo que más se mira de esta vista.
//
// Ensanchar no es solo estética. La separación mínima entre las fechas de los
// hitos se le pasa a `repartirEtiquetas` en % del ancho, pero el texto ("27/08")
// mide siempre lo mismo en px. Con un 17 % fijo sobre 260 px se separaban 38 px
// las fechas que solo necesitan ~28, así que cada una acababa lejos de su punto
// sin hacer falta —y en un recorrido a escala, la etiqueta despegada de su hito
// es justo lo que hay que evitar—. Ahora el % sale de los px reales: al
// ensanchar la columna las fechas no se separan MÁS, se separan menos.

/** Las mismas columnas en la cabecera y en cada fila. Literal entera: Tailwind
 *  solo compila las clases que ve escritas.
 *
 *  Son los mismos repartos de antes —36 % identidad, 22 % estado, 42 %
 *  recorrido con suelo de 440 px— más los 32 px del chevron, que en la tabla
 *  era una `<Th className="w-8" />`. El `min-w` del recorrido es el suelo por
 *  debajo del cual las cuatro fechas de la línea se pisan.
 *
 *  El suelo BAJÓ de 520 a 440: con 520, el ancho total de la fila (32 +
 *  36 % + 22 % + 520, más los `gap-x-3` entre columnas) supera el ancho
 *  disponible en cuanto la ventana baja de ~1400 px de contenido —un
 *  portátil normal, no un caso raro—, y el sobrante empuja el chip
 *  "+Xd"/el último punto fuera de lo visible. Con `desbordaHorizontal` ya no
 *  se RECORTA (eso lo arregló un commit anterior), pero sigue habiendo que
 *  arrastrar la barra para verlo, y nadie lo hace: se ve cortado igual. 440
 *  empuja ese umbral por debajo de ~900 px de contenido, fuera del rango de
 *  cualquier ventana real, sin tocar la separación mínima entre fechas: baja
 *  con el mismo suelo (ver `RECORRIDO_RESERVA_PX`), así que a 440 px las cuatro
 *  siguen sin pisarse.
 *
 *  Identidad y estado ya no van en %, sino con TOPE (28 rem y 15 rem), y el
 *  recorrido se lleva el resto. En porcentaje, en un monitor de 2.500 px la
 *  columna del cliente medía 900 px para un nombre de 300, y "quién · estado"
 *  quedaba flotando a media fila, lejos del pedido. Hasta ~1.400 px de ancho
 *  el reparto sale casi igual que antes; por encima, lo que crece es la línea
 *  de tiempo, que es lo único que gana algo con más sitio.
 *
 *  El cliente tiene SUELO de 220 px y "quién" tope de 15 rem. Con el cliente
 *  a cero, en una pantalla de 1024 px el reparto del sobrante le daba ~150 px:
 *  el nombre se partía en dos líneas, la familia bajaba a una tercera y cada
 *  fila medía el doble. */
//
// 30/11/2026 (comité de legibilidad, Iván): Material ya cabe desde 1.280 px,
// el recorrido baja su suelo a 300 px. Hubo una columna «Plazo» con la
// planificada y la comprometida; se quitó el mismo día porque repetía lo que
// ya dice el recorrido, y la comprometida pasó a ser un punto de la línea.
const COLUMNAS_LISTA =
  "grid grid-cols-[32px_var(--col-ident,minmax(240px,26rem))_var(--col-quien,minmax(170px,14rem))_8.5rem_minmax(300px,1fr)] items-center gap-x-3";

/** La columna de MATERIAL solo existe desde 1.440 px de ventana. Por debajo
 *  no cabe sin estrujar el cliente o el recorrido (ver arriba), y el dato
 *  sigue en el desplegable de cada fila. Por encima, el ancho que sobraba se
 *  iba entero a la línea de tiempo, que en un monitor ancho medía 1.300 px
 *  para cuatro fechas; y el material es lo primero que se pregunta antes de
 *  ponerse con un pedido. */
const SOLO_ANCHO = "flex";

/** Sin la columna de material, a cualquier ancho: la consulta sin login, que
 *  no enseña material (ver `sinMaterial`). */
/** Una línea por pedido, como el Historial (la consulta «En curso», Iván
 *  14/10/2026): código, cliente, familia, quién y la fecha planificada. El
 *  recorrido entero sigue en el desplegable. */
const COLUMNAS_COMPACTAS =
  "grid grid-cols-[28px_150px_minmax(0,24rem)_112px_minmax(150px,1fr)_92px] items-center gap-x-3";

const COLUMNAS_SIN_MATERIAL =
  "grid grid-cols-[32px_var(--col-ident,minmax(240px,26rem))_var(--col-quien,minmax(170px,14rem))_minmax(300px,1fr)] items-center gap-x-3";

/** Hueco del chip "+128d" a la derecha de la línea. Se reserva SIEMPRE, salga o
 *  no el chip: si no, la línea de las filas que van tarde era más corta que la
 *  del resto y la misma fecha caía en otro sitio según la fila, así que las
 *  escalas de dos filas seguidas no se podían comparar. */
const CHIP_TARDE_PX = 42;

/** Ancho de reserva hasta que se mide la columna (primer pintado, servidor):
 *  el suelo de la columna menos el hueco del chip. */
const RECORRIDO_RESERVA_PX = 300 - CHIP_TARDE_PX - 6;

/** Aire entre dos fechas seguidas. */
const HUECO_FECHAS_PX = 8;

/** La leyenda de la columna Recorrido: cada nombre con la MISMA marca que lleva
 *  en la línea (antes eran palabras sueltas y había que adivinar cuál era cuál),
 *  y un globo con qué significa y qué quiere decir su color. Los nombres son los
 *  de la ficha del pedido. */
function LeyendaRecorrido() {
  // Las fechas se encienden y apagan pulsando su nombre, como las líneas de
  // Métricas (Iván, 30/11/2026). Se queda guardado en el navegador.
  const [ocultos, elegir] = useFechasOcultas();
  const punto = "inline-block size-2 shrink-0 rounded-full";
  const items: { clave?: HitoLinea["clave"]; marca: ReactNode; nombre: string; fuerte?: boolean; ayuda: string }[] = [
    {
      clave: "creacion",
      marca: <span className={`${punto} bg-progress-pending`} />,
      nombre: "llegada",
      ayuda: "Llegada\nCuándo entró el pedido en OT: la creación de su primera OF",
    },
    {
      clave: "planificacion",
      // Los colores de la escalada en el mismo punto: la planificada es la
      // única fecha que cambia de color según cómo va el pedido.
      marca: (
        <span
          className={punto}
          style={{
            background: `conic-gradient(${TRAMO.holgado} 0 90deg, ${TRAMO.trabajo} 90deg 180deg, ${TRAMO.ajustado} 180deg 270deg, ${TRAMO.fuera} 270deg)`,
          }}
        />
      ),
      nombre: "planificada",
      fuerte: true,
      ayuda:
        "Planificada\nEl día en que debería estar planteado. Es la fecha de OT y la única con color:\nverde, a tiempo · naranja, pasada · rojo, se come el margen de Producción · morado, además la entrega ya pasó",
    },
    {
      clave: "fabricacion",
      marca: <span className={`${punto} bg-progress-pending`} />,
      nombre: "fabricación",
      ayuda: "Fabricación\nFin de fabricación previsto en las OF",
    },
    {
      clave: "solicitada",
      marca: <span className="inline-block size-[7px] shrink-0 rotate-45 bg-text" />,
      nombre: "solicitada",
      fuerte: true,
      ayuda: "Solicitada\nCuando el cliente lo quiere instalado: la meta del pedido. En morado si ya pasó",
    },
    {
      clave: "comprometida",
      marca: <span className="inline-block size-2 shrink-0 rounded-[2px] bg-sky-500" />,
      nombre: "comprometida",
      fuerte: true,
      ayuda:
        "Comprometida\nLa fecha que Producción ha comprometido con el cliente. Cuando la hay es la meta: manda sobre la solicitada, que pasa a gris.\nEn rojo si ya pasó sin pasarlo a Producción",
    },
    {
      marca: <span className="inline-block h-2.5 w-0.5 shrink-0 rounded-full bg-[var(--hoy)]" />,
      nombre: "hoy",
      ayuda: "Hoy\nDónde está el pedido ahora",
    },
    {
      marca: (
        <span
          className="inline-block h-0.5 w-3 shrink-0"
          style={{ background: "repeating-linear-gradient(90deg, var(--text-muted) 0 3px, transparent 3px 5px)" }}
        />
      ),
      nombre: "tras la solicitada",
      ayuda:
        "Después de la solicitada\nLo que cae más allá de la entrega: con las fechas bien puestas no debería haber nada.\nSi una fecha no está en su sitio, lleva su nombre delante (Solic., Fab.…)",
    },
  ];
  const fechas = items.filter((it) => it.clave);
  const encendidas = fechas.filter((it) => !ocultos.has(it.clave!)).length;
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] font-normal normal-case tracking-normal text-text-muted">
      {items.map((it) => {
        if (!it.clave)
          return (
            <span key={it.nombre} className="inline-flex cursor-help items-center gap-1" title={it.ayuda}>
              {it.marca}
              <span className={it.fuerte ? "font-semibold text-text" : undefined}>{it.nombre}</span>
            </span>
          );
        const visible = !ocultos.has(it.clave);
        // La última encendida no se apaga: una línea sin fechas no dice nada.
        const ultima = visible && encendidas === 1;
        return (
          <button
            key={it.nombre}
            type="button"
            aria-pressed={visible}
            disabled={ultima}
            onClick={() => elegir(it.clave!, !visible)}
            title={`${it.ayuda}\n\n${ultima ? "Es la única encendida" : visible ? "Pulsa para quitarla del recorrido" : "Pulsa para enseñarla en el recorrido"}`}
            className={`inline-flex items-center gap-1 rounded px-0.5 transition-opacity hover:text-text disabled:cursor-default ${
              visible ? "" : "opacity-40 line-through"
            }`}
          >
            {it.marca}
            <span className={it.fuerte && visible ? "font-semibold text-text" : undefined}>{it.nombre}</span>
          </button>
        );
      })}
    </span>
  );
}

/** Lo que sale del `pointer-events-none` de la fila solo para enseñar su globo
 *  le devuelve el clic al botón de la fila (ver `FilaDesplegable`). Fuera de
 *  una fila (el recorrido dentro del desplegable, en compacto) no hace nada. */
function pasarClicAFila(e: MouseEvent<HTMLElement>) {
  e.currentTarget
    .closest("[data-fila-cabecera]")
    ?.querySelector<HTMLButtonElement>(":scope > button")
    ?.click();
}

/** El recorrido del pedido en una fila: los hitos a escala con su fecha
 *  encima, y la raya de hoy.
 *
 *  Sustituye a las columnas de fechas sueltas, no se suma a ellas. Con las
 *  fechas en columnas propias hacían falta tres colores para decir lo mismo
 *  —planificada en rojo, solicitada en rojo, barra en rojo— y la lista era un
 *  muro. Aquí solo lleva color lo que dice algo de este pedido, ahora.
 *
 *  Rediseño del 26/11/2026 (comité Claude + Codex + Gemini, decidido por Iván):
 *    · Cada fecha va pegada a su punto (`repartirEtiquetasPx`, en px reales).
 *      Antes la separación salía de un % fijo y en una columna ancha la
 *      primera y la última se despegaban 35-40 px de su punto.
 *    · La solicitada es la META —el día en que el cliente lo quiere
 *      instalado—: rombo, fecha en negrita, y la línea continua acaba en ella.
 *      Lo que cae después va en discontinua: con las fechas bien puestas no
 *      debería haber nada.
 *    · Los rótulos NO se repiten por fila (viven en la cabecera), salvo cuando
 *      una fecha no está en su sitio de siempre: esa lleva nombre corto
 *      ("Solic. 23/11"). Sin eso, en 30/10 · 23/11 · 26/11 · 14/12 no había
 *      forma de saber que el 23/11 era la entrega.
 *    · Dos hitos el mismo día, una sola fecha.
 *    · Hoy es una raya, no un punto: no tapa el hito ni parte el tramo. */
function Recorrido({ pedido, hoy, terminado = false }: { pedido: Pedido; hoy: string; terminado?: boolean }) {
  const caja = useRef<HTMLDivElement>(null);
  const ancho = useAncho(caja) ?? RECORRIDO_RESERVA_PX;
  const [ocultos] = useFechasOcultas();
  const linea = lineaTiempo(pedido, hoy, { conComprometida: true, ocultos });
  const comprometidaPasada = comprometidaVencida(pedido, hoy);
  const colorComprometida = comprometidaPasada ? "var(--color-red-500)" : "var(--color-sky-500)";
  const { hitos, hoyPct, hoyFuera, diasParaEntrega } = linea;
  // Dónde cae hoy en la escalada, y de qué color va. Lo decide
  // `urgenciaRecorrido`, que es lo mismo que usa la línea del detalle: cuando
  // cada una lo calculaba por su cuenta, el mismo pedido salía de un color en
  // la lista y de otro al abrirlo.
  const u = urgenciaRecorrido(linea, pedido, hoy);
  const { actual, color, sinPlanificar, diasTarde, vencido, enPlazo } = u;
  const corte = pctSolicitada(hitos);
  const raros = fueraDeOrden(hitos);
  // Con comprometida en la línea, ella es la meta (Iván, 30/11/2026: «es más
  // importante incluso que la solicitada»): negrita, la línea continua acaba
  // en ella, y la solicitada pasa a gris.
  const hayComprometida = hitos.some((h) => h.clave === "comprometida");
  const colorSolic = hayComprometida ? "var(--text-muted)" : (u.colorSolicitada ?? "var(--text)");
  // Con el año cuando el recorrido cruza de un año a otro.
  //
  // Sin él, un pedido creado el 02/12/2024 y planificado el 16/06/2027 pintaba
  // "02/12 · 16/06 · 19/03 · 20/03": leídas como del mismo año parecen
  // desordenadas y el recorrido, roto. Son 17 de 92 en la vista de hoy, casi
  // todos trabajo interno con fechas disparatadas en RPS (planificaciones de
  // 2028 y 2029). El año no se pone siempre porque en los normales gasta sitio
  // para decir lo que ya se sabe.
  //
  // 30/11/2026: el año solo en la fecha que NO es de este año. Con el año en
  // todas, «26/11/26 · 27/11/26» se apiñaban para decir lo que ya se sabe.
  const anioHoy = hoy.slice(0, 4);
  const fmtHito = (iso: string) =>
    `${iso.slice(8)}/${iso.slice(5, 7)}${iso.slice(0, 4) !== anioHoy ? `/${iso.slice(2, 4)}` : ""}`;

  const fechas = agruparMismoDia(hitos).map((g) => {
    const h = g.hitos[0];
    // También la planificada lleva su nombre cuando cae fuera de su sitio
    // (30/11/2026): si va después de la solicitada, en el extremo derecho
    // decía «27/11» a secas justo donde el ojo espera la entrega.
    // La comprometida lleva siempre su nombre: no tiene sitio fijo en la línea
    // (puede caer antes o después de la solicitada) y sin él se confundiría.
    // Si la comprometida cae el mismo día que otra fecha, se dice también.
    const conComp = h.clave !== "comprometida" && g.hitos.some((x) => x.clave === "comprometida");
    const prefijo =
      (raros.has(h.clave) || h.clave === "comprometida" || conComp ? `${ETIQUETA_CORTA[h.clave]} ` : "") +
      (conComp ? `${ETIQUETA_CORTA.comprometida} ` : "");
    const fuerte = h.referencia || h.clave === (hayComprometida ? "comprometida" : "solicitada");
    const texto = prefijo + fmtHito(g.iso);
    return { g, h, prefijo, fuerte, x: (g.pct / 100) * ancho, w: anchoTexto(texto, { px: 11, peso: fuerte ? 700 : 400 }) };
  });
  const izq = repartirEtiquetasPx(fechas, ancho, HUECO_FECHAS_PX);
  // Lo que dice cada punto al pasar el ratón (ver `ayudaHitos`).
  const isoSolicitada = hitos.find((h) => h.clave === "solicitada")?.iso;
  const ayuda = (grupo: HitoLinea[]) => ayudaHitos(grupo, hoy, { sinPlanificar, isoSolicitada });
  // La raya de hoy se tiñe de morado solo cuando OT TAMBIÉN va tarde; con la
  // entrega vencida y la planificada por llegar manda el plazo de OT.
  const otYEntregaTarde = vencido && !enPlazo;
  // Hoy fuera del recorrido (30/11/2026): la raya iba clavada encima del
  // primer o el último punto y lo tapaba. Se pinta unos píxeles por fuera.
  const posHoy =
    hoyFuera && hoyPct >= 100 ? "calc(100% + 6px)" : hoyFuera && hoyPct <= 0 ? "-6px" : `${hoyPct}%`;

  const trazo = (desde: number, hasta: number, fondo: string, clase: string) => {
    const { continuo, discontinuo } = partirEnSolicitada(desde, hasta, corte);
    return (
      <>
        {continuo && (
          <div
            className={`absolute top-[3px] h-0.5 rounded-full ${clase}`}
            style={{ left: `${continuo[0]}%`, width: `${continuo[1] - continuo[0]}%`, background: fondo }}
          />
        )}
        {discontinuo && (
          <div
            className={`absolute top-[3px] h-0.5 ${clase}`}
            style={{
              left: `${discontinuo[0]}%`,
              width: `${discontinuo[1] - discontinuo[0]}%`,
              background: `repeating-linear-gradient(90deg, ${fondo} 0 4px, transparent 4px 8px)`,
            }}
          />
        )}
      </>
    );
  };

  return (
    // `w-full` a secas: el ancho lo manda la COLUMNA (ver COLUMNAS_LISTA) y la
    // línea solo tiene que llenarla.
    <div className="flex w-full items-end gap-1.5 pb-0.5 pt-1">
      <div ref={caja} className="min-w-0 flex-1">
        <div className="relative h-3">
          {/* A 10 px y no a 9: la fecha es lo único que hay que LEER de la
              línea (el resto se mira). */}
          {fechas.map(({ g, h, prefijo, fuerte }, i) => {
            // La PLANIFICADA lleva el color de la escalada: es la fecha límite
            // de OT. Verde mientras se llega (incluido el mismo día), y al
            // pasarla lo que diga la escalada. La solicitada va en negrita
            // —es la meta del pedido— y en morado si ya pasó. El resto, gris.
            const colorFecha = terminado
              ? "var(--text-muted)"
              : h.referencia
                ? color
                : h.clave === "solicitada"
                  ? colorSolic
                  : h.clave === "comprometida"
                    ? colorComprometida
                    : undefined;
            return (
              <span
                key={g.iso}
                className={`pointer-events-auto absolute top-0 cursor-pointer whitespace-nowrap text-[11px] leading-none ${
                  fuerte ? "font-bold" : "text-text-muted"
                }`}
                style={{ left: `${izq[i]}px`, color: colorFecha }}
                title={ayuda(g.hitos)}
                onClick={pasarClicAFila}
              >
                {prefijo && <span className="font-semibold">{prefijo}</span>}
                {fmtHito(g.iso)}
              </span>
            );
          })}
        </div>

        <div className={`relative h-2 ${terminado ? "opacity-40" : ""}`}>
          {/* La línea de fondo, continua hasta la solicitada y discontinua
              después. Encima, el tramo en el que va el pedido HOY, del color de
              la escalada (solo ese: los otros los recorre todo pedido que
              llega a tiempo). Cortes secos, no degradado: el pedido cambia de
              tramo un día concreto y verlo saltar ES el dato. */}
          {trazo(0, 100, "var(--border-strong)", "")}
          {actual && u.colorTramo && trazo(actual.desde, actual.hasta, u.colorTramo, "")}
          {/* La comprometida, debajo de las demás: si coincide con otra fecha
              no la tapa (el rótulo ya dice que son las dos). */}
          {[...hitos].sort((a, b) => Number(b.clave === "comprometida") - Number(a.clave === "comprometida")).map((h) =>
            h.clave === "comprometida" ? (
              // Cuadrado azul (rojo si ya pasó sin pasarlo a Producción): el
              // mismo color que su chip de siempre.
              <span
                key={h.clave}
                className="absolute top-0 size-2 -translate-x-1/2 rounded-[2px] ring-[1.5px] ring-surface"
                style={{ left: `${h.pct}%`, background: terminado ? "var(--progress-pending)" : colorComprometida }}
              />
            ) : h.clave === "solicitada" ? (
              <span
                key={h.clave}
                className="absolute top-0 size-2 -translate-x-1/2 rotate-45 ring-[1.5px] ring-surface"
                style={{
                  left: `${h.pct}%`,
                  background: terminado ? "var(--progress-pending)" : colorSolic,
                }}
              />
            ) : (
              <span
                key={h.clave}
                className="absolute top-0 size-2 -translate-x-1/2 rounded-full bg-progress-pending"
                style={{ left: `${h.pct}%`, background: h.referencia && !terminado ? color : undefined }}
              />
            ),
          )}
          {/* Hoy: el único que se mueve. Una raya y no un punto, para que no
              tape el hito con el que coincide ni parta el tramo en dos. */}
          <span
            className="absolute -top-0.5 h-3 w-0.5 -translate-x-1/2 rounded-full ring-[1.5px] ring-surface"
            style={{
              left: posHoy,
              background: otYEntregaTarde ? TRAMO.fuera : "var(--hoy)",
              opacity: hoyFuera && !otYEntregaTarde ? 0.5 : 1,
            }}
          />
          {/* Zonas para el ratón, encima de todo y transparentes. Los puntos
              miden 8 px y la raya 2: apuntar a eso es de cirujano. La fila
              entera es un botón y estas celdas van sin eventos, así que cada
              zona los recupera solo para su globo y le pasa el clic a la fila
              (pulsar encima sigue abriendo el pedido). La de hoy va la última
              y es estrecha: si coincide con un hito, alrededor sigue saliendo
              el del hito. */}
          {agruparMismoDia(hitos).map((g) => (
            <span
              key={g.iso}
              aria-hidden
              className="pointer-events-auto absolute -top-1 h-4 w-4 -translate-x-1/2 cursor-pointer"
              style={{ left: `${g.pct}%` }}
              title={ayuda(g.hitos)}
              onClick={pasarClicAFila}
            />
          ))}
          <span
            aria-hidden
            className="pointer-events-auto absolute -top-1 h-4 w-1.5 -translate-x-1/2 cursor-pointer"
            style={{ left: posHoy }}
            title={ayudaHoy(hoy, u, diasParaEntrega)}
            onClick={pasarClicAFila}
          />
        </div>
      </div>


      {/* Cuánto se ha pasado OT de SU fecha. El número no cabe en la línea, así
          que se dice aparte, en un hueco que se reserva siempre. Morado cuando
          además la entrega al cliente ya pasó. Sin fecha de planteo no hay
          retraso que anunciar, y en un pedido terminado tampoco (30/11/2026:
          salía en gris). */}
      <div className="flex shrink-0 justify-end" style={{ width: CHIP_TARDE_PX }}>
        {diasTarde > 0 && !sinPlanificar && !terminado && (
          <span
            className="pointer-events-auto cursor-pointer rounded px-1 py-px text-[10px] font-bold leading-none"
            onClick={pasarClicAFila}
            // El texto va del color del FONDO de la app, no blanco fijo: sobre
            // el ámbar claro del tema oscuro, un "+3d" en blanco se leía a 2:1.
            style={{ background: vencido ? TRAMO.fuera : TRAMO.trabajo, color: "var(--surface)" }}
            title={
              vencido
                ? `${diasTarde} días pasada la planificada — y la entrega solicitada era hace ${-diasParaEntrega}`
                : `${diasTarde} días pasada la fecha planificada para plantearlo`
            }
          >
            +{diasTarde}d
          </span>
        )}
      </div>
    </div>
  );
}

/** Ancho que pide una línea de una celda: lo que miden sus piezas enteras
 *  (un texto recortado con «…» cuenta entero, `scrollWidth`) más los huecos. */
function anchoNatural(linea: HTMLElement): number {
  const hijos = [...linea.children] as HTMLElement[];
  if (!hijos.length) return 0;
  const hueco = parseFloat(getComputedStyle(linea).columnGap) || 0;
  return hijos.reduce((suma, h) => suma + h.scrollWidth, 0) + hueco * (hijos.length - 1);
}

/** Suelo y tope de cada columna ajustable, en px. Por debajo del suelo la
 *  fila se apretaría; por encima del tope, un nombre larguísimo se recorta. */
const COLUMNAS_AJUSTABLES: Record<string, [number, number]> = {
  ident: [240, 480],
  quien: [150, 256],
};

/** Las columnas de identidad y «Quién» miden lo que pide su fila más larga.
 *  Cada fila es su propia rejilla, así que el ancho común viaja en variables
 *  CSS (`--col-ident`, `--col-quien`) del contenedor. */
function ajustarColumnas(contenedor: HTMLElement) {
  for (const [col, [suelo, tope]] of Object.entries(COLUMNAS_AJUSTABLES)) {
    let max = 0;
    contenedor.querySelectorAll<HTMLElement>(`[data-col="${col}"] [data-linea]`).forEach((l) => {
      max = Math.max(max, anchoNatural(l));
    });
    const nombre = `--col-${col}`;
    const valor = max > 0 ? `${Math.ceil(Math.min(tope, Math.max(suelo, max)))}px` : "";
    if (contenedor.style.getPropertyValue(nombre) !== valor) {
      if (valor) contenedor.style.setProperty(nombre, valor);
      else contenedor.style.removeProperty(nombre);
    }
  }
}

// ─── Orden ───────────────────────────────────────────────────────────────────
// El criterio lo elige la barra de filtros y llega por props (ver `orden` en
// lib/filtros.ts). Estuvo un tiempo en las cabeceras de la tabla, pulsando la
// columna que se mira; se quitó porque tres de las cuatro columnas son celdas
// fundidas y hacía falta meter dos rótulos pulsables dentro de cada una, con su
// flecha y su hueco: la cabecera acababa contando más que una fila.
//
// La Lista recibe los pedidos SIN ordenar y ordena aquí: el criterio es de la
// barra, la comparación es suya.

/** Nombre del PRIMER autor del pedido, el mismo que sale en el primer avatar de
 *  la columna. Un pedido repartido entre dos personas se ordena por la que se
 *  ve a la izquierda y no por una escondida detrás; `null` = ninguna de sus OF
 *  tiene autor todavía. Si el operario ya no está en la plantilla se cae al id,
 *  que al menos es estable y no manda la fila a un sitio distinto cada vez. */
function nombrePrimerAutor(p: Pedido, nombres: Map<string, string>): string | null {
  for (const of of p.ofs) {
    if (of.autorId) return nombres.get(of.autorId) ?? of.autorId;
  }
  return null;
}

/** Compara dos pedidos por la columna elegida.
 *
 *  El signo de la dirección se aplica DENTRO y no envolviendo el resultado,
 *  porque hay dos cosas que no se invierten con el resto:
 *    · Los pedidos sin autor se quedan al final en las dos direcciones. Son
 *      los recién llegados de Producción y hay muchos: subirlos al principio al
 *      pulsar por segunda vez llenaría la primera pantalla de guiones.
 *    · El desempate por código va siempre de la A a la Z, para que dos pedidos
 *      planificados el mismo día (que son la mayoría) no se cambien de sitio
 *      entre sí cada vez que se reordena por otra columna y se vuelve. */
function comparar(orden: OrdenLista, desc: boolean, nombres: Map<string, string>) {
  const signo = desc ? -1 : 1;
  return (a: Pedido, b: Pedido): number => {
    let d = 0;
    switch (orden) {
      case "codigo":
        d = a.codigo.localeCompare(b.codigo, "es");
        break;
      case "cliente":
        d = a.cliente.localeCompare(b.cliente, "es");
        break;
      case "autor": {
        const na = nombrePrimerAutor(a, nombres);
        const nb = nombrePrimerAutor(b, nombres);
        if (na === null || nb === null) {
          if (na !== nb) return na === null ? 1 : -1;
          break; // los dos sin autor: que decida el desempate
        }
        d = na.localeCompare(nb, "es");
        break;
      }
      case "fase":
        // Por el orden natural del tablero (sin empezar → listo para pasar), no
        // por la etiqueta: alfabéticamente "Esperando revisión" iría antes que
        // "Planteando", y eso no dice nada de cómo avanza el trabajo.
        d =
          FASES.findIndex((f) => f.id === faseDePedido(a)) -
          FASES.findIndex((f) => f.id === faseDePedido(b));
        break;
      case "planificacion":
        // Por la fecha de REFERENCIA de cada pedido, que en los que no tienen
        // planificación es la entrega (`fechaPlanificacion` ya trae ese valor).
        // Sin privilegios para esos: llegué a ponerlos delante de todo, pero
        // eso colaba un pedido con la entrega a tres meses por encima de uno
        // urgente. Lo que tienen de particular se ve en la línea, que no pinta
        // hito de planificación, no colándose en la primera pantalla.
        //
        // Antes que la fecha, la PRIORIDAD (20/10/2026): primero los urgentes
        // y, dentro de cada prioridad, por fecha. Va fuera del signo: dar la
        // vuelta a la fecha no manda los urgentes al final.
        if (a.prioridad !== b.prioridad) return b.prioridad - a.prioridad;
        // ISO yyyy-mm-dd: comparar el texto ya es comparar la fecha.
        d = a.fechaPlanificacion.localeCompare(b.fechaPlanificacion);
        break;
    }
    return d !== 0 ? d * signo : a.codigo.localeCompare(b.codigo, "es");
  };
}

export function ListaView({
  pedidos,
  operarios,
  onOpen,
  orden,
  ordenDesc,
  hayFiltrosActivos = false,
  sinMaterial = false,
  fase,
  conNombres = false,
  rotulo,
  sinCabecera = false,
  compacta = false,
  extraDetalle,
}: {
  /** Lo que va al final del desplegable de cada pedido (los documentos de RPS
   *  en «En curso»). */
  extraDetalle?: (p: Pedido) => ReactNode;
  /** Una línea por pedido (ver `COLUMNAS_COMPACTAS`). Sin material. */
  compacta?: boolean;
  /** El nombre del grupo encima de la lista (la consulta «En curso», agrupada
   *  por cómo va cada pedido). Ver `BloqueLista`. */
  rotulo?: { texto: string; color?: string; sufijo?: ReactNode };
  /** Sin los rótulos de columna: cuando van varias listas seguidas, solo la
   *  primera los lleva. */
  sinCabecera?: boolean;
  /** En el desplegable, autor y revisor por su nombre y no con avatar (la
   *  consulta sin sesión). */
  conNombres?: boolean;
  /** La fase del pedido en una palabra, junto al código (la consulta «En
   *  curso»). Con ella, el «Listo para Producción» del final sobra: ya lo dice. */
  fase?: (p: Pedido) => FaseFila | null;
  /** Sin la columna de material (la consulta sin login no lo enseña). */
  sinMaterial?: boolean;
  /** SIN ordenar: el orden lo pone esta vista, ver "Orden por cabecera". */
  pedidos: Pedido[];
  operarios: Operario[];
  /** Sin ella el código del pedido no se pulsa (la consulta «En curso»). */
  onOpen?: (p: Pedido) => void;
  /** ¿Hay algún filtro puesto en la barra? Solo cambia lo que dice la lista
   *  vacía, y la diferencia importa: "no queda trabajo pendiente" y "lo hay,
   *  pero lo estás tapando con un filtro" se arreglan de formas distintas. */
  hayFiltrosActivos?: boolean;
  /** Criterio y sentido del orden. Vienen de la barra de filtros: es un ajuste
   *  de la vista, como los filtros, y viaja con ellos en la URL. */
  orden: OrdenLista;
  ordenDesc: boolean;
}) {
  const hoy = hoyISO();
  const columnas = compacta ? COLUMNAS_COMPACTAS : sinMaterial ? COLUMNAS_SIN_MATERIAL : COLUMNAS_LISTA;
  const columnaMaterial = sinMaterial ? "hidden" : SOLO_ANCHO;
  const { abierto, alternar } = useAcordeon();
  const contenedor = useRef<HTMLDivElement>(null);
  // Las columnas se juntan hasta lo que pide la fila más larga (Iván,
  // 30/11/2026): sin ajuste, un pedido corto dejaba un hueco entre el
  // cliente y «Quién». Sin dependencias a propósito: se mide tras cada
  // pintado, y solo se escribe si cambia (ver `ajustarColumnas`).
  useLayoutEffect(() => {
    if (contenedor.current && !compacta) ajustarColumnas(contenedor.current);
  });

  const nombrePorId = useMemo(() => {
    const m = new Map(operarios.map((o) => [o.id, o.nombre]));
    return (id: string) => m.get(id) ?? id;
  }, [operarios]);

  const ordenados = useMemo(() => {
    const nombres = new Map(operarios.map((o) => [o.id, o.nombre]));
    return [...pedidos].sort(comparar(orden, ordenDesc, nombres));
  }, [pedidos, operarios, orden, ordenDesc]);

  const cabecera = compacta ? (
    <>
      <span />
      <span>Pedido</span>
      <span>Cliente</span>
      <span>Familia</span>
      <span>Quién</span>
      <span className="text-right">Planificada</span>
    </>
  ) : (
    <>
      <span />
      <span>Pedido · cliente</span>
      <span className="pl-3">{fase ? "Quién" : "Quién · estado"}</span>
      <span className={`pl-3 ${columnaMaterial}`}>Material</span>
      <span className="pl-3">
        <span className="block">Recorrido</span>
        <LeyendaRecorrido />
      </span>
    </>
  );

  if (ordenados.length === 0) {
    return (
      <div className="grid min-h-40 place-items-center rounded-xl border border-dashed border-border px-6 py-12 text-center">
        <div>
          <p className="text-sm font-semibold text-text">
            {hayFiltrosActivos ? "Ningún pedido pasa los filtros" : "No hay trabajo pendiente"}
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-text-muted">
            {hayFiltrosActivos
              ? "Hay pedidos en la lista, pero los filtros de arriba los dejan todos fuera. Quita alguno para volver a verlos."
              : "Aquí sale lo que aún no ha pasado a Producción. Los pedidos nuevos aparecerán en cuanto Producción los planifique para Oficina Técnica."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div ref={contenedor} className="overflow-x-auto">
      <BloqueLista columnas={columnas} cabecera={sinCabecera ? undefined : cabecera} rotulo={rotulo} desbordaHorizontal sinCaja>
        {ordenados.map((p) => {
          // Terminado = la planificación vencida ya no es un problema
          // pendiente. Misma regla que `estaAtrasado`, que también los excluye.
          const hecho = estaFinalizado(p);
          const fichando = p.ofs.find((o) => o.fichandoRol)?.fichandoRol ?? null;
          // Una sola vez por fila: la columna de estado pinta los tramos y la
          // celda de identidad pinta "Listo para Producción" cuando toca (ver
          // el comentario junto a ese texto, más abajo).
          const { tramos, listoParaPasar } = estadoDePedido(p, nombrePorId);
          const faseFila = compacta ? null : (fase?.(p) ?? null);
          return (
            <FilaDesplegable
              key={p.id}
              columnas={columnas}
              abierta={abierto === p.id}
              onAlternar={() => alternar(p.id)}
              etiqueta={p.codigo}
              idDetalle={`detalle-${p.id}`}
              tarjeta
              realce
              urgente={p.prioridad === 3}
              fichando={fichando}
              celdas={compacta ? (
                <CeldasCompactas p={p} hoy={hoy} tramos={tramos} fase={fase?.(p) ?? null} onOpen={onOpen} />
              ) : (
                <>
                  {/* ─── La celda de identidad ───────────────────────────
                      Arriba QUÉ pedido es y de qué va; abajo, de quién es. */}
                  <div data-col="ident" className="pointer-events-none min-w-0 space-y-1">
                    {/* Huecos FIJOS (30/11/2026): código, fase, nº de OF y
                        familias caen en la misma columna en todas las filas.
                        Con la fase de ancho variable, lo de detrás bailaba. */}
                    <div data-linea="" className="flex min-w-0 items-center gap-x-2">
                      {/* El código SÍ se pulsa: sale del `pointer-events-none`. */}
                      <span className="pointer-events-auto shrink-0">
                        {onOpen ? (
                          <PedidoCodigo codigo={p.codigo} onAbrir={() => onOpen(p)} />
                        ) : (
                          <span className="font-mono text-sm font-semibold text-text">{p.codigo}</span>
                        )}
                      </span>
                      {faseFila && (
                        <span className="flex w-[7.5rem] shrink-0">
                          <ChipFase {...faseFila} />
                        </span>
                      )}
                      <span
                        className={`w-9 shrink-0 text-right text-[11px] tabular-nums ${
                          p.ofs.length > 1 ? "font-semibold text-text" : "text-text-muted"
                        }`}
                        title={`${p.ofs.length} orden${p.ofs.length === 1 ? "" : "es"} de fabricación`}
                      >
                        {p.ofs.length} OF
                      </span>
                      {/* Las familias en icono, con su nombre al pasar el
                          ratón, como en el tablero: las pastillas con texto
                          eran otra fila de manchas de color. */}
                      <span className="flex min-w-0 items-center gap-1.5">
                        {familiasDe(p).map((f) => (
                          <span key={f} title={familiaMeta(f).label} className="pointer-events-auto flex">
                            <FamiliaIcon familia={f} className="size-4" />
                          </span>
                        ))}
                      </span>
                      {/* Sin fase (otras listas): «Listo para Producción» al
                          final de la línea, como siempre (ver `EtiquetaListo`). */}
                      {listoParaPasar && !fase && <EtiquetaListo />}
                    </div>
                    {/* El cliente es lo que se busca con los ojos: a 13 px y
                        en una línea. La obra, detrás y apagada. */}
                    <div data-linea="" className="flex min-w-0 items-center gap-x-2 leading-5">
                      <span
                        className="min-w-0 truncate text-[13px] font-medium text-text"
                        title={p.negocio ? `Cliente ${p.cliente} · Negocio ${p.negocio}` : `Cliente ${p.cliente}`}
                      >
                        {p.cliente}
                        {negocioAparte(p.cliente, p.negocio) && (
                          <span className="text-xs font-normal text-text-muted"> · {negocioAparte(p.cliente, p.negocio)}</span>
                        )}
                      </span>
                      {p.interno && (
                        <span
                          className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold uppercase text-text-muted ring-1 ring-border"
                          title="Proyecto interno: sin pedido de venta"
                        >
                          Interno
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="pointer-events-none flex min-w-0 flex-col justify-center self-stretch border-l border-border pl-3">
                    {fase ? <Quien tramos={tramos} turno={turnoDe(faseFila)} /> : <Estado tramos={tramos} />}
                  </div>
                  <div className={`pointer-events-none flex min-w-0 flex-col justify-center self-stretch border-l border-border pl-3 ${columnaMaterial}`}>
                    <MaterialCelda ofs={p.ofs} hoy={hoy} onClick={pasarClicAFila} />
                  </div>
                  {/* Las columnas de la derecha llevan una raya fina a su
                      izquierda (Iván, 30/11/2026): sin ella, el tiempo de
                      «Quién», el material y el plazo se leían como un solo
                      bloque. Del color del contorno de la tarjeta. */}
                  {/* Terminado: la urgencia pierde color y solo se atenúa el
                      dibujo. Las fechas históricas siguen siendo datos que
                      hay que poder leer. */}
                  <div className={`pointer-events-none flex min-w-0 flex-col justify-center self-stretch border-l border-border pl-3 ${hecho ? "grayscale" : ""}`}>
                    <Recorrido pedido={p} hoy={hoy} terminado={hecho} />
                  </div>
                </>
              )}
              detalle={
                <Detalle
                  p={p}
                  hoy={hoy}
                  operarios={operarios}
                  conNombres={conNombres}
                  // En compacto la fila no lleva el recorrido: va en el
                  // desplegable, a la derecha de piezas y tiempo (una línea
                  // menos, Iván 14/10/2026).
                  recorrido={compacta ? (
                    <div className={`ml-auto min-w-[280px] max-w-3xl flex-1 ${hecho ? "grayscale" : ""}`}>
                      <Recorrido pedido={p} hoy={hoy} terminado={hecho} />
                    </div>
                  ) : undefined}
                  extra={extraDetalle?.(p)}
                />
              }
            />
          );
        })}
      </BloqueLista>
    </div>
  );
}

/** Las celdas de una fila compacta (ver `COLUMNAS_COMPACTAS`). */
function CeldasCompactas({
  p,
  hoy,
  tramos,
  fase,
  onOpen,
}: {
  p: Pedido;
  hoy: string;
  tramos: TramoEstado[];
  fase: { texto: string; color: string; tinta: string } | null;
  onOpen?: (p: Pedido) => void;
}) {
  const familias = familiasDe(p);
  const linea = lineaTiempo(p, hoy);
  const { color, sinPlanificar, diasTarde } = urgenciaRecorrido(linea, p, hoy);
  const ref = linea.hitos.find((h) => h.referencia);
  const fecha = ref ? `${ref.iso.slice(8)}/${ref.iso.slice(5, 7)}` : "—";
  return (
    <>
      <div className="pointer-events-none flex min-w-0 items-center gap-1.5">
        <span
          className="h-3.5 w-1 shrink-0 rounded-full"
          style={{ background: PRIORIDAD[p.prioridad].color }}
          title={`Prioridad ${PRIORIDAD[p.prioridad].label}`}
        />
        <span className="pointer-events-auto">
          {onOpen ? (
            <PedidoCodigo codigo={p.codigo} onAbrir={() => onOpen(p)} />
          ) : (
            <span className="font-mono text-[13px] font-semibold text-text">{p.codigo}</span>
          )}
        </span>
        {p.ofs.length > 1 && (
          <span className="shrink-0 text-[11px] font-medium text-text-muted" title={`${p.ofs.length} órdenes de fabricación`}>
            {p.ofs.length} OF
          </span>
        )}
      </div>
      <span
        className="pointer-events-none flex min-w-0 items-center gap-2 text-[11px] text-text"
        title={p.negocio ? `Cliente ${p.cliente} · Negocio ${p.negocio}` : `Cliente ${p.cliente}`}
      >
        {/* El estado solo cuando dice algo que el grupo no dice («Sin asignar»,
            «Por revisar»…): el resto ya va en el rótulo de encima. */}
        {fase && <ChipFase {...fase} />}
        <span className="min-w-0 truncate">
          {p.cliente}
          {negocioAparte(p.cliente, p.negocio) && (
            <span className="text-text-muted"> · {negocioAparte(p.cliente, p.negocio)}</span>
          )}
        </span>
        <ChipComprometida pedido={p} className="shrink-0" />
        {p.situacion === "pendiente" && (
          <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold uppercase text-text-muted ring-1 ring-border" title="Producción todavía no lo ha pasado a Oficina Técnica">
            Sin procesar
          </span>
        )}
      </span>
      <span className="pointer-events-none flex min-w-0 items-center gap-1 overflow-hidden" title={familias.join(", ")}>
        {familias.slice(0, 1).map((f) => <FamiliaTag key={f} familia={f} />)}
        {familias.length > 1 && <span className="text-[10px] text-text-muted">+{familias.length - 1}</span>}
      </span>
      <div className="pointer-events-none min-w-0">
        <Quien tramos={tramos} />
      </div>
      <div
        className="pointer-events-none flex items-center justify-end gap-1.5 text-[11px] tabular-nums"
        title={sinPlanificar ? "Sin fecha de planificación: es la entrega solicitada" : "Fecha planificada para Oficina Técnica"}
      >
        <span className={sinPlanificar ? "text-text-muted" : "font-semibold"} style={color ? { color } : undefined}>
          {fecha}
        </span>
        {!sinPlanificar && diasTarde > 0 && (
          <span className="rounded px-1 text-[10px] font-bold" style={{ background: color ?? TRAMO.trabajo, color: "var(--surface)" }}>
            +{diasTarde}d
          </span>
        )}
      </div>
    </>
  );
}

/** Lo que se ve al desplegar una fila: lo que puede parar el trabajo, y una
 *  línea por OF. Es la respuesta a "¿puedo ponerme con esto?" sin tener que
 *  abrir el pedido.
 *
 *  AQUÍ HABÍA cuatro fechas (llegada, planificada, fabricación, solicitada), el
 *  reparto del tiempo en planteo y revisión, y la ciudad de entrega. Las cuatro
 *  fechas son EXACTAMENTE las de la línea de tiempo de la fila de arriba, a dos
 *  centímetros y a escala; los dos tiempos son los mismos que ya lleva la
 *  columna de estado, con el nombre de quien los echó al lado; y el destino no
 *  se mira nunca desde Oficina Técnica: el pedido no lo lleva nadie allí. Así
 *  que el desplegable repetía la fila y no añadía nada.
 *
 *  Lo que sí faltaba es lo que decide si se puede empezar: si hay material y si
 *  está reservado, si Compras espera algo (y si llega tarde), los avisos que
 *  Producción deja en la ruta, y cuánto se estimó frente a lo que lleva. Eso es
 *  lo que hay ahora. */
function Detalle({
  p,
  hoy,
  operarios,
  conNombres,
  recorrido,
  extra,
}: {
  p: Pedido;
  hoy: string;
  operarios: Operario[];
  conNombres: boolean;
  /** Al final del todo (ver `extraDetalle`). */
  extra?: ReactNode;
  /** La línea de tiempo, al final de la fila de datos (la lista compacta). */
  recorrido?: ReactNode;
}) {
  const llevado = p.ofs.reduce((n, of) => n + tiempoTotalOF(of), 0);
  const estimado = p.ofs.reduce((n, of) => n + of.tiempoEstimadoMin, 0);
  const material = resumenMaterial(p.ofs, hoy);
  const compras = material.compras;
  const avisos = [...new Set(p.ofs.flatMap((of) => of.avisos ?? []))];

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5">
        <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1.5 text-[11px]">
          <Dato label="Piezas">{piezasTotal(p)}</Dato>
          {/* Lo llevado CONTRA lo estimado, no cada uno por su lado: el número
              solo dice algo comparado con el otro. */}
          {estimado > 0 && (
            <Dato label="Tiempo">
              <span className={llevado > estimado ? "font-semibold text-text" : undefined}>
                {fmtMinEnteros(llevado)}
              </span>
              <span className="text-text-muted"> / est. {fmtMin(estimado)}</span>
            </Dato>
          )}
          {material.paso && (
            <Dato label="Material">
              <span className={MATERIAL[material.paso].clase}>
                {material.paso === "parcial"
                  ? `reservado ${material.cubiertas} de ${material.lineas}`
                  : MATERIAL[material.paso].texto}
              </span>
            </Dato>
          )}
          {compras.porLlegar > 0 && (
            <Dato label="Compras">
              <span className={compras.tarde > 0 ? "font-semibold text-error" : undefined}>
                {compras.porLlegar} por llegar
                {compras.tarde > 0 && ` · ${compras.tarde} con la fecha pasada`}
              </span>
            </Dato>
          )}
        </dl>
        {recorrido}
      </div>
      {/* Las "tareas-nota" que Producción deja en la ruta de la OF ("22/06
          VISITA MEDIR"). Se enseñan sin repetir: en un pedido de seis OF suele
          ser el mismo aviso seis veces. */}
      {avisos.length > 0 && (
        <ul className="space-y-0.5 recuadro rounded-lg px-2.5 py-1.5">
          {avisos.map((a) => (
            <li key={a} className="flex items-start gap-1.5 text-[11px] leading-5 text-indigo-800 dark:text-indigo-200">
              <IconoAviso className="mt-1 size-3.5" />
              <span>{a}</span>
            </li>
          ))}
        </ul>
      )}
      {p.comentarioVenta && <ComentarioComercial texto={p.comentarioVenta} />}
      <ul className="space-y-1.5">
        {p.ofs.map((of) => (
          <FilaOF key={of.id} of={of} operarios={operarios} hoy={hoy} conNombres={conNombres} />
        ))}
      </ul>
      {extra}
    </div>
  );
}

/** Cómo se dice en el desplegable el paso al que ha llegado el material (ver
 *  `resumenMaterial`). La celda de la fila es `MaterialCelda`. */
const MATERIAL: Record<NonNullable<ResumenMaterial["paso"]>, { texto: string; clase: string }> = {
  asignado: { texto: "asignado, sin reservar", clase: "text-text" },
  parcial: { texto: "reservado a medias", clase: "font-semibold text-amber-800 dark:text-amber-300" },
  reservado: { texto: "reservado", clase: "text-teal-700 dark:text-teal-300" },
};

function Dato({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="font-semibold uppercase tracking-wide text-text-muted">{label}</dt>
      <dd className="text-text">{children}</dd>
    </div>
  );
}

/** Quién lleva el pedido y por dónde va, en una frase.
 *
 *  Sustituye a tres columnas —avatares de autor y revisor, fase y minutos— que
 *  contaban a trozos algo que en el taller se dice de corrido: "lo planteó
 *  Iván, 25 minutos, y lo tiene Tamara para revisar". Los tramos los arma
 *  `estadoDePedido`, que está probado aparte; aquí solo se pintan.
 *
 *  YA NO PINTA "Listo para Producción": ese texto solo salía cuando no
 *  quedaban tramos que contar, y era el único motivo por el que un pedido
 *  terminado gastaba tres renglones en esta columna —dos de gente y uno de
 *  cierre— frente a los dos de la celda de identidad. Ahora vive arriba, junto
 *  al código (ver `EtiquetaListo`), y esta columna se queda solo con los
 *  tramos: como mucho dos renglones, uno por rol. */
function Estado({ tramos }: { tramos: TramoEstado[] }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5 text-[11px] leading-4">
      {/* Por posición y no por rol: de revisión puede haber una línea por
          revisor. El `title` dice de qué OF habla cada una. */}
      {tramos.map((t, i) => (
        <span key={i} title={t.detalle} className="flex flex-wrap items-baseline gap-x-1.5">
          {/* Con NOMBRE y no con avatar: dos iniciales en un círculo obligan a
              descifrar quién es, y la frase que se dice en el taller lleva el
              nombre — "eso lo tiene Jaime sin empezar". Los avatares valen en
              el tablero, donde cada zona ya tiene cara y color; aquí no. */}
          {t.quien.length > 0 && (
            <>
              <span className="min-w-0 font-medium text-text">{t.quien.join(", ")}</span>
              <span aria-hidden="true" className="text-text-muted">
                ·
              </span>
            </>
          )}
          {/* Solo el texto en el color de su rol —plantear esmeralda, revisar
              violeta, los de toda la app—, sin recuadro. Con fondo tintado, 40
              filas seguidas eran 40 pastillas de color compitiendo entre ellas
              y con el resto de la fila.
              Cuando lo que dice es que FALTA alguien va apagado: "Sin asignar"
              en el mismo verde que "Planteado" hacía que un pedido sin tocar
              pareciera terminado. */}
          <span
            className={`font-semibold ${
              t.pendienteDeAlguien || t.hecho ? "text-text-muted" : ROL[t.rol].texto
            }`}
          >
            {t.verbo}
          </span>
          <TiempoTramo t={t} />
        </span>
      ))}
    </span>
  );
}


/** Cuánto lleva una persona en el pedido: sus minutos ENTEROS, con el punto
 *  que late si está fichando (los minutos ya se mueven solos, ver
 *  lib/tiempo-vivo.ts). El reloj al segundo va en la línea de la OF que se
 *  ficha, que es su misma cuenta: aquí, en vez del total del pedido, al
 *  empezar a fichar parecía que el tiempo bajaba. La fila llegó a decir lo
 *  mismo cuatro veces —«Alberto 2:00:15» junto al código, «1h 59m 32s»
 *  aquí, en el detalle y en la OF— sin coincidir nunca (Iván, 16/10/2026). */
function TiempoTramo({ t }: { t: TramoEstado }) {
  return (
    <>
      {t.enMarcha && <LiveDot rol={t.rol} />}
      {t.minutos > 0 && <span className="tabular-nums text-text-muted">{fmtMinEnteros(t.minutos)}</span>}
    </>
  );
}

/** La columna con la fase ya puesta junto al código: solo QUIÉN y cuánto,
 *  sin la palabra de estado, que repetía la fase (Iván, 13/10/2026). El nombre
 *  en el color de su rol; el verbo, en el `title` por si se quiere el detalle.
 *  Sin nadie: un guion para el autor, y «sin revisor» si ya toca revisar. */
function Quien({ tramos, turno }: { tramos: TramoEstado[]; turno?: Rol | null }) {
  return (
    <span data-col="quien" className="flex min-w-0 flex-col gap-0.5 text-xs leading-4">
      {tramos.map((t, i) => {
        // En color solo quien tiene la pelota (30/11/2026): con el autor en
        // verde en todas las filas —también cuando ya le tocaba al revisor o
        // el pedido estaba listo—, el verde dejaba de decir nada.
        // `turno` undefined = sin fase conocida: como antes.
        const leToca = !t.hecho && (turno === undefined || turno === t.rol);
        return (
          <span key={i} data-linea="" title={[t.verbo, t.detalle].filter(Boolean).join(" · ")} className="flex min-w-0 items-baseline gap-x-1.5">
            {t.quien.length > 0 ? (
              <span className={`min-w-0 truncate ${leToca ? `font-semibold ${ROL[t.rol].texto}` : "font-medium text-text-muted"}`}>
                {t.quien.join(", ")}
              </span>
            ) : (
              <span className="text-text-muted">{t.rol === "revisar" ? "sin revisor" : "—"}</span>
            )}
            {/* El tiempo a la derecha, en columna: se compara de un vistazo. */}
            <span className="ml-auto flex shrink-0 items-baseline gap-1">
              <TiempoTramo t={t} />
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** A quién le toca mover, según la fase: plantear (o corregir) es del autor;
 *  esperar revisión, del revisor; listo o detenido, de nadie. */
function turnoDe(f: FaseFila | null): Rol | null | undefined {
  if (!f?.clave) return undefined;
  if (f.clave === "esperandoRevision") return "revisar";
  if (f.clave === "listoParaPasar" || f.clave === "parado") return null;
  return "plantear";
}

/** La fase de una fila tal como llega de `faseEnUnaPalabra`. */
type FaseFila = { texto: string; color: string; tinta: string; clave?: Fase };

/** "Listo para Producción": todas las OF que cuentan están aprobadas y solo
 *  falta la acción de pasarlo. Antes vivía al final de la columna de estado, y
 *  el comentario que llevaba explicaba por qué SIN fondo: ahí abajo los
 *  verbos de los tramos ("Planteando", "Revisado"…) tampoco llevan pastilla, y
 *  una suelta habría destacado más que el trabajo que sí queda por hacer.
 *
 *  Aquí arriba el argumento se invierte. Esta línea ya no es una columna de
 *  texto corrido: es donde viven la barra de prioridad, el código, el nº de
 *  OF y las FAMILIAS, que sí son chips de color (`FamiliaTag`). Sin fondo,
 *  "Listo para Producción" se perdería entre ellas justo cuando es un pedido
 *  entero —no una OF— el que ha terminado, que es la única vez que sale. Con
 *  el mismo dibujo de pastilla que ya usan "Detenida" o "Taller" más abajo en
 *  el detalle, y el cian de `aprobada`, el mismo de toda la app. */
function EtiquetaListo() {
  return (
    <span
      className={`rounded bg-cyan-600/12 px-1.5 py-0.5 text-[10px] font-bold uppercase dark:bg-cyan-400/15 ${ESTADO.aprobada.texto}`}
      title="Todas sus OF están aprobadas: solo falta pasarlo a Producción."
    >
      Listo para Producción
    </span>
  );
}

/** El comentario del comercial en la fila desplegada, plegado a una línea
 *  como en la ficha (ComentarioPedido): casi siempre es el mismo texto legal
 *  de TGM y, entero, ocupaba dos líneas de 1.500 px en cada pedido abierto. */
function ComentarioComercial({ texto }: { texto: string }) {
  const [abierto, setAbierto] = useState(false);
  const largo = texto.length > 140 || texto.includes("\n");
  return (
    // Hundido, como los avisos de Producción de encima: los dos son texto que
    // se lee y no se pulsa. En blanco y con borde parecía una tarjeta más, al
    // lado de las de las OF (Iván, 16/10/2026).
    <div className="recuadro rounded-lg px-2.5 py-1.5 text-[11px] leading-5 text-text">
      <p className={abierto || !largo ? "whitespace-pre-line" : "line-clamp-1"}>
        <span className="font-semibold text-text-muted">Comercial: </span>
        {texto}
      </p>
      {largo && (
        <button
          type="button"
          onClick={() => setAbierto((v) => !v)}
          aria-expanded={abierto}
          className="text-[11px] font-semibold text-brand-800 hover:underline dark:text-brand-300"
        >
          {abierto ? "Ver menos" : "Ver más"}
        </button>
      )}
    </div>
  );
}

/** La fase en una palabra, con su color de siempre (el de las columnas del
 *  panel) sobre fondo suave. */
function ChipFase({ texto, color }: { texto: string; color: string; tinta?: string }) {
  // Píldora neutra con el punto de color, como la de la ficha de la OF y
  // Rectificados (30/11/2026): con el fondo tintado competía con las familias
  // y con el resto de colores de la fila.
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-[var(--hero-relleno)] px-2 py-0.5 text-[10px] font-semibold leading-3 text-text ring-1 ring-border">
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ background: color }} />
      <span className="truncate">{texto}</span>
    </span>
  );
}
