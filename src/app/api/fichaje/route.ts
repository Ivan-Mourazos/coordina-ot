import { NextResponse } from "next/server";
// `marcarAvisoCierreVisto` no se llama desde aquí: el acuse del aviso tiene su
// propia ruta (POST /api/fichaje/aviso-visto), porque leerlo y darlo por visto
// son dos momentos distintos — ver el comentario del GET de más abajo.
import { leerFichaje, guardarFichaje, leerAvisoCierre } from "@/lib/server/fichaje-db";
import { leerOverlayDeOfs } from "@/lib/server/estado-db";
import { encolarFichaje } from "@/lib/server/olanet-outbox";
import { ofEnCierre } from "@/lib/server/cierre-of-en-curso";
import { fichar, pausar } from "@/lib/fichaje";
import { identidad } from "@/lib/server/sesion";
import { marcarCambioTablero } from "@/lib/server/cambios-tablero";
import type { Rol } from "@/lib/types";

// ─── /api/fichaje ────────────────────────────────────────────────────────────
// El cliente manda la INTENCIÓN (qué OFs deja corriendo y con qué rol); el
// server aplica el motor con SU hora y persiste. Así todos los tiempos salen
// del mismo reloj. La identidad de quien ficha la decide identidad(): con el
// login encendido sale de la sesión; apagado, sigue siendo el operarioId que
// manda el cliente, como hasta ahora.

export const dynamic = "force-dynamic";

interface Body {
  operarioId?: unknown;
  ofIds?: unknown;
  rol?: unknown;
}

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  // Un body JSON que no sea objeto (p.ej. el literal `null`) parsea sin error:
  // sin esta guarda, leer body.operarioId reventaría con un 500 en vez de 400.
  if (typeof body !== "object" || body === null)
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });

  const ofIds = body.ofIds;
  if (!Array.isArray(ofIds) || !ofIds.every((x) => typeof x === "string"))
    return NextResponse.json({ error: "ofIds inválido" }, { status: 400 });

  // Quién ficha lo decide identidad(), no el cuerpo: fichar en nombre de otro
  // es exactamente el agujero que esta tarea cierra.
  const yo = identidad(req, body.operarioId, "tecnico");
  if (yo instanceof NextResponse) return yo;
  const operarioId = yo.id;

  const ahora = new Date().toISOString();
  const actual = leerFichaje(operarioId);

  let nuevo;
  // Lo que de verdad se abre en el servidor: en el caso normal, todo lo que
  // manda el cliente; con OF cerradas de por medio, lo que quede tras
  // filtrarlas (ver abajo). Pausar (ofIds vacío) no pasa por aquí.
  let ofIdsFichables: string[] = [];
  if (ofIds.length === 0) {
    nuevo = pausar(actual, ahora);
  } else if (body.rol === "plantear" || body.rol === "revisar") {
    // Fallo I-A (revisión Task 6): una OF con la marca «cerrada en RPS»
    // guardada no admite reloj, la mire quien la mire. El candado de
    // cierre-of-en-curso.ts (más abajo) solo dura los segundos que tarda el
    // cierre; la marca guardada es para siempre, y es la que hace falta aquí
    // porque el navegador de quien estaba fichando la OF cuando se cerró
    // puede no haberse enterado todavía: sigue creyendo que la tiene abierta
    // y `ficharOFs` (Board.tsx) reenvía TODO lo que cree tener abierto en
    // cuanto se ficha otra cosa. Sin este filtro, ese reenvío colaría un
    // movimiento "iniciada" detrás del cierre y reabriría la operación en
    // OLANET con la marca diciendo "cerrada".
    //
    // Se descarta solo la OF cerrada y se sigue fichando el resto: la lista
    // que reenvía el navegador no es una elección consciente de esta OF en
    // concreto, es todo lo que tenía abierto, y perder el reloj de las demás
    // OF (que sí se pueden fichar) por una que ya no admite reloj sería más
    // sorprendente para quien está fichando que perder solo esa. Si no queda
    // ninguna fichable, ahí sí se rechaza entero, con 409 como el candado de
    // más abajo.
    const ofIdsBody = ofIds as string[];
    const overlay = leerOverlayDeOfs(ofIdsBody);
    const cerradas = ofIdsBody.filter((id) => overlay.get(id)?.cerradaRps);
    ofIdsFichables = cerradas.length > 0 ? ofIdsBody.filter((id) => !cerradas.includes(id)) : ofIdsBody;
    if (ofIdsFichables.length === 0) {
      return NextResponse.json(
        { error: `La OF ${cerradas[0].split(":")[0]} está dada por terminada en RPS; no se puede fichar en ella.` },
        { status: 409 },
      );
    }
    nuevo = fichar(actual, ofIdsFichables, body.rol as Rol, operarioId, ahora);
  } else {
    return NextResponse.json({ error: "rol inválido" }, { status: 400 });
  }

  // Una OF que se está dando por terminada en RPS no admite reloj: su
  // movimiento de "iniciada" iría detrás del cierre y reabriría la operación
  // (ver cierre-of-en-curso.ts). Pausar sí se puede siempre.
  const enCierre = ofIdsFichables.length > 0 ? ofEnCierre(ofIdsFichables) : null;
  if (enCierre)
    return NextResponse.json(
      { error: `La OF ${enCierre.split(":")[0]} se está dando por terminada en RPS ahora mismo; no se puede fichar en ella.` },
      { status: 409 },
    );

  guardarFichaje(operarioId, nuevo);
  // Quién está fichando qué también se ve en el tablero de los demás. Aquí y no
  // en guardarFichaje: ese lo llama también el latido, cada 30 s por persona,
  // y cada latido haría que todos pidieran el tablero entero.
  marcarCambioTablero();
  // El fichaje pasa a la cola de salida hacia OLANET: líneas de tiempo de los
  // intervalos ya cerrados, y movimientos de fase de todos (un intervalo
  // abierto ya genera su "iniciada"). encolarFichaje no lanza a propósito: que
  // la cola falle no puede impedir que alguien fiche, y los intervalos quedan
  // guardados igual para reintentarlo.
  encolarFichaje(operarioId, nuevo.intervalos);
  return NextResponse.json({ fichaje: nuevo });
}

export async function GET(req: Request) {
  // El parámetro de la URL se conserva: apagado es de donde sale la
  // identidad, igual que en el POST.
  const yo = identidad(req, new URL(req.url).searchParams.get("operarioId"), "tecnico");
  if (yo instanceof NextResponse) return yo;
  // avisoCierre: si el latido dejó de llegar y cerrarFichajesSinLatido()
  // cerró un intervalo suyo mientras no miraba, se entera aquí, al cargar.
  // NO se borra al leerlo: sigue viniendo hasta que el cliente confirme que lo
  // ha enseñado (POST /api/fichaje/aviso-visto). Antes se consumía aquí, y
  // bastaba con que la respuesta se perdiera para que el aviso desapareciera
  // sin que nadie lo viera.
  return NextResponse.json(
    { fichaje: leerFichaje(yo.id), avisoCierre: leerAvisoCierre(yo.id) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
