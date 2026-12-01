"use client";

import { useState } from "react";
import type { HistorialOF } from "@/lib/historial";
import type { SeccionId } from "@/lib/secciones";
import { BloqueDesplegable } from "./BloqueDesplegable";
import { OFsEnTarjetas } from "./HistorialCentros";

/** «Tareas y tiempos» para un pedido que TODAVÍA no está en el Historial.
 *
 *  El desglose por tarea y centro sale del detalle del Historial, y ese dato
 *  no lo tiene el tablero: hay que pedirlo a RPS, y cuesta entre 2,5 y 5
 *  segundos (medido). Por eso NO se carga al abrir la ficha —como los
 *  documentos, por lo mismo—, sino al pulsar; cuando llega, la ventana se abre
 *  sola para no cobrar un segundo clic.
 *
 *  Sirve para un pedido a medias: enseña lo que lleva imputado hasta ahora. */
export function TareasDelPedido({
  pedido,
  seccion,
  className,
}: {
  pedido: string;
  seccion: SeccionId;
  className?: string;
}) {
  const [ofs, setOfs] = useState<HistorialOF[] | null>(null);
  const [estado, setEstado] = useState<"quieto" | "cargando" | "error">("quieto");

  async function cargar() {
    setEstado("cargando");
    try {
      const r = await fetch(`/api/historial/${pedido}?seccion=${seccion}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const d = (await r.json()) as { ofs?: HistorialOF[] };
      setOfs(d.ofs ?? []);
      setEstado("quieto");
    } catch {
      setEstado("error");
    }
  }

  // El bloque permanece montado mientras llegan los datos: si se sustituyera
  // al terminar la petición, se abriría otra vez aunque ya hubiéramos abierto
  // Documentos. La carga no decide qué apartado está abierto.
  return (
    <BloqueDesplegable
      titulo="Tareas y tiempos"
      tipo="tareas"
      className={className}
      onAbrir={() => { if (!ofs && estado !== "cargando") void cargar(); }}
    >
      {/* Como en el Historial, por OF (Iván, 01/12/2026). Sin descripción ni
          material: los llevan las OF de debajo. */}
      {ofs && <OFsEnTarjetas ofs={ofs} seccion={seccion} soloTareas />}
      {estado === "cargando" && <p role="status" className="text-[11px] text-text-muted">Cargando tareas…</p>}
      {estado === "error" && (
        <p role="alert" className="text-[11px] text-text">
          No se pudieron cargar las tareas. <button type="button" onClick={() => void cargar()} className="chip-3d rounded px-2 py-1 font-semibold">Reintentar</button>
        </p>
      )}
    </BloqueDesplegable>
  );
}
