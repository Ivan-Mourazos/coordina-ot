import { NextResponse } from "next/server";
import { versionCambiosTablero } from "@/lib/server/cambios-tablero";
import { soloConSesion } from "@/lib/server/sesion";

// ─── GET /api/tablero/cambios ────────────────────────────────────────────────
// Un número que cambia cuando alguien guarda algo en el tablero (ver
// lib/server/cambios-tablero.ts). El Board lo pregunta cada pocos segundos y
// solo pide el tablero entero cuando cambia: así un pedido que coge un
// compañero deja de salirte libre en segundos, no en medio minuto.
//
// En el CUERPO y no en una cabecera: el nginx de producción se come las
// cabeceras propias (ver /api/tablero).

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const corte = soloConSesion(req);
  if (corte) return corte;
  return NextResponse.json({ v: versionCambiosTablero() }, { headers: { "Cache-Control": "no-store" } });
}
