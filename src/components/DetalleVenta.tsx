"use client";

import { IconoLeer, PanelAlPasar } from "./PanelAlPasar";
import { botonDetalle, CabeceraVentana } from "./VentanaAnclada";

/** El texto de la línea del pedido de venta: un rótulo «Descripción» que lo
 *  abre en una ventana al pasar el ratón (clic para dejarla fija).
 *
 *  Antes se desplegaba DEBAJO (Iván, 01/12/2026): empujaba las OF siguientes y,
 *  en el Historial, descolocaba las columnas. Ahora no mueve nada. El botón es
 *  el mismo que Asignado, Reservado y compañía, que tiene al lado. */
export function DetalleVenta({
  texto,
  enFila = false,
}: {
  texto: string;
  /** En la misma fila que el nombre o el material: sin sangría propia. */
  enFila?: boolean;
}) {
  return (
    <PanelAlPasar
      etiqueta="Descripción de venta de la OF"
      claseContenedor={enFila ? "shrink-0" : "mt-1 px-2.5"}
      claseBoton={botonDetalle(true)}
      contenido={
        <>
          <CabeceraVentana titulo="Descripción de venta" />
          <p className="whitespace-pre-line text-[11px] leading-5 text-text select-text">{texto.trim()}</p>
        </>
      }
    >
      <IconoLeer className="size-3.5 shrink-0" />
      Descripción
    </PanelAlPasar>
  );
}
