import { NextResponse } from "next/server";
import { ConflictoAutor, guardarMutacion, leerOverlay } from "@/lib/server/estado-db";
import { cortarFichajeDeOF, leerFichaje } from "@/lib/server/fichaje-db";
import { abierto } from "@/lib/fichaje";
import { prepararPaseRevision } from "@/lib/pase-revision";
import { encolarFinalizacion } from "@/lib/server/olanet-outbox";
import { aplicarOverlay, ESTADOS_OF, type CambioOF } from "@/lib/server/overlay";
import { identidad } from "@/lib/server/sesion";
import { getTablero } from "@/lib/data";
import { pedidoListoParaPasar, puedePasarAProduccion } from "@/lib/fases-tablero";
import { esSeccionId } from "@/lib/secciones";
import { seccionDeOperario } from "@/lib/server/operarios";
import { lanzarPlanteamiento } from "@/lib/server/mandar-planteamiento";
import { leerPersona } from "@/lib/server/personas-db";
import type { DatosCorreo } from "@/lib/correo-planteamiento";
import { esCodigoPedido } from "@/lib/types";
import { codigosOFDelPase } from "@/lib/paso-parcial";

// ─── POST /api/estado ────────────────────────────────────────────────────────
// Persiste una mutación del tablero (asignar, revisor, acción de estado,
// completar pedido). El Board la manda con el resultado ya calculado: cada
// cambio es el snapshot completo de los 4 campos de flujo de la OF.

interface Body {
  seccion?: string;
  operarioId?: string | null;
  motivo?: string;
  cambiosOF?: CambioOF[];
  previosOF?: CambioOF[];
  completarPedidoId?: string;
  ofIdsPedido?: string[];
  /** OFs que dejan de ser de quien las tenía: hay que cerrar el fichaje que
   *  alguien tuviera abierto sobre ellas. */
  cortarFichajeDe?: string[];
  /** Ids que salen de `of_retenida` en la misma transacción. Los manda
   *  "Volver a plantear" (ver Board.tsx `ejecutarAccion`). */
  quitarRetenida?: string[];
  /** Casilla del diálogo de pasar: ausente = imprimir el planteamiento. */
  imprimirPlanteamiento?: boolean;
  /** Ausente = sí. La casilla «Mandar por correo» del diálogo de pasar. */
  mandarCorreo?: boolean;
  correoStock?: boolean;
  reenviarStock?: boolean;
  /** Lo elegido con «Cambiar lo que se imprime y se manda» (ver
   *  `EleccionPase`). Ausente = la norma. */
  planteamiento?: unknown;
  /** Orientación de cada parte del planteamiento y las que se imprimen a mano
   *  (ver `AjustesImpresion`). Ausente = como vienen, y todo solo. */
  impresion?: unknown;
  /** Nota que sale arriba del correo, sin haber cambiado nada más. Con
   *  `planteamiento` manda la nota de dentro. */
  notaCorreo?: unknown;
  /** Una intención, no dos instantáneas que puedan llegar en orden inverso. */
  pasarRevision?: { ofIds: string[]; revisorId: string };
  /** Por pedido, las OF que tenía en pantalla quien le pone autor (ver
   *  `pedido_ofs_vistas`). */
  ofsVistas?: unknown;
}

/** `ofsVistas` del cuerpo, saneado. Solo decide un aviso, así que basta con
 *  que tenga forma y tamaño razonables. */
function ofsVistasValidas(v: unknown): Record<string, string[]> | undefined {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined;
  const salida: Record<string, string[]> = {};
  for (const [pedido, ids] of Object.entries(v).slice(0, 50)) {
    if (pedido.length === 0 || pedido.length > 60 || !Array.isArray(ids)) continue;
    const limpios = ids.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 60).slice(0, 200);
    if (limpios.length > 0) salida[pedido] = limpios;
  }
  return Object.keys(salida).length > 0 ? salida : undefined;
}

