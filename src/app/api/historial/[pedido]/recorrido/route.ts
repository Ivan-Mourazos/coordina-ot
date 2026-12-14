import { NextResponse } from "next/server";
import { CODIGO_PEDIDO_RE } from "@/lib/historial";
import { seccionDe } from "@/lib/secciones";
import { leerRecorrido } from "@/lib/server/recorrido-db";
import { soloConSesion } from "@/lib/server/sesion";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

export async function GET(req: Request, { params }: { params: Promise<{ pedido: string }> }) {
  const corte = soloConSesion(req);
  if (corte) {
    corte.headers.set("Cache-Control", "no-store");
    return corte;
  }
  const { pedido } = await params;
  if (!CODIGO_PEDIDO_RE.test(pedido)) {
    return NextResponse.json({ error: "Código de pedido no válido" }, { status: 400, headers });
  }
  try {
    const seccion = seccionDe(new URL(req.url).searchParams.get("seccion")).id;
    return NextResponse.json(await leerRecorrido(pedido, seccion), { headers });
  } catch (e) {
    console.error("[recorrido] falló la consulta:", e);
    return NextResponse.json({ error: "No se pudo cargar el recorrido" }, { status: 500, headers });
  }
}
