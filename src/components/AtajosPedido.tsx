"use client";

import { useEffect, useState } from "react";
import { ROL } from "@/lib/estado";
import { abrirEnPlanteamientos } from "@/lib/abrir-planteamientos";
import { botonAbrirAcopla, type ModoPlantear } from "@/lib/herramientas";
import { AbrirCad } from "./AbrirCad";

/** ¿Tiene ACOPLA el pedido guardado? false mientras se pregunta o si no se
 *  pudo saber: el botón solo aparece con un sí. */
function useGuardadoEnAcopla(codigo: string, preguntar: boolean): boolean {
  const [respuesta, setRespuesta] = useState<{ codigo: string; guardado: boolean } | null>(null);
  useEffect(() => {
    if (!preguntar) return;
    const abort = new AbortController();
    fetch(`/api/acopla?pedido=${encodeURIComponent(codigo)}`, { cache: "no-store", signal: abort.signal })
      .then(async (res) => (res.ok ? ((await res.json()) as { guardado: boolean | null }) : null))
      .then((data) => {
        if (!abort.signal.aborted) setRespuesta({ codigo, guardado: data?.guardado === true });
      })
      .catch(() => {});
    return () => abort.abort();
  }, [codigo, preguntar]);
  return preguntar && respuesta?.codigo === codigo && respuesta.guardado;
}

/** Rótulo, ayuda y color del botón de Planteamientos TGM según lo que toque
 *  (ver `botonPlantear`). El verbo dice qué vas a hacer y el logo de
 *  Planteamientos, adónde vas (Iván, 07/11/2026: «Corregir en Planteamientos»
 *  era largo). Plantear en el color del autor, corregir en el rojo de «A
 *  corregir» y revisar en el del revisor. «Abrir» va NEUTRO
 *  (Iván, 21/10/2026): no hay trabajo de nadie, solo consultar. */
const BOTON_PLANTEAR: Record<ModoPlantear, { texto: string; ayuda: string; color: string }> = {
  plantear: {
    texto: "Plantear",
    ayuda: "Abre ACOPLA con este pedido cargado, en otra pestaña",
    color: `boton-3d ${ROL.plantear.solido}`,
  },
  corregir: {
    texto: "Corregir",
    ayuda: "Abre ACOPLA para corregir lo devuelto, en otra pestaña",
    color: "boton-3d bg-red-600 text-white hover:bg-red-700",
  },
  revisar: {
    texto: "Revisar",
    ayuda: "Abre ACOPLA para revisarlo, en otra pestaña",
    color: `boton-3d ${ROL.revisar.solido}`,
  },
  abrir: {
    texto: "Abrir",
    ayuda: "Abre este pedido en ACOPLA, en otra pestaña",
    color: "chip-3d text-text",
  },
};

/** Los atajos a otras herramientas en la cabecera de la ficha: Planteamientos
 *  (solo en lo que aquella web plantea) y «Abrir CAD». Juntos y siempre a la
 *  derecha, con «Abrir CAD» en la esquina: sin el de Planteamientos se quedaba
 *  a la izquierda (Iván, 07/11/2026). Lo usan la ficha del tablero y la del
 *  Historial, que también los necesita (08/11/2026). */
export function AtajosPedido({
  codigo,
  plantear: segunOfs,
  buscarEnAcopla = false,
}: {
  codigo: string;
  plantear: { modo: ModoPlantear; url: string } | null;
  /** Sin botón por las OF, preguntar a ACOPLA si tiene el pedido guardado y,
   *  si lo tiene, sacar «Abrir» (Iván, 14/12/2026: el rectificado de una lona
   *  de remolque no salía, y ACOPLA sí lo tenía). */
  buscarEnAcopla?: boolean;
}) {
  const guardado = useGuardadoEnAcopla(codigo, buscarEnAcopla && !segunOfs);
  const plantear = segunOfs ?? (guardado ? botonAbrirAcopla(codigo) : null);
  return (
    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
      {plantear && (
        <a
          href={plantear.url}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => {
            // Con Ctrl o Mayús se deja al navegador: es pedir otra pestaña a propósito.
            if (e.ctrlKey || e.metaKey || e.shiftKey) return;
            e.preventDefault();
            abrirEnPlanteamientos(plantear.url);
          }}
          title={BOTON_PLANTEAR[plantear.modo].ayuda}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${BOTON_PLANTEAR[plantear.modo].color}`}
        >
          {/* El logo de Planteamientos, en blanco sobre el color del botón. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/planteamientos-logo.png" alt="" aria-hidden="true" className={`size-4 shrink-0 ${plantear.modo === "abrir" ? "" : "brightness-0 invert"}`} />
          {BOTON_PLANTEAR[plantear.modo].texto}
          <span aria-hidden="true">↗</span>
        </a>
      )}
      <AbrirCad key={`cad:${codigo}`} pedido={codigo} />
    </div>
  );
}
