import type { Tablero } from "../data";
import type { EstadoOF, Situacion } from "../types";
import type { InfoDevolucion } from "../devolucion";

// ─── Overlay: lo que CoordinaOT sabe y RPS no ────────────────────────────────
// PASAR A PRODUCCIÓN NO ES PARA SIEMPRE. La marca de completado se guarda por
// PEDIDO, y RPS puede habilitar una OF nueva en un pedido que ya se dio por
// terminado — pasa cuando el cliente añade trabajo y vuelven a escanear el
// parte. Con la marca mandando sola, ese pedido se quedaba en "Pasados a
// Producción" con una OF que nadie había hecho, sin autor y sin que nadie la
// viera (el caso AR.26.03914).
//
// Así que "completado" se DEDUCE: es completado si se pasó Y no le queda
// trabajo de OT por hacer. Si aparece una OF nueva, el pedido vuelve al
// tablero marcado con `reabiertoPor`. Aprobarla NO lo vuelve a pasar: hace
// falta pulsar «Pasar» otra vez. La marca se guarda por pedido Y sección.
// RPS es la fuente de los DATOS del trabajo (pedidos, OFs, tiempos, material);
// el overlay es la fuente del FLUJO de OT: quién plantea, quién revisa, en qué
// estado del ciclo está cada OF y qué pedidos se dieron por completados.
// Se guarda en SQLite (estado-db.ts) y aquí solo vive la fusión pura, para
// poder testearla sin base de datos.

export interface CambioOF {
  /** Hora persistida por el servidor, nunca tomada del cliente. */
  actualizadoAt?: string;
  ofId: string;
  autorId: string | null;
  revisorId: string | null;
  estado: EstadoOF;
  observacion: string | null;
  /** Ver `OF.revisada`. Lo pone el SERVIDOR, no el cliente: se enciende solo
   *  cuando el estado que llega es `en_revision` y nunca se apaga (ver
   *  `guardarMutacion`). Va aquí para poder devolverlo al leer el overlay. */
  revisada?: boolean;
  /** Ver `OF.cerradaRps`. `undefined` = no se toca (compatibilidad con
   *  `CambioOF` construidos antes de esta marca, en tests y en cualquier
   *  llamador que aún no la conozca: `guardarMutacion` los trata como "sin
   *  marca"). `null` = se guarda SIN marca a propósito — lo manda
   *  "Volver a plantear" y "Recuperar un pedido". */
  cerradaRps?: {
    at: string;
    por: string;
    modo: "sombra" | "ensayo" | "activo";
    gemelaSinEscribir?: string;
  } | null;
}

export interface Overlay {
  /** Por id de OF. La existencia de fila = "esta OF la gestiona CoordinaOT":
   *  sus 4 campos sustituyen SIEMPRE a los derivados de RPS. */
  ofs: Map<string, CambioOF>;
  /** Ids de pedido marcados como completados (pasados a Producción). */
  pedidosCompletados: Set<string>;
  pasos?: ReadonlyMap<string, { at: string; ofIds?: readonly string[] }>;
  /** Pedidos que se volvieron a plantear desde el Historial y siguen sin
   *  pasarse otra vez (filas `recuperada` de `of_retenida`). */
  recuperados?: ReadonlySet<string>;
  /** Por id de OF, solo las que tienen una corrección que enseñar: quién la
   *  devolvió, cuándo, en qué vuelta va y qué lleva marcado el autor. */
  devoluciones?: ReadonlyMap<string, InfoDevolucion>;
  /** Por pedido, las OF que tenía en pantalla quien le puso autor
   *  (`pedido_ofs_vistas`). Lo que no está aquí llegó después. */
  ofsVistas?: ReadonlyMap<string, ReadonlySet<string>>;
}

export const ESTADOS_OF: ReadonlySet<string> = new Set([
  "pendiente",
  "en_curso",
  "por_revisar",
  "en_revision",
  "aprobada",
  "devuelta",
  "anulada",
]);

/** ¿Esta OF es trabajo de OT que todavía está por hacer?
 *
 *  Las anuladas no cuentan (ese trabajo se decidió no hacerlo) ni las ajenas a
 *  OT (no son nuestras). Del resto, solo `aprobada` está terminada: una OF
 *  pendiente, en curso, por revisar, en revisión o devuelta es trabajo vivo. */
function pendienteDeOT(of: { estado: string; ajenaOT?: boolean }): boolean {
  if (of.ajenaOT) return false;
  return of.estado !== "aprobada" && of.estado !== "anulada";
}

/** La situación que se enseña, que NO es la marca guardada.
 *
 *  Reabierto manda sobre completado, y se dice aquí en vez de en una condición
 *  suelta: un pedido reabierto tiene que salir del cajón de "pasados" pase lo
 *  que pase, también si la situación que traía ya venía en completado. Hoy RPS
 *  no la manda así nunca —siempre llega "procesado"—, pero de eso depende que
 *  un pedido con trabajo sin hacer no se quede escondido, y no puede depender
 *  de un detalle de otro fichero. */
function situacionDe(traida: Situacion, completado: boolean, reabierto: boolean): Situacion {
  if (reabierto) return traida === "completado" ? "procesado" : traida;
  return completado ? "completado" : traida;
}

/** "0231998" de "0231998:5": la orden sin la tarea. */
const ordenDe = (ofId: string) => ofId.split(":")[0];

/** Las órdenes que tienen alguna tarea ya aprobada aquí, con el id de esa
 *  tarea. Para reconocer el resto de «plantear en taller» (ver abajo). */
