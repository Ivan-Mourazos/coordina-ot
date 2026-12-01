"use client";

import { IconoLeer, PanelAlPasar } from "./PanelAlPasar";
import { BOTON_DETALLE, CabeceraVentana } from "./VentanaAnclada";

/** El texto de la línea del pedido de venta: un rótulo «Descripción» que lo
 *  abre en una ventana al pasar el ratón (clic para dejarla fija).
 *
 *  Antes se desplegaba DEBAJO (Iván, 01/12/2026): empujaba las OF siguientes y,
 *  en el Historial, descolocaba las columnas. Ahora no mueve nada. El botón es
 *  el mismo que Asignado, Reservado y compañía, que tiene al lado. */
export function DetalleVenta({
  texto,
  enFila = false,
  sinCaja = false,
}: {
  texto: string;
  /** En la misma fila que el nombre o el material: sin sangría propia. */
  enFila?: boolean;
  /** En la tabla de OF, donde el material tampoco lleva caja (MaterialCelda). */
  sinCaja?: boolean;
}) {
  return (
    <PanelAlPasar
      etiqueta="Descripción de venta de la OF"
      claseContenedor={enFila ? "shrink-0" : "mt-1 px-2.5"}
      claseBoton={
        sinCaja
          ? "flex shrink-0 cursor-default items-center gap-1 rounded-md px-1 -mx-1 text-[11px] font-medium text-text-muted hover:bg-[var(--hero-relleno)] hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hero-anillo)]"
          : `${BOTON_DETALLE} text-text-muted`
      }
      contenido={
        <>
          <CabeceraVentana titulo="Descripción de venta" />
          <p className="whitespace-pre-line text-[11px] leading-5 text-text select-text">{texto.trim()}</p>
        </>
      }
    >
      <IconoLeer className={`shrink-0 ${sinCaja ? "size-3" : "size-3.5"}`} />
      Descripción
    </PanelAlPasar>
  );
}