function cambioValido(c: unknown): c is CambioOF {
  if (typeof c !== "object" || c === null) return false;
  const x = c as Record<string, unknown>;
  const idOk = typeof x.ofId === "string" && x.ofId.length > 0;
  const nulable = (v: unknown) => v === null || typeof v === "string";
  // Regla dura del dominio: el revisor nunca puede ser el autor de la misma
  // OF. El cliente ya lo impide por varias vías; esto es la última red, para
  // que un estado imposible no llegue a guardarse por un camino que se olvide.
  const rolesDistintos = x.autorId === null || x.autorId !== x.revisorId;
  const cerradaRpsOk =
    x.cerradaRps === undefined ||
    x.cerradaRps === null ||
    (typeof x.cerradaRps === "object" &&
      x.cerradaRps !== null &&
      typeof (x.cerradaRps as Record<string, unknown>).at === "string" &&
      typeof (x.cerradaRps as Record<string, unknown>).por === "string" &&
      ["sombra", "ensayo", "activo"].includes((x.cerradaRps as Record<string, unknown>).modo as string));
  return (
    idOk &&
    nulable(x.autorId) &&
    nulable(x.revisorId) &&
    rolesDistintos &&
    typeof x.estado === "string" &&
    ESTADOS_OF.has(x.estado) &&
    nulable(x.observacion) &&
    cerradaRpsOk
  );
}

