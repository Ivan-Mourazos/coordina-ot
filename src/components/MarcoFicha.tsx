"use client";

import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { GrupoAcordeon } from "./Acordeon";
import { AvisosEnUnaLinea, TextoEnUnaLinea } from "./PanelAlPasar";
import type { Prioridad } from "@/lib/types";
import { PRIORIDAD } from "@/lib/estado";
import { FamiliaIcon, FamiliaTag } from "./FamiliaTag";
import { familiaMeta } from "@/lib/familia";
import { negocioAparte } from "@/lib/negocio";

// ─── El marco de las dos fichas del pedido ───────────────────────────────────
// La de Pendientes (Drawer) y la del Historial (HistorialDrawer) enseñan el
// mismo pedido: el parte a la izquierda y un panel a la derecha con cabecera,
// cuerpo que desplaza y, en Pendientes, un pie. Cada una llevaba su copia del
// marco, y las copias se habían ido separando: la cabecera, los datos del
// pedido, el comentario de venta y la ✕ se pintaban casi igual, pero no igual.
//
// Aquí solo está el MARCO. Lo que cada ficha hace —fichar, revisar y pasar en
// una; consultar el trabajo cerrado en la otra— sigue en su componente.
//
// Las clases `pedido-panel` y `pedido-contenido` las usa globals.css para
// compactar la ficha en pantallas de poca altura (720p): no cambiarlas de sitio.

