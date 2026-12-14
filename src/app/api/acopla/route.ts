import { NextResponse } from "next/server";
import { esCodigoPedido } from "@/lib/types";
import { soloConSesion } from "@/lib/server/sesion";
import { pedidoEnAcopla } from "@/lib/server/acopla";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/acopla?pedido=AR.26.05925 → `{ guardado: true | false | null }`.
 *  Si ACOPLA tiene el pedido guardado, para enseñar «Abrir» en la ficha aunque
 *  sus OF no sean de las que allí se plantean (ver `lib/server/acopla.ts`). */
export async function GET(req: Request) {
  const corte = soloConSesion(req);
  if (corte) return corte;
  const pedido = new URL(req.url).searchParams.get("pedido") ?? "";
  const headers = { "Cache-Control": "no-store" };
  if (!esCodigoPedido(pedido)) return NextResponse.json({ error: "Pedido no válido" }, { status: 400, headers });
  return NextResponse.json({ guardado: await pedidoEnAcopla(pedido) }, { headers });
}