export async function POST(req: Request) {
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  let cambios = body.cambiosOF ?? [];
  if (!body.motivo || typeof body.motivo !== "string")
    return NextResponse.json({ error: "Falta motivo" }, { status: 400 });
  let previos = body.previosOF ?? [];
  if (!previos.every(cambioValido))
    return NextResponse.json({ error: "previosOF inválidos" }, { status: 400 });
  if (!cambios.every(cambioValido))
    return NextResponse.json({ error: "cambiosOF inválidos" }, { status: 400 });
  if (cambios.length === 0 && !body.completarPedidoId && !body.pasarRevision)
    return NextResponse.json({ error: "Mutación vacía" }, { status: 400 });
  // Decisión de Iván (Task 14): una OF en revisión SIEMPRE tiene revisor, o
  // vuelve al panel de su autor — nunca se queda en tierra de nadie. El botón
  // de "Pasar a revisión" ya lo exige (PedirRevisor.tsx no deja confirmar sin
  // elegir uno), pero esa es solo la pantalla: sin esta guarda, cualquier
  // llamada a esta ruta que se saltara ese paso —un bug, una prueba, un
  // cliente futuro— podía dejar una OF "por_revisar" sin nadie que la
  // empezara ni la buscara.
  if (cambios.some((c) => c.estado === "por_revisar" && c.revisorId === null))
    return NextResponse.json(
      { error: "Una OF no puede pasar a revisión sin revisor nombrado." },
      { status: 400 },
    );
  // «Dar por terminada en RPS» NO se guarda por aquí: su ruta es POST
  // /api/fases/cerrar-of, que corta el reloj y escribe en RPS ANTES de marcar.
  // Aceptarla aquí dejaría la OF apartada como cerrada sin que RPS se enterase.
  if (body.motivo === "cerrar_en_rps")
    return NextResponse.json({ error: "Dar por terminada en RPS va por su propia ruta." }, { status: 400 });

  // Quién manda esto lo decide identidad(), no el cuerpo. Hasta esta versión el
  // operarioId del cuerpo se creía a pies juntillas, y eso quería decir que
  // cualquiera en la red podía aprobar o devolver firmando con el nombre de
  // otro. Con el login encendido ese campo se ignora; apagado sigue siendo de
  // donde sale, igual que hasta ahora (ver COORDINA_LOGIN en server/sesion.ts).
  const yo = identidad(req, body.operarioId, "tecnico");
  if (yo instanceof NextResponse) return yo;
  const operarioId = yo.id;
  const completarPedidoId =
    typeof body.completarPedidoId === "string" ? body.completarPedidoId : undefined;
  if (body.seccion !== undefined && !esSeccionId(body.seccion)) {
    return NextResponse.json({ error: "Sección inválida." }, { status: 400 });
  }
  const seccion = esSeccionId(body.seccion) ? body.seccion : seccionDeOperario(operarioId);
  let pendientesRevision: string[] = [];
  if (body.pasarRevision) {
    const pase = body.pasarRevision;
    if (body.motivo !== "terminar_planteo" || cambios.length || previos.length || completarPedidoId ||
      !Array.isArray(pase.ofIds) || !pase.ofIds.every((id) => typeof id === "string" && id.length > 0) ||
      typeof pase.revisorId !== "string") {
      return NextResponse.json({ error: "El pase a revisión no es válido." }, { status: 400 });
    }
    const base = await getTablero(seccion);
    // RPS puede tardar: releemos después de la espera. Desde aquí hasta la
    // transacción no hay await; se validan TODAS y se guardan juntas.
    const tablero = aplicarOverlay(base, leerOverlay(seccion));
    if (!tablero.operarios.some((o) => o.id === pase.revisorId)) {
      return NextResponse.json({ error: "Ese compañero ya no está disponible para revisar en esta sección." }, { status: 409 });
    }
    try {
      const preparado = prepararPaseRevision(tablero.pedidos, pase.ofIds, pase.revisorId, operarioId,
        new Set(abierto(leerFichaje(operarioId))?.ofIds ?? []));
      cambios = preparado.cambiosOF;
      previos = preparado.previosOF;
      pendientesRevision = preparado.pendientes;
      body.cortarFichajeDe = cambios.map((c) => c.ofId);
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 409 });
    }
  }
  let ofIdsPedido: string[] | undefined;
  // OF que YA están en 3 en RPS y no hace falta reenviarlo al pasar el pedido:
  // SOLO las cerradas de verdad con "Dar por terminada en RPS" (spec §2,
  // `cerradaRps.modo === "activo"`). Esas no son fichables (`esFichable`, en
  // fichaje.ts), así que nadie ha podido moverlas de 3 desde que se cerraron.
  //
  // Las retenidas "del_pedido" NO se saltan, aunque al recuperar el pedido
  // siguieran aprobadas y terminadas en RPS: una OF aprobada SIN marca sí es
  // fichable. Si alguien le echa tiempo, la cola emite su 1 al abrir y su 2 al
  // parar, y la operación se queda EMPEZADA para Producción; saltarse su 3 la
  // dejaría abierta para siempre, que es justo el arrastre que esta spec viene
  // a eliminar. Mandarlo siempre no duplica: `enviarUno` (olanet-worker.ts)
  // relee el estado y no escribe un 3 sobre un 3. Cuesta una consulta por OF.
  let ofIdsSinFinalizar: Set<string> | undefined;
  // Código del pedido que se pasa, para buscar su planteamiento al final.
  let codigoPedido: string | undefined;
  // Lo que lleva el correo del planteamiento, sacado del pedido que el servidor
  // acaba de releer: nada viene del navegador.
  let datosCorreo: DatosCorreo | undefined;
  let ofsStock: string[] = [];
  if (completarPedidoId) {
    const base = await getTablero(seccion);
    // Releer tras la espera: otra persona puede haber devuelto una OF
    // mientras llegaba RPS. No hay ningún await entre esta lectura y guardar.
    const tablero = aplicarOverlay(base, leerOverlay(seccion));
    const pedido = tablero.pedidos.find((p) => p.id === completarPedidoId);
    if (!pedido || !pedidoListoParaPasar(pedido)) {
      return NextResponse.json({ error: "El pedido todavía no está listo para pasar a Producción." }, { status: 409 });
    }
    // Validar lo que hay guardado, antes de aceptar ningún cambio del cuerpo.
    // Los ids se obtienen del pedido real: el cliente no puede omitir una OF
    // pendiente ni enviar operaciones de otra sección para finalizarlas.
    if (cambios.length) {
      return NextResponse.json({ error: "Aprobar y pasar a Producción son acciones separadas." }, { status: 400 });
    }
    if (!puedePasarAProduccion(pedido, operarioId)) {
      return NextResponse.json({ error: "Solo un autor del pedido puede pasarlo a Producción." }, { status: 403 });
    }
    codigoPedido = pedido.codigo;
    if (body.correoStock === true) ofsStock = codigosOFDelPase(pedido.ofs);
    // Nombre de una persona por su id, para el correo. Una que ya no está
    // (o un id raro) sale como su id antes que desaparecer.
    const nombreDe = (id: string | null) => (id ? leerPersona(id)?.nombre ?? id : null);
    datosCorreo = {
      pedido: pedido.codigo,
      cliente: pedido.cliente,
      autoresPedido: [...new Set(pedido.ofs.filter((of) => of.estado !== "anulada" && !of.ajenaOT)
        .flatMap((of) => of.autorId ? [of.autorId] : []))],
      // Una línea por OF de Oficina Técnica: sin anuladas ni las de taller.
      ofs: pedido.ofs
        .filter((of) => of.estado !== "anulada" && !of.ajenaOT)
        .map((of) => ({
          codigo: of.codigo,
          descripcion: of.descripcion,
          planteoMin: of.tiempoPlanteoMin,
          autor: nombreDe(of.autorId),
          autorId: of.autorId,
          revisionMin: of.tiempoRevisionMin,
          revisor: nombreDe(of.revisorId),
        })),
      pasadoPor: nombreDe(operarioId) ?? operarioId,
    };
    ofIdsPedido = pedido.ofs.filter((of) => of.estado !== "anulada" && !of.ajenaOT && !of.detenida).map((of) => of.id);
    // Task 9, Step 4 (spec §2, "Al pasar el pedido no se reenvía el cierre"):
    // una OF cerrada de verdad en RPS ("activo") no manda su 3 otra vez —ya
    // está escrito, y desde entonces no se puede fichar en ella—. Una cerrada
    // en sombra o ensayo SÍ lo manda: nunca llegó a escribirse.
    ofIdsSinFinalizar = new Set(
      pedido.ofs.filter((of) => of.cerradaRps?.modo === "activo").map((of) => of.id),
    );
  }

  // La marca «cerrada en RPS» NO la decide el cliente en esta ruta. Solo la
  // pone /api/fases/cerrar-of, y solo la quita "Volver a plantear". En el
  // resto se copia la que ya hay guardada, por dos motivos:
  //  · que nadie cuele una marca a mano sin haber escrito en RPS;
  //  · que un navegador sin refrescar (que aún no sabe de la marca) no la
  //    borre al repartir el pedido: `guardarMutacion` escribe NULL si el
  //    cambio no la trae.
  const guardadas = leerOverlay(seccion).ofs;
  // Compatibilidad con una pestaña antigua: su POST de «revisor» podía llegar
  // DESPUÉS del pase y reponer el planteo. Una foto atrasada no deshace un pase.
  if (body.motivo === "revisor" && cambios.some((c) => {
    const actual = guardadas.get(c.ofId);
    return actual && actual.estado !== c.estado;
  })) {
    return NextResponse.json({ error: "La OF ha cambiado mientras elegías revisor. Actualiza la ficha." }, { status: 409 });
  }
  const esVolverAPlantear = body.motivo === "volver_a_plantear";

  // Fallo I-B (revisión Task 6): una OF ya cerrada en RPS no puede cambiar de
  // estado por NINGUNA otra vía. "Quitar autor" manda TODAS las OF del
  // pedido a este endpoint de un golpe (Board.tsx moverOFs), y sin esta
  // guarda una cerrada se quedaba en "pendiente" o "en_curso" sin marca
  // dueña de ninguna acción: no sale "Volver a plantear" (exige "aprobada"),
  // no sale "Dar por terminada" (ya tiene marca), no se puede fichar, y el
  // pedido se queda sin poder pasar. Se descarta solo el cambio de esa OF —
  // queda tal cual estaba— y se sigue aplicando el resto del lote: quitar
  // autor a un pedido con una OF cerrada de por medio no puede tumbar el
  // reparto de las demás.
  const cerradas = new Set(
    cambios
      .filter((c) => guardadas.get(c.ofId)?.cerradaRps && !esVolverAPlantear)
      .map((c) => c.ofId),
  );
  const cambiosAplicables = cambios.filter((c) => !cerradas.has(c.ofId));
  const previosAplicables = previos.filter((p) => !cerradas.has(p.ofId));
  const cambiosConMarca: CambioOF[] = cambiosAplicables.map((c) => ({
    ...c,
    cerradaRps: esVolverAPlantear ? null : (guardadas.get(c.ofId)?.cerradaRps ?? null),
  }));

  // Dos personas cogiendo lo mismo: gana la primera. A cada OF a la que este
  // cambio le PONE autor se le exige que siga siendo de quien el navegador
  // creía (nadie, o el compañero al que se la coges a sabiendas). Si mientras
  // tanto la ha cogido otro, no se guarda nada. Sin esto ganaba el último, y
  // el primero se enteraba al rato viendo otro nombre en su pedido.
  const previoDe = new Map(previosAplicables.map((p) => [p.ofId, p]));
  const autorEsperado: Record<string, string | null> = {};
  for (const c of cambiosConMarca) {
    const p = previoDe.get(c.ofId);
    if (p && c.autorId !== null && c.autorId !== p.autorId) autorEsperado[c.ofId] = p.autorId;
  }

  try {
    guardarMutacion({
      operarioId,
      motivo: body.motivo,
      cambiosOF: cambiosConMarca,
      previosOF: previosAplicables,
      autorEsperado: Object.keys(autorEsperado).length > 0 ? autorEsperado : undefined,
      completarPedidoId,
      seccion,
      ofIdsPedido,
      // Solo si de verdad se pone autor a algo: es lo que dice «estas OF las
      // tenía en pantalla quien cogió el pedido».
      ofsVistas: cambiosConMarca.some((c) => c.autorId !== null) ? ofsVistasValidas(body.ofsVistas) : undefined,
      // Igual que la marca: "quitarRetenida" solo lo manda "Volver a plantear"
      // (ver Board.tsx ejecutarAccion). Aceptarlo con cualquier otro motivo
      // dejaría sacar una OF de `of_retenida` —y perder su sitio en el
      // tablero en cuanto RPS deje de traerla— sin que de verdad se haya
      // vuelto a plantear nada.
      quitarRetenida: esVolverAPlantear && Array.isArray(body.quitarRetenida)
        ? body.quitarRetenida.filter((x): x is string => typeof x === "string" && x.length > 0)
        : undefined,
    });
  } catch (e) {
    if (e instanceof ConflictoAutor) {
      const conflictos = e.conflictos.map((c) => ({ ...c, nombre: leerPersona(c.autorId)?.nombre ?? c.autorId }));
      return NextResponse.json({ error: e.message, conflictos }, { status: 409 });
    }
    if (!body.pasarRevision) throw e;
    console.error("[estado] no se pudo guardar el pase a revisión:", e);
    return NextResponse.json({ error: "No se ha podido guardar el pase a revisión. Ninguna OF se ha enviado; vuelve a intentarlo." }, { status: 500 });
  }

  // Soltar una OF cierra el fichaje de quien la tenía. NO lo puede hacer su
  // navegador: puede estar en otro equipo o con la app cerrada, así que lo
  // hace el servidor con su reloj, que es la hora oficial de todo el fichaje.
  const cortar = ofIdsPedido ?? (Array.isArray(body.cortarFichajeDe)
    ? body.cortarFichajeDe.filter((x): x is string => typeof x === "string" && x.length > 0)
    : []);
  if (cortar.length > 0) {
    const ahora = new Date().toISOString();
    // Cada corte va en su propio try: si uno falla, los demás se intentan
    // igual, y ninguno tumba la respuesta. El corte es un efecto secundario y
    // la mutación ya está guardada, así que un 500 aquí solo haría reintentar
    // algo que ya se hizo. Además hay red de seguridad: cortarFichajeDeOF no
    // registra latido del afectado (el guardado lo provoca otra persona), así
    // que si su fichaje se queda abierto, cerrarFichajesSinLatido lo cierra
    // dentro de la tolerancia del latido.
    for (const ofId of cortar) {
      try {
        cortarFichajeDeOF(ofId, ahora);
      } catch (e) {
        console.error("[estado] no se pudo cortar el fichaje de la OF", ofId, ":", e);
      }
    }
  }

  // Pasar el pedido a Producción es lo que da las fases por terminadas en
  // OLANET (IdEstadoOF = 3): el fichaje por sí solo nunca finaliza nada. Va
  // después de guardar y sin bloquear la respuesta — encolarFinalizacion no
  // lanza, y si algo falla el pedido queda "interrumpido" en vez de
  // "finalizado", que se ve y se puede volver a pasar.
  if (completarPedidoId) {
    // Solo se saltan el 3 las cerradas en "activo" (sección 2 de la spec): en
    // RPS ya están terminadas y desde entonces no se puede fichar en ellas.
    // Todo lo demás lo manda, incluidas las que volvieron "del_pedido" al
    // recuperar el pedido: esas sí se pueden fichar, y si alguien les echó
    // tiempo su operación quedó empezada y hay que cerrarla. `ofIdsPedido` SÍ
    // las sigue incluyendo a todas —esa lista es la que evita que
    // `aplicarOverlay` reabra el pedido (overlay.ts:101-108).
    const aFinalizar = ofIdsSinFinalizar
      ? (ofIdsPedido ?? []).filter((id) => !ofIdsSinFinalizar!.has(id))
      : ofIdsPedido ?? [];
    encolarFinalizacion(aFinalizar, operarioId);
    // El planteamiento sale solo en Producción y por correo (specs 2026-10-13
    // y 2026-10-14). Solo OT, y lo decide aquí el servidor: vuelve a buscar el
    // PDF en vez de fiarse de lo que vio el navegador. Nunca tumba el pase:
    // imprimir y mandar el correo son lo de después, el pedido ya está pasado.
    if (seccion === "ot" && codigoPedido && esCodigoPedido(codigoPedido)) {
      lanzarPlanteamiento(codigoPedido, operarioId, datosCorreo, body, ofsStock);
    }
  }
  return NextResponse.json(body.pasarRevision
    ? { ok: true, cambiosOF: cambiosConMarca, pendientes: pendientesRevision }
    : { ok: true });
}