function ordenesAprobadas(overlay: Overlay): Map<string, Set<string>> {
  const salida = new Map<string, Set<string>>();
  for (const c of overlay.ofs.values()) {
    if (c.estado !== "aprobada") continue;
    const orden = ordenDe(c.ofId);
    salida.set(orden, (salida.get(orden) ?? new Set()).add(c.ofId));
  }
  return salida;
}

/** Fusión pura tablero (mock o RPS) + overlay. No muta la entrada. */
export function aplicarOverlay(tablero: Tablero, overlay: Overlay): Tablero {
  if (overlay.ofs.size === 0 && overlay.pedidosCompletados.size === 0)
    return tablero;
  const aprobadas = ordenesAprobadas(overlay);
  return {
    operarios: tablero.operarios,
    pedidos: tablero.pedidos.map((p) => {
      const completado = overlay.pedidosCompletados.has(p.id);
      const ofs = p.ofs.map((of) => {
        const o = overlay.ofs.get(of.id);
        const fusionada = !o ? of : {
          ...of,
          autorId: o.autorId,
          revisorId: o.revisorId,
          estado: o.estado,
          // La nota de RPS se colaba en `observacion` y el primer cambio la
          // guardaba aquí (el snapshot manda la OF entera). Si lo guardado es
          // la nota de RPS tal cual, no es una devolución: se descarta.
          observacion:
            o.observacion && o.observacion.trim() !== of.notasRps ? o.observacion : undefined,
          revisada: o.revisada ?? false,
          cerradaRps: o.cerradaRps ?? undefined,
          // Se deduce abajo en cada fusión: /api/estado fusiona dos veces, y
          // la marca de la primera no puede sobrevivir a un cambio posterior.
          pasada: undefined,
          devolucion: overlay.devoluciones?.get(of.id),
        };
        // EL RESTO DE «PLANTEAR EN TALLER». Un toldo de fachada trae dos
        // tareas de OT, y cuando la del archivo de corte llega al 100 % RPS
        // solo manda esta. Si aquí ya se dio el planteo por terminado —el
        // pedido se pasó, o la otra tarea de la orden está aprobada— no queda
        // nada que hacer y se trata como las de taller: ni ocupa sitio ni
        // reabre el pedido. Si el planteo sigue a medias no se toca, que es
        // por donde se sigue fichando (AR.26.04714, 05/10/2026).
        //
        // Solo mientras esté sin empezar: si alguien ya trabajó en ella, es
        // trabajo y esconderla sería mentir.
        const resto =
          fusionada.plantearEnTaller === true &&
          fusionada.estado === "pendiente" &&
          (completado || [...(aprobadas.get(ordenDe(of.id)) ?? [])].some((id) => id !== of.id));
        return resto ? { ...fusionada, ajenaOT: true } : fusionada;
      });
      // Solo en los pasados: en un pedido normal, tener OF sin hacer es lo
      // esperado y no significa nada.
      const paso = overlay.pasos?.get(p.id);
      const reabiertoPor = completado ? ofs.filter((of) => {
        if (of.ajenaOT || of.estado === "anulada") return false;
        const actualizada = overlay.ofs.get(of.id)?.actualizadoAt;
        return pendienteDeOT(of) || Boolean(paso && (
          (actualizada && actualizada > paso.at) ||
          (paso.ofIds && !paso.ofIds.includes(of.id))
        ));
      }).map((of) => of.id) : [];

      // Se puede devolver al Historial sin pasarlo (ver api/historial/
      // [pedido]/devolver): sobre todo si Producción lo detuvo después.
      const recuperado = reabiertoPor.length > 0 && overlay.recuperados?.has(p.id) === true;

      // El pedido sigue vivo solo por lo que Producción tiene detenido: lo ya
      // pasado no vuelve a la columna de su autor como «Listo para pasar»
      // (AR.26.06168, 30/12/2026). Al liberar la detenida, vuelve a contar.
      const soloDetenidas =
        !recuperado && reabiertoPor.length > 0 &&
        ofs.every((of) => !reabiertoPor.includes(of.id) || of.detenida === true);
      const ofsFinales = soloDetenidas
        ? ofs.map((of) =>
            of.estado === "aprobada" && !of.ajenaOT && !reabiertoPor.includes(of.id) && overlay.ofs.has(of.id)
              ? { ...of, pasada: true }
              : of)
        : ofs;

      // OF que llegaron DESPUÉS de que alguien cogiera el pedido: no estaban
      // en su pantalla al asignarlo. Solo en los vivos (los pasados ya tienen
      // `reabiertoPor`) y solo si el pedido sigue teniendo autor: si no, es
      // un pedido libre más y la bandeja ya lo dice.
      const vistas = completado ? undefined : overlay.ofsVistas?.get(p.id);
      const ofsLlegadas = vistas && ofs.some((of) => of.autorId !== null && of.estado !== "anulada")
        ? ofs.filter((of) =>
            !vistas.has(of.id) && of.autorId === null && !of.ajenaOT && !of.cerradaRps &&
            of.estado !== "anulada" && of.estado !== "aprobada",
          ).map((of) => of.id)
        : [];

      if (!completado && ofsLlegadas.length === 0 && ofs.every((of, i) => of === p.ofs[i])) return p;
      return {
        ...p,
        situacion: situacionDe(p.situacion, completado, reabiertoPor.length > 0),
        ...(reabiertoPor.length > 0 ? { reabiertoPor } : {}),
        ...(recuperado ? { recuperado } : {}),
        ...(ofsLlegadas.length > 0 ? { ofsLlegadas } : {}),
        ofs: ofsFinales,
      };
    }),
  };
}
