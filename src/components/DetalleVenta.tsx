"use client";

import { useId } from "react";
import { useElementoAcordeon } from "./Acordeon";
import { Desplegable } from "./Desplegable";

/** El estado de una descripción plegada: abierta o no, y cómo se enlazan el
 *  botón y el texto. Va aparte para quien necesita poner el botón y el texto
 *  en sitios distintos (la tabla de OF: el botón tras el nombre del artículo,
 *  el texto en un renglón entero debajo de la fila). */
export function useDescripcion() {
  const id = useId();
  const { abierto, alternar } = useElementoAcordeon("descripciones");
  return { id, abierto, alternar };
}

type Estado = ReturnType<typeof useDescripcion>;

export function BotonDescripcion({ id, abierto, alternar, ancho = false }: Estado & { ancho?: boolean }) {
  return (
    <button
      type="button"
      onClick={alternar}
      aria-expanded={abierto}
      aria-controls={id}
      className={`flex shrink-0 items-center gap-1.5 text-left ${ancho ? "w-full" : ""} text-[11px] font-medium text-text-muted hover:text-text`}
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={`size-3 shrink-0 transition-transform motion-reduce:transition-none ${abierto ? "rotate-180" : ""}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      >
        <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {abierto ? "Ocultar descripción" : "Descripción"}
    </button>
  );
}

export function TextoDescripcion({ id, abierto, texto, className }: Pick<Estado, "id" | "abierto"> & { texto: string; className?: string }) {
  return (
    <div id={id} className={className}>
      <Desplegable abierto={abierto}>
        <p className="mt-1 whitespace-pre-line recuadro rounded-lg px-2 py-1.5 text-[11px] leading-5 text-text">
          {texto}
        </p>
      </Desplegable>
    </div>
  );
}

/** El texto de la línea del pedido de venta, plegado.
 *
 *  No usa `BloqueDesplegable` —el bloque con caja de la ficha— a propósito:
 *  esto vive DENTRO de la tarjeta de una OF, y una caja dentro de otra caja
 *  añade un marco por cada OF. Aquí basta una línea que se abre. */
export function DetalleVenta({
  texto,
  enFila = false,
}: {
  texto: string;
  /** Al lado del material, en la misma fila (la ficha del Historial): sin
   *  sangría propia. El botón NO se mueve al abrir (Iván, 27/10/2026: «según
   *  abra la descripción está en un sitio u otro»): el contenedor no hace caja
   *  (`contents`), así el botón es un elemento más de la fila y el texto, al
   *  abrirse, baja a una línea propia de ancho entero. */
  enFila?: boolean;
}) {
  const estado = useDescripcion();
  return (
    <div className={enFila ? "contents" : "mt-1 px-2.5"}>
      <BotonDescripcion {...estado} ancho={!enFila} />
      {/* `order-last`: abierto, el texto baja DEBAJO de toda la fila aunque el
          botón vaya el primero (la ficha de una OF, 27/11/2026). */}
      <TextoDescripcion
        id={estado.id}
        abierto={estado.abierto}
        texto={texto}
        className={enFila ? (estado.abierto ? "order-last basis-full" : "hidden") : undefined}
      />
    </div>
  );
}
