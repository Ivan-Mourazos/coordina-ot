import { HERRAMIENTAS } from "../herramientas";

// ─── ¿Tiene ACOPLA este pedido guardado? (Iván, 14/12/2026) ──────────────────
// El botón de ACOPLA de la ficha se decide por las familias de las OF, y hay
// pedidos que ACOPLA sí tiene y aquí no se reconocen: el rectificado de una
// lona de remolque (AR.26.05925) trae una OF «RECTIFICAR LONA…» de familia
// LONA, y en el Historial de las puertas solo se sabe la familia. Para esos se
// pregunta a ACOPLA: si lo tiene guardado, sale «Abrir», se pasara ya a
// Producción o no.
//
// Las mismas tres direcciones con que ACOPLA decide si un `?pedido=` va a su
// bandeja de Pedidos (`destinoDeEnlace` en toldos-testar). Solo lectura.

const RUTAS = ["reviews", "remolques/pedidos", "puertas/pedidos"] as const;

/** Lo que tarda como mucho cada pregunta: el botón es un extra y la ficha no
 *  puede quedarse esperando a otra web. */
const ESPERA_MS = 4000;
/** Un pedido guardado no deja de estarlo: se recuerda un rato. El «no» dura
 *  menos, por si lo guardan mientras tanto. */
const DURA_SI_MS = 30 * 60_000;
const DURA_NO_MS = 2 * 60_000;

const recordados = new Map<string, { guardado: boolean; hasta: number }>();

function baseAcopla(): string | null {
  const url = HERRAMIENTAS.flatMap((g) => g.items).find((h) => h.id === "planteamientos-tgm")?.url;
  return url ? new URL(url).origin : null;
}

/** true si ACOPLA tiene el pedido guardado (toldos, remolques o puertas);
 *  false si no; null si no se pudo saber (ACOPLA caído o sin publicar). */
export async function pedidoEnAcopla(
  codigo: string,
  pedir: (url: string, init: RequestInit) => Promise<Response> = fetch,
  ahora: () => number = Date.now,
): Promise<boolean | null> {
  const numero = codigo.replace(/[.\s]/g, "").toUpperCase();
  const previo = recordados.get(numero);
  if (previo && previo.hasta > ahora()) return previo.guardado;

  const base = baseAcopla();
  if (!base) return null;
  let respondio = false;
  for (const ruta of RUTAS) {
    try {
      const res = await pedir(`${base}/api/${ruta}/${encodeURIComponent(numero)}`, {
        signal: AbortSignal.timeout(ESPERA_MS),
        cache: "no-store",
      });
      respondio = true;
      if (res.ok) {
        recordados.set(numero, { guardado: true, hasta: ahora() + DURA_SI_MS });
        return true;
      }
    } catch {
      /* Sin respuesta en esta ruta: se prueba la siguiente. */
    }
  }
  if (!respondio) return null;
  recordados.set(numero, { guardado: false, hasta: ahora() + DURA_NO_MS });
  return false;
}

/** Solo para los tests. */
export function olvidarPedidosAcopla(): void {
  recordados.clear();
}