export function MarcoFicha({
  etiqueta,
  onCerrar,
  visor,
  cabecera,
  pie,
  encima,
  children,
}: {
  /** Nombre del diálogo para el lector de pantalla. */
  etiqueta: string;
  onCerrar: () => void;
  /** Lo que se ve a la izquierda: el parte o el aviso de que no está. */
  visor: ReactNode;
  /** El Historial deja aire alrededor del parte y lo amplía aparte; en
   *  Pendientes ocupa todo el hueco. */
  cabecera: ReactNode;
  pie?: ReactNode;
  /** Lo que se abre por encima de la ficha (el parte ampliado, confirmar). */
  encima?: ReactNode;
  children: ReactNode;
}) {
  // ─── <dialog> modal nativo (17/11/2026) ────────────────────────────────────
  // Antes, un `div` con `role="dialog"` y tres ganchos: `useCapaEscape` (la
  // pila de Escape), `useFocoModal` (trampa de foco) y `useScrollBloqueado`
  // (el `overflow` del `body`). Ahora lo hace el navegador:
  //
  //  · la página de detrás queda inerte (ni clic ni Tab) y, al cerrar, el foco
  //    vuelve a la tarjeta o la fila que abrió la ficha;
  //  · Escape cierra solo la capa de arriba: un Select, un menú o una
  //    confirmación abiertos dentro se van ellos primero. Lo que se escribe
  //    (motivo, nota) se queda su Escape con `preventDefault`;
  //  · el telón no deja pasar la rueda a la lista de detrás
  //    (`overscroll-behavior`, en globals.css).
  //
  // El cuadro ocupa la pantalla entera y el telón sigue siendo el `div` de
  // dentro: el `::backdrop` queda transparente. Por eso NO lleva
  // `closedby="any"`: el clic fuera nunca caería fuera del cuadro; el telón y
  // el hueco del parte cierran a mano.
  //
  // Cerrar pasa SIEMPRE por `close()`: quitar el cuadro del DOM a secas no
  // devuelve el foco. El aviso al padre sale del evento `close`. Y si es el
  // padre quien la quita (pasar o devolver el pedido), la limpieza de abajo
  // cierra antes de que React borre el nodo, con el aviso ya desenganchado.
  const ref = useRef<HTMLDialogElement>(null);
  const botonCerrar = useRef<HTMLButtonElement>(null);
  const alCerrar = useEffectEvent(onCerrar);
  useLayoutEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (!dlg.open) dlg.showModal();
    // A la ✕, la salida, como antes. Sin esto el navegador elige el primer
    // control, que es del parte.
    botonCerrar.current?.focus();
    // El evento `close` llega en una tarea aparte. En desarrollo React monta,
    // limpia y vuelve a montar: el `close()` de la limpieza avisaría con el
    // cuadro ya reabierto y la ficha se cerraba sola. Solo cuenta si sigue
    // cerrado.
    const h = () => {
      if (!dlg.open) alCerrar();
    };
    dlg.addEventListener("close", h);
    return () => {
      dlg.removeEventListener("close", h);
      if (dlg.open) dlg.close();
    };
  }, []);
  const cerrar = () => ref.current?.close();

  return (
    <dialog
      ref={ref}
      aria-label={etiqueta}
      className="marco-ficha m-0 size-full max-h-none max-w-none overflow-hidden border-0 bg-transparent p-0 text-text outline-none backdrop:bg-transparent"
    >
      <div className="telon-ficha overlay-in absolute inset-0" onClick={cerrar} />

      {/* Las DOS piezas flotan sobre el telón y miden lo mismo: arrancan y
          acaban a la misma altura, con el mismo aire alrededor.

          Antes el parte llevaba su margen y el panel iba pegado a los tres
          bordes: dos hermanos con reglas distintas, y se notaba justo en la
          línea de arriba, donde uno empezaba 16 px más abajo que el otro.

          El hueco del parte acaba donde empieza el panel: su ancho más su
          margen (`right-4`), y su propio `px-4` deja la calle entre los dos.

          El ancho va en PÍXELES y no en rem: el tamaño base baja con el alto de
          la pantalla (ver globals.css), y en rem la ficha se estrechaba justo
          en los monitores pequeños, de 512 a 448 px. En pantalla baja gana
          48 px y los cede el parte: a 1362 de ancho sobraba hoja y faltaba
          ficha. */}
      <div
        // Sin margen ARRIBA NI ABAJO: lo pone el propio visor (16 px, el mismo
        // que el panel de la derecha), así la hoja arranca y acaba a la misma
        // altura que el panel. Con el de aquí más el del visor, la hoja quedaba
        // 24 px más baja arriba y 64 px más corta abajo.
        className="overlay-in absolute inset-y-0 left-0 right-[calc(clamp(512px,34vw,680px)+1rem)] flex flex-col px-4 bajo:right-[calc(560px+1rem)]"
        onClick={cerrar}
      >
        <div className="min-h-0 flex-1" onClick={(e) => e.stopPropagation()}>
          {visor}
        </div>
      </div>

      {/* Un tercio de la pantalla, entre 512 y 680 px (Iván, 28/10/2026): en
          1920 son ~650 y caben Autor y Revisor en la línea de cada tarea. El
          parte de la izquierda no pierde tamaño, lo limita la altura. En
          pantalla baja, 560 fijos como antes. */}
      <aside className="pedido-panel glass-panel-strong drawer-in absolute inset-y-4 right-4 flex w-full max-w-[clamp(512px,34vw,680px)] flex-col rounded-xl bajo:max-w-[560px]">
        {/* Sin raya entre cabecera, cuerpo y pie: igual que en el tablero, lo
            que separa son los bloques con relieve, no líneas de 1 px. */}
        {/* La X va en su esquina, FUERA de la fila: como columna propia, todo
            lo de la cabecera acababa 44 px antes que los bloques de abajo, y el
            botón de Plantear o Revisar se veía metido hacia dentro (Iván,
            27/10/2026). Solo el código y el cliente le dejan sitio (pr-10 en
            CabeceraFicha). */}
        <header className="relative flex items-start gap-3 p-4 pb-1 bajo:px-3 bajo:pt-2 bajo:pb-1">
          {cabecera}
          <button
            ref={botonCerrar}
            type="button"
            onClick={cerrar}
            aria-label="Cerrar"
            title="Cerrar · Esc"
            className="absolute top-4 right-4 grid size-8 place-items-center rounded-lg text-text-muted hover:bg-[var(--glass-highlight)] hover:text-text bajo:top-2 bajo:right-3"
          >
            ✕
          </button>
        </header>

        <div className="pedido-contenido scroll-thin min-h-0 flex-1 overflow-y-auto p-4 pt-1.5 pr-1.5 [scrollbar-gutter:stable] bajo:pl-3 bajo:pr-0.5 bajo:pt-2">
          <GrupoAcordeon tipo="bloques">
            <GrupoAcordeon tipo="descripciones">{children}</GrupoAcordeon>
          </GrupoAcordeon>
        </div>

        {pie && (
          <footer className="p-3 pt-0 text-[11px] leading-snug text-text-muted">
            {pie}
          </footer>
        )}
      </aside>

      {encima}
    </dialog>
  );
}

