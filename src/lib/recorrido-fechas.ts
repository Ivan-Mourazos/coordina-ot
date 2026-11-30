"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { HitoLinea } from "./linea-tiempo";

// ─── Qué fechas enseña el recorrido de Pendientes ────────────────────────────
// Iván, 30/11/2026: cada uno enciende o apaga en la leyenda las fechas que
// quiere ver, como las líneas de Métricas, y el recorrido se rehace con las
// que quedan. Se guarda en el navegador: es una preferencia de quien mira, no
// del pedido. Lo que no se ha tocado sale encendido.

type Clave = HitoLinea["clave"];

const CLAVE = "coordina:recorrido:ocultos";
const oyentes = new Set<() => void>();
let enMemoria = "[]";

function leer(): string {
  try {
    return localStorage.getItem(CLAVE) ?? enMemoria;
  } catch {
    return enMemoria;
  }
}

function suscribir(avisar: () => void) {
  oyentes.add(avisar);
  window.addEventListener("storage", avisar);
  return () => {
    oyentes.delete(avisar);
    window.removeEventListener("storage", avisar);
  };
}

/** Las fechas apagadas y cómo cambiar una. */
export function useFechasOcultas(): [ReadonlySet<Clave>, (clave: Clave, visible: boolean) => void] {
  const texto = useSyncExternalStore(suscribir, leer, () => "[]");
  const ocultos = useMemo<ReadonlySet<Clave>>(() => {
    try {
      const v: unknown = JSON.parse(texto);
      return new Set(Array.isArray(v) ? (v as Clave[]) : []);
    } catch {
      return new Set();
    }
  }, [texto]);
  const elegir = (clave: Clave, visible: boolean) => {
    // Desde lo guardado y no desde el último pintado: con dos clics seguidos
    // el segundo pisaba al primero.
    let actuales: Clave[] = [];
    try {
      const v: unknown = JSON.parse(leer());
      if (Array.isArray(v)) actuales = v as Clave[];
    } catch {
      /* lo guardado no se entiende: se empieza de cero */
    }
    const nuevos = new Set(actuales);
    if (visible) nuevos.delete(clave);
    else nuevos.add(clave);
    enMemoria = JSON.stringify([...nuevos]);
    try {
      localStorage.setItem(CLAVE, enMemoria);
    } catch {
      /* sin almacenamiento: vale para esta visita */
    }
    for (const o of oyentes) o();
  };
  return [ocultos, elegir];
}
