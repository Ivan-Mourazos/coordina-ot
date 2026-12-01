"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CabeceraVentana, VentanaAnclada, type Anclaje } from "./VentanaAnclada";

// ─── Texto que se lee al pasar el ratón ──────────────────────────────────────
// La descripción de venta de una OF y el comentario del comercial se abrían
// DEBAJO, empujando las OF y descolocando las columnas del Historial. Iván,
// 01/12/2026: «los paneles al poner el ratón encima me gustan mucho, ahorramos
// mucho espacio». Comité del mismo día (Codex + Gemini): para textos largos,
// la ventana del material (`VentanaAnclada`), no la `Pista` —que no deja
// entrar el ratón ni seleccionar— ni `ResumenFila`.
//
// Cómo se comporta:
// - Ratón encima ~300 ms → se abre. Sin esa espera, recorrer una lista de OF
//   iba abriendo una tras otra.
// - Se va en cuanto el ratón sale del botón, sin espera y aunque vaya hacia
//   ella: abierta al pasar es solo para echar un vistazo. Antes se podía entrar
//   en ella y parecía que se quedaba sola (Iván, 01/12/2026: «para que se quede
//   ya está el clic»).
// - Clic → se queda FIJA, para leer con calma, hacer scroll, copiar una medida
//   o mirar el parte de al lado sin aguantar el ratón. Otro clic, clic fuera o
//   Escape la cierran.
// - Con el teclado (Tab) se abre al llegar; Enter la fija.
// - No se abre al pasar si hay otro menú desplegado: abrirla lo cerraría.

/** Ancho de las ventanas de material fuera de la ficha (dentro, el del panel). */
export const ANCHO_MATERIAL = 360;

const ESPERA_ABRIR = 300;