/** La urgencia, el cliente y las familias, a la derecha del código (Iván,
 *  01/12/2026). Si no cabe todo, primero las familias se quedan en su icono y,
 *  si aún falta, «P3 Prioritario» en «P3»: el sitio es para el cliente. Se mide con
 *  copias que no se ven: medir lo pintado dependería de lo recién decidido. */
function IdentidadFicha({
  cliente,
  negocio,
  familias,
  prioridad,
}: {
  cliente: string;
  negocio: string | null;
  familias: readonly string[];
  prioridad?: Prioridad;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const entera = useRef<HTMLDivElement>(null);
  const conIconos = useRef<HTMLDivElement>(null);
  /** 0: todo; 1: familias en icono; 2: además, «P3» a secas. */
  const [nivel, setNivel] = useState<0 | 1 | 2>(0);
  useLayoutEffect(() => {
    const c = caja.current;
    const a = entera.current;
    const b = conIconos.current;
    if (!c || !a || !b) return;
    const medir = () => setNivel(a.offsetWidth <= c.clientWidth ? 0 : b.offsetWidth <= c.clientWidth ? 1 : 2);
    medir();
    const observador = new ResizeObserver(medir);
    for (const el of [c, a, b]) observador.observe(el);
    return () => observador.disconnect();
  }, []);
  // Solo la urgente, como en la bandeja: la normal salía en todos los pedidos
  // y dejaba de destacar justo cuando corría prisa.
  const urgencia = (corta: boolean) =>
    prioridad === 3 && (
      <span
        className="shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-bold"
        style={{ background: PRIORIDAD[prioridad].color, color: PRIORIDAD[prioridad].tinta }}
        title={`Prioridad: ${PRIORIDAD[prioridad].label}`}
      >
        P{prioridad}
        {corta ? <span className="sr-only"> {PRIORIDAD[prioridad].label}</span> : ` ${PRIORIDAD[prioridad].label}`}
      </span>
    );
  const raya = <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border-strong" />;
  const nombre = (
    <>
      <span className="font-semibold text-text">{cliente}</span>
      {negocio && <span className="text-text-muted"> · {negocio}</span>}
    </>
  );
  const deFamilia = (iconos: boolean) =>
    familias.length > 0 && (
      <span className="flex shrink-0 items-center gap-1">
        {familias.map((f) =>
          iconos ? (
            <span key={f} role="img" aria-label={familiaMeta(f).label} title={familiaMeta(f).label} className="inline-flex">
              <FamiliaIcon familia={f} className="size-4" />
            </span>
          ) : (
            <FamiliaTag key={f} familia={f} />
          ),
        )}
      </span>
    );
  const copia = "pointer-events-none invisible absolute left-0 top-0 flex w-max items-center gap-2 whitespace-nowrap";
  return (
    <div ref={caja} className="relative flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-sm">
      {urgencia(nivel === 2)}
      {raya}
      <p className="min-w-0 truncate" title={negocio ? `${cliente} · ${negocio}` : cliente}>{nombre}</p>
      {deFamilia(nivel > 0)}
      <div ref={entera} aria-hidden="true" className={copia}>
        {urgencia(false)}
        {raya}
        <span>{nombre}</span>
        {deFamilia(false)}
      </div>
      <div ref={conIconos} aria-hidden="true" className={copia}>
        {urgencia(false)}
        {raya}
        <span>{nombre}</span>
        {deFamilia(true)}
      </div>
    </div>
  );
}

/** Código, prioridad, cliente · negocio y, si se pasan, los datos de identidad
 *  del pedido: cuántas piezas, dónde se entrega y de qué es.
 *
 *  ESOS TRES SUBIERON AQUÍ. Vivían sueltos en el cuerpo, que hace scroll: al
 *  bajar a las OF o al hilo de notas desaparecían, y son del mismo orden que
 *  el cliente — lo que identifica el pedido, no lo que se decide sobre él.
 *
 *  La prioridad falta mientras el Historial carga el detalle: el código ya se
 *  sabe, el resto todavía no. */
export function CabeceraFicha({
  codigo,
  prioridad,
  cliente,
  negocio,
  datos = [],
  familias = [],
  acciones,
  comentario,
  avisos = null,
}: {
  codigo: string;
  prioridad?: Prioridad;
  cliente?: string | null;
  negocio?: string | null;
  /** Rótulo corto encima y valor debajo («Entrega» / «Madrid»). */
  datos?: readonly { k: string; v: ReactNode; aLaDerecha?: boolean }[];
  familias?: readonly string[];
  /** Los atajos (Plantear, Abrir, Pedir visita), en el bloque de datos.
   *  Sueltos, sin caja propia, y cada botón con `flex-auto justify-center`:
   *  la fila la pone la cabecera y los reparte cuando van en su línea. */
  acciones?: ReactNode;
  /** Lo que apuntó el comercial. En la cabecera y en UNA línea (Iván,
   *  01/12/2026): casi siempre es el mismo texto legal, pero a veces trae lo
   *  que no es de siempre («NO INCLUYE INSTALACIÓN ELÉCTRICA») y debajo de las
   *  OF quedaba enterrado. Aquí se ve también al bajar. */
  comentario?: string | null;
  /** Lo que escribió Producción en las OF, junto (ver `juntarAvisos`). */
  avisos?: { linea: string; completo: string } | null;
}) {
  const conComentarios = avisos !== null || !!comentario?.trim();
  return (
    // QUIÉN ES, y debajo SUS DATOS en un bloque como los del cuerpo (Iván,
    // 01/12/2026). Eran cuatro líneas sueltas sobre el gris, todas del mismo
    // peso, con los datos en ristra («1 pieza · ARZUA · Lonas») sin decir qué
    // era cada uno.
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2 pr-10">
        <h2 className="shrink-0 font-mono text-lg font-bold text-text bajo:text-base">{codigo}</h2>
        <IdentidadFicha
          key={codigo}
          cliente={cliente || "—"}
          negocio={negocioAparte(cliente, negocio)}
          familias={familias}
          prioridad={prioridad}
        />
      </div>
      {(datos.length > 0 || conComentarios || acciones) && (
        <div className="bloque-3d mt-2.5 rounded-xl px-3 py-2 bajo:mt-1.5 bajo:py-1.5">
          {/* Los botones, a la derecha de los datos y en la MISMA línea (Iván,
              02/12/2026): con flex-wrap bajaban solos en cuanto la población
              era un poco larga. Ahora cede la población (se trunca). Junto al
              código no le dejaban sitio al nombre.
              Solo si ni con la población recortada caben (un estado largo y
              dos botones) bajan a su línea: antes se montaban encima de
              «Entrega» (31/12/2026). Lo decide `w-min`: la lista pide lo que
              mide con la población en su mínimo, y luego crece.
              En su línea se reparten TODO el ancho, en vez de quedar apiñados
              a la derecha con media línea vacía. De eso va el 999 contra 1:
              juntos, el hueco es de los datos; solos, de los botones. Uno
              solo no se estira: sería una barra de lado a lado. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {datos.length > 0 && (
            <dl className="flex w-min min-w-0 shrink grow-[999] gap-x-4">
              {datos.map(({ k, v, aLaDerecha }) => (
                // Solo cede la población, que es lo único largo.
                <div key={k} className={`${k === "Entrega" ? "w-18 min-w-0 max-w-max grow" : "w-max shrink-0"} ${aLaDerecha ? "ml-auto" : ""}`}>
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">{k}</dt>
                  <dd
                    className="m-0 flex h-5 min-w-0 items-center text-xs font-semibold text-text"
                    title={typeof v === "string" ? v : undefined}
                  >
                    {typeof v === "string" ? <span className="truncate">{v}</span> : v}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {acciones && (
            <div className={`ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2 empty:hidden [&>:only-child]:flex-none ${datos.length > 0 ? "grow" : ""}`}>
              {acciones}
            </div>
          )}
          </div>
          {conComentarios && (
            <div className={datos.length > 0 || acciones ? "mt-1.5 border-t border-border pt-1" : ""}>
              {avisos && <AvisosEnUnaLinea key={`avisos:${codigo}`} avisos={avisos} />}
              {comentario?.trim() && (
                <TextoEnUnaLinea key={codigo} rotulo="Comercial:" texto={comentario} etiqueta="Comentario del comercial" />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** El rótulo de TODOS los bloques de la ficha: recorrido, OF, notas,
 *  comentario, documentos, tareas. Había cuatro estilos distintos dentro del
 *  mismo panel (10 px en mayúsculas, 12 px en mayúsculas, 12 px en minúsculas
 *  y uno suelto sin caja), y los bloques no parecían piezas del mismo juego. */
export const TITULO_BLOQUE = "text-[11px] font-semibold uppercase tracking-wide text-text";
