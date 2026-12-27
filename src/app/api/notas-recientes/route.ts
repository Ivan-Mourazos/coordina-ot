import { NextResponse } from "next/server";
import { VENTANA_AVISOS_DIAS } from "@/lib/avisos";
import type { AvisoNotaVisto } from "@/lib/notas-vistas";
import { leerAvisosNotasSinVer, marcarNotasVistas } from "@/lib/server/notas-db";
import { lectorDePeticion } from "@/lib/server/lector-sesion";
import { soloConSesion } from "@/lib/server/sesion";

// ─── GET /api/notas-recientes ────────────────────────────────────────────────
// Los avisos de notas de la campana: las de los últimos días que van CONTIGO
// (te mencionan, mencionan a una sección tuya o te tienen en su público).
// Desde el 16/11/2026 ya no devuelve todas las notas: con notas restringidas,
// mandar el texto de todas al navegador sería una fuga, y además la campana
// sonaba por cualquier nota de cualquiera.
//
// APARTE del hilo de un pedido (/api/notas) a propósito: aquel contesta "qué
// hay en ESTE pedido" y lo pide el drawer al abrirlo; este contesta "qué me
// han escrito últimamente" y lo pide el tablero.
//
// Sin las que ya leíste, en este equipo o en otro (27/12/2026).
//
// Sin sesión (login apagado) no hay a quién avisar: lista vacía.

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const corte = soloConSesion(req);
  if (corte) return corte;

  const lector = lectorDePeticion(req);
  return NextResponse.json(
    {
      avisos: lector ? leerAvisosNotasSinVer(lector, VENTANA_AVISOS_DIAS) : [],
      // Para que la campana diga por qué te llega cada una (motivoAviso).
      destinos: lector?.destinos ?? [],
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

// ─── POST /api/notas-recientes ───────────────────────────────────────────────
// «Estas ya las he leído». Se guarda en la cuenta de la SESIÓN, nunca en la que
// diga el cuerpo: `operarioId` solo sirve para rechazar el envío de una pestaña
// que se quedó abierta con otra persona. Vale para cualquier rol: cada uno
// marca lo suyo, también quien es de solo lectura.

const esId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

/** ISO tal cual lo escribe `toISOString`: se compara como texto. */
const esIso = (v: unknown): v is string =>
  typeof v === "string" && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;

const esVista = (v: unknown): v is AvisoNotaVisto =>
  typeof v === "object" && v !== null && esId((v as AvisoNotaVisto).id) && esIso((v as AvisoNotaVisto).avisoAt);

export async function POST(req: Request) {
  const corte = soloConSesion(req);
  if (corte) return corte;

  let body: { operarioId?: unknown; vistas?: unknown; heredadas?: unknown } | null;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (typeof body !== "object" || body === null)
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  const { vistas = [], heredadas = [] } = body;
  if (!Array.isArray(vistas) || !vistas.every(esVista))
    return NextResponse.json({ error: "vistas inválido" }, { status: 400 });
  if (!Array.isArray(heredadas) || !heredadas.every(esId))
    return NextResponse.json({ error: "heredadas inválido" }, { status: 400 });

  // No es un «ok» callado: quien envía borraría su copia sin haberla guardado.
  const lector = lectorDePeticion(req);
  if (!lector || body.operarioId !== lector.id)
    return NextResponse.json({ error: "La sesión no es la de esta pantalla" }, { status: 409 });

  marcarNotasVistas(lector, VENTANA_AVISOS_DIAS, vistas, heredadas);
  return NextResponse.json({ ok: true });
}