export function PanelAlPasar({
  etiqueta,
  contenido,
  claseBoton,
  claseContenedor = "",
  ancho = 480,
  alto = 320,
  children,
}: {
  /** Nombre de la ventana para el lector de pantalla. */
  etiqueta: string;
  /** Lo que sale en la ventana. */
  contenido: ReactNode;
  claseBoton: string;
  claseContenedor?: string;
  ancho?: number;
  alto?: number;
  /** Lo que se ve en su sitio: el disparador. */
  children: ReactNode;
}) {
  const id = useId();
  const [anclaje, setAnclaje] = useState<Anclaje | null>(null);
  const [fija, setFija] = useState(false);
  const contenedor = useRef<HTMLSpanElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(temporizador.current), []);

  const abrirEn = (el: HTMLElement, espera: number) => {
    clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => {
      // Se mira al abrir y no al entrar: al pasar de un botón al de al lado, la
      // ventana del primero tarda un instante en irse.
      if (otroMenuAbierto()) return;
      setAnclaje((v) => v ?? { rect: el.getBoundingClientRect(), el });
    }, espera);
  };
  const cerrarEn = (espera: number) => {
    clearTimeout(temporizador.current);
    if (fija) return;
    temporizador.current = setTimeout(() => setAnclaje(null), espera);
  };
  // Red por debajo de `onPointerLeave`: si la ficha se repinta con el ratón
  // encima y React cambia el botón por otro, el navegador no avisa de la
  // salida y la ventana se quedaba abierta aunque el ratón recorriera todo el
  // texto (Iván, 01/12/2026). Mientras está abierta solo por pasar, cualquier
  // movimiento del ratón fuera del botón la cierra.
  const abiertaAlPasar = anclaje !== null && !fija;
  useEffect(() => {
    if (!abiertaAlPasar) return;
    function onMover(e: PointerEvent) {
      if (e.pointerType !== "mouse") return;
      if (e.target instanceof Node && boton.current?.contains(e.target)) return;
      clearTimeout(temporizador.current);
      setAnclaje(null);
    }
    document.addEventListener("pointermove", onMover, true);
    return () => document.removeEventListener("pointermove", onMover, true);
  }, [abiertaAlPasar]);
  const otroMenuAbierto = () => {
    const abierto = document.querySelector('[popover="auto"]:popover-open');
    return abierto !== null && !contenedor.current?.contains(abierto);
  };

  return (
    <span
      ref={contenedor}
      className={`relative inline-flex min-w-0 ${claseContenedor}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) cerrarEn(0);
      }}
    >
      <button
        ref={boton}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={anclaje !== null}
        aria-controls={id}
        className={claseBoton}
        onPointerEnter={(e) => {
          if (e.pointerType !== "mouse") return;
          if (anclaje) clearTimeout(temporizador.current);
          else abrirEn(e.currentTarget, ESPERA_ABRIR);
        }}
        // En el botón y no en el contenedor: la ventana es hija del contenedor,
        // y desde allí pasar del botón a ella no contaba como salir.
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") cerrarEn(0);
        }}
        // Sin esto el navegador toma el clic en el propio botón como un clic
        // FUERA de la ventana y la cierra: abierta al pasar el ratón, pincharla
        // para fijarla la quitaba (Iván, 01/12/2026). «show» sobre una ventana
        // ya abierta no hace nada; abrir y cerrar lo decide `onClick`.
        popoverTarget={id}
        popoverTargetAction="show"
        onFocus={(e) => {
          if (e.currentTarget.matches(":focus-visible")) abrirEn(e.currentTarget, 0);
        }}
        onClick={(e) => {
          clearTimeout(temporizador.current);
          e.stopPropagation();
          if (fija && anclaje) {
            setFija(false);
            setAnclaje(null);
            return;
          }
          const el = e.currentTarget;
          setFija(true);
          setAnclaje((v) => v ?? { rect: el.getBoundingClientRect(), el });
        }}
      >
        {children}
      </button>
      {anclaje && (
        <VentanaAnclada
          id={id}
          anclaje={anclaje}
          etiqueta={etiqueta}
          ancho={ancho}
          alto={alto}
          onCerrar={() => {
            setFija(false);
            setAnclaje(null);
          }}
        >
          {contenido}
        </VentanaAnclada>
      )}
    </span>
  );
}

/** Un texto largo en UNA línea: rótulo y el principio, que es donde el
 *  comercial pone lo que no es de siempre («NO INCLUYE INSTALACIÓN
 *  ELÉCTRICA»). Si no cabe, la línea entera abre el texto completo al pasar el
 *  ratón; si cabe, se lee ahí y no hay ventana. */
export function TextoEnUnaLinea({
  rotulo,
  texto: crudo,
  etiqueta,
  completo,
  className = "",
}: {
  rotulo: string;
  texto: string;
  etiqueta: string;
  /** Lo que sale en la ventana, si no es el mismo texto. */
  completo?: string;
  className?: string;
}) {
  // RPS lo guarda con saltos de línea al final (30/11/2026).
  const texto = crudo.trim();
  // Se mide con los saltos de RPS hechos « · »: si así cabe entero en la línea,
  // ya está leído y no hace falta ventana.
  const linea = useRef<HTMLSpanElement>(null);
  const [cortado, setCortado] = useState(false);
  useLayoutEffect(() => {
    const el = linea.current;
    if (!el) return;
    const medir = () => setCortado(el.scrollWidth > el.clientWidth + 1);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
    // `cortado`: al cambiar, la línea se vuelve a montar dentro del botón (o
    // fuera) y hay que observar la nueva.
  }, [texto, cortado]);

  const fila = (
    <>
      <span className="shrink-0 font-semibold text-text-muted">{rotulo}</span>
      <span ref={linea} className="min-w-0 flex-1 truncate">
        {texto.replace(/\s*\n+\s*/g, " · ")}
      </span>
      {cortado && <IconoLeer className="size-3.5 shrink-0 text-text-muted" />}
    </>
  );
  const clase = `flex w-full min-w-0 items-center gap-1.5 text-left text-[11px] leading-5 text-text`;

  if (!cortado) return <p className={`${clase} ${className}`}>{fila}</p>;
  return (
    <PanelAlPasar
      etiqueta={etiqueta}
      claseContenedor={`w-full ${className}`}
      claseBoton={`${clase} cursor-pointer rounded-md px-1 -mx-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hero-anillo)]`}
      contenido={
        <>
          <CabeceraVentana titulo={etiqueta} />
          <p className="whitespace-pre-line text-[11px] leading-5 text-text select-text">{completo ?? texto}</p>
        </>
      }
    >
      {fila}
    </PanelAlPasar>
  );
}

/** Un papel con renglones: «aquí hay texto para leer». */
export function IconoLeer({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Los avisos de Producción del pedido, en una línea (ver `juntarAvisos`). */
export function AvisosEnUnaLinea({ avisos, className }: { avisos: { linea: string; completo: string }; className?: string }) {
  return (
    <TextoEnUnaLinea
      rotulo="Producción:"
      texto={avisos.linea}
      completo={avisos.completo}
      etiqueta="Avisos de Producción"
      className={className}
    />
  );
}
