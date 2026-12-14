import { hayCambio } from "../pedido-scan";
import { getDb } from "./estado-db";

// ─── Vigilancia del PDF de cada pedido (SQLite propio) ───────────────────────
// La tabla se crea en estado-db.ts, con el resto del esquema.
//
// Quién registra a quién: los pedidos entran aquí desde `getTablero()`, que ya
// los tiene cargados. Así el vigilante NO necesita preguntarle a RPS quién está
// vivo —esa consulta tarda de 7 a 15 s— y se limita a mirar el disco de lo que
// ya está apuntado.
//
// Los pedidos no se borran de aquí al salir del tablero: la marca de "visto"
// tiene que sobrevivir al paso al Historial, igual que las notas. Son unas
// pocas filas de texto al año.

interface Fila {
  pedido: string;
  mtime_actual: number | null;
  huella_actual: string | null;
  huella_vista: string | null;
}

/** Lo que el vigilante acaba de ver en el disco. */
export interface Vistazo {
  /** mtime del PDF, o null si no está o no se pudo mirar. */
  mtimeMs: number | null;
  /** Huella (sha1) del contenido. null cuando NO se ha calculado —el mtime no
   *  había cambiado, así que no hacía falta leerse los megas por red— o cuando
   *  no se pudo leer el fichero. */
  huella: string | null;
}

/** El último mtime que se le vio a este parte, para decidir si hace falta
 *  volver a calcular la huella. null = nunca se ha mirado.
 *
 *  Existe para no leer el fichero entero en cada vuelta: el mtime sale de un
 *  `stat` y la huella de traerse los megas por red. */
export function mtimeConocido(pedido: string): number | null {
  const f = getDb()
    .prepare("SELECT mtime_actual FROM pedido_scan WHERE pedido = ?")
    .get(pedido) as { mtime_actual: number | null } | undefined;
  return f?.mtime_actual ?? null;
}

/** Apunta estos pedidos para que el vigilante les mire el PDF.
 *
 *  `ON CONFLICT DO NOTHING`: los que ya están se dejan como están. Sin eso,
 *  cada vuelta del tablero (cada 30 s) borraría las marcas de "visto" y el
 *  aviso no se apagaría nunca. */
export function registrarPedidos(codigos: readonly string[], ahora = new Date().toISOString()) {
  if (codigos.length === 0) return;
  const db = getDb();
  const stmt = db.prepare(
    `INSERT INTO pedido_scan (pedido, registrado_at) VALUES (?, ?)
     ON CONFLICT(pedido) DO NOTHING`,
  );
  db.transaction(() => {
    for (const c of codigos) stmt.run(c, ahora);
  })();
}

/** Un pedido tal y como está en el tablero de una lista: lo que hay que
 *  recordar de él para cuando salga. */
export interface PedidoVivo {
  codigo: string;
  /** Quién lleva sus OF no anuladas. Vacío = nadie todavía. */
  autores: readonly string[];
}

/** Cada cuánto se refresca, como mucho, la hora de «visto vivo» de un pedido
 *  que no ha cambiado de autores. El tablero da una vuelta cada 30 s con unos
 *  81 pedidos: apuntarla en todas serían 81 escrituras cada media vuelta de
 *  reloj para una ventana que se mide en meses. */
const REFRESCO_VIVO_MS = 60 * 60_000;

/** Apunta los pedidos que esta lista tiene vivos, con sus autores.
 *
 *  Es lo que permite avisar del parte re-escaneado cuando el pedido YA NO está
 *  en el tablero (pasado a Producción): para entonces el tablero no sabe nada
 *  de él, y preguntarle a RPS por sus OF en cada vuelta tardaría de 7 a 15 s.
 *  Lo que se guarda es la última foto que se le vio vivo.
 *
 *  Solo escribe si cambian los autores o si la hora guardada tiene más de una
 *  hora: en una vuelta normal no toca nada. */
export function registrarVivosDeSeccion(
  seccion: string,
  pedidos: readonly PedidoVivo[],
  ahora = new Date().toISOString(),
): void {
  if (pedidos.length === 0) return;
  const db = getDb();
  const caduca = new Date(Date.parse(ahora) - REFRESCO_VIVO_MS).toISOString();
  const stmt = db.prepare(
    `INSERT INTO pedido_scan_seccion (pedido, seccion, autores, vivo_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(pedido, seccion) DO UPDATE
        SET autores = excluded.autores, vivo_at = excluded.vivo_at
      WHERE pedido_scan_seccion.autores <> excluded.autores
         OR pedido_scan_seccion.vivo_at < ?`,
  );
  db.transaction(() => {
    for (const p of pedidos) {
      const autores = JSON.stringify([...new Set(p.autores)].sort());
      stmt.run(p.codigo, seccion, autores, ahora, caduca);
    }
  })();
}

/** Cuánto tiempo se sigue vigilando el parte de un pedido después de verlo
 *  vivo por última vez: seis meses. Pasado eso, un re-escaneo ya no es
 *  trabajo de OT, y sin tope la cola crecería sin fin —con miles de filas, a
 *  un pedido le tocaría su vistazo cada varias horas—. */
export const VENTANA_VIGILANCIA_DIAS = 183;

/** Desde cuándo cuenta un pedido como vigilable, para `pedidosParaRevisar`. */
export function desdeVigilancia(ahora = new Date()): string {
  return new Date(ahora.getTime() - VENTANA_VIGILANCIA_DIAS * 86_400_000).toISOString();
}

/** Los pedidos a los que les toca vistazo, del más antiguo sin revisar al más
 *  reciente. Los que nunca se han mirado van primero (`revisado_at` nulo).
 *
 *  Va con tope porque cada uno cuesta un `stat` contra el share por red: es
 *  mejor mirar unos pocos a menudo que los 81 de golpe y dejar el disco
 *  ocupado.
 *
 *  Con `desde`, solo los que se vieron vivos desde entonces (ver
 *  `VENTANA_VIGILANCIA_DIAS`): la última vez que salieron en el tablero de
 *  alguna lista, o, si eso no consta —los apuntados antes de guardarlo—, cuando
 *  entraron en la vigilancia. */
export function pedidosParaRevisar(limite: number, desde: string | null = null): string[] {
  const db = getDb();
  if (desde === null) {
    return (
      db
        .prepare(
          `SELECT pedido FROM pedido_scan
            ORDER BY revisado_at IS NOT NULL, revisado_at
            LIMIT ?`,
        )
        .all(limite) as { pedido: string }[]
    ).map((f) => f.pedido);
  }
  return (
    db
      .prepare(
        `SELECT p.pedido FROM pedido_scan p
          WHERE COALESCE(
                  (SELECT MAX(s.vivo_at) FROM pedido_scan_seccion s WHERE s.pedido = p.pedido),
                  p.registrado_at
                ) >= ?
          ORDER BY p.revisado_at IS NOT NULL, p.revisado_at
          LIMIT ?`,
      )
      .all(desde, limite) as { pedido: string }[]
  ).map((f) => f.pedido);
}

/** El parte re-escaneado de un pedido que ya no está vivo en esta lista. */
export interface PartePasado {
  codigo: string;
  /** La huella del escaneo sin dar por visto: distingue uno del siguiente. */
  marca: string;
  /** Quién llevaba sus OF la última vez que se le vio vivo. */
  autores: string[];
}

/** Los partes re-escaneados y sin dar por visto de pedidos que estuvieron en
 *  esta lista y ya no están vivos en ella (`vivos`: los códigos que el tablero
 *  trae ahora sin pasar). Dentro de la misma ventana que la vigilancia.
 *
 *  Solo SQLite, y solo las filas con aviso pendiente: corre en cada vuelta del
 *  tablero. */
export function partesPasadosDeSeccion(
  seccion: string,
  vivos: ReadonlySet<string>,
  desde: string,
): PartePasado[] {
  const filas = getDb()
    .prepare(
      `SELECT s.pedido, p.huella_actual, s.autores
         FROM pedido_scan_seccion s
         JOIN pedido_scan p ON p.pedido = s.pedido
        WHERE s.seccion = ? AND s.vivo_at >= ?
          AND p.huella_vista IS NOT NULL AND p.huella_actual IS NOT NULL
          AND p.huella_actual <> p.huella_vista`,
    )
    .all(seccion, desde) as { pedido: string; huella_actual: string; autores: string }[];
  return filas
    .filter((f) => !vivos.has(f.pedido))
    .map((f) => ({ codigo: f.pedido, marca: f.huella_actual.slice(0, 12), autores: leerAutores(f.autores) }));
}

function leerAutores(json: string): string[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** ¿Tiene este pedido el parte re-escaneado sin dar por visto? Para la ficha
 *  del Historial, que se abre de uno en uno. */
export function parteSinVer(pedido: string): boolean {
  return (
    getDb()
      .prepare(
        `SELECT 1 FROM pedido_scan
          WHERE pedido = ? AND huella_vista IS NOT NULL AND huella_actual IS NOT NULL
            AND huella_actual <> huella_vista`,
      )
      .get(pedido) !== undefined
  );
}

/** Guarda lo que el vigilante acaba de ver en el disco.
 *
 *  Devuelve `true` SOLO cuando el CONTENIDO del parte ha cambiado, que es
 *  cuando el vigilante escribe la nota del hilo. Un mtime nuevo con el mismo
 *  contenido —el proceso del share re-copiando el fichero cada media hora— no
 *  es noticia y no escribe nada.
 *
 *  El primer vistazo a un pedido fija las dos huellas iguales y no avisa (ver
 *  `hayCambio`): si no, al desplegar esto saltarían de golpe los avisos de
 *  todos los pedidos vivos. */
export function anotarVistazo(
  pedido: string,
  vistazo: Vistazo,
  ahora = new Date().toISOString(),
): boolean {
  const db = getDb();
  const previo = db
    .prepare(
      `SELECT pedido, mtime_actual, huella_actual, huella_vista
         FROM pedido_scan WHERE pedido = ?`,
    )
    .get(pedido) as Fila | undefined;
  if (!previo) return false;

  const soloApuntarQueSeMiro = () => {
    db.prepare(`UPDATE pedido_scan SET revisado_at = ? WHERE pedido = ?`).run(ahora, pedido);
    return false;
  };

  // Sin PDF (todavía sin escanear, o el share caído) no se toca la referencia:
  // solo se apunta que se miró. Poner las marcas a cero aquí haría que, al
  // volver el fichero, pareciera un cambio y avisara sin motivo.
  if (vistazo.mtimeMs === null) return soloApuntarQueSeMiro();

  // Sin huella hay dos casos, y se responden igual: no mover la referencia.
  //   · El mtime no había cambiado y por eso no se calculó: el contenido
  //     guardado ya es el bueno, no hay nada que anotar.
  //   · El mtime cambió pero el fichero no se pudo leer: no se sabe si hay
  //     noticia, así que no se inventa ninguna. La siguiente vuelta reintenta.
  if (vistazo.huella === null) return soloApuntarQueSeMiro();

  const esElPrimero = previo.huella_vista === null;
  db.prepare(
    `UPDATE pedido_scan
        SET mtime_actual = ?,
            huella_actual = ?,
            huella_vista = COALESCE(huella_vista, ?),
            revisado_at = ?
      WHERE pedido = ?`,
  ).run(vistazo.mtimeMs, vistazo.huella, vistazo.huella, ahora, pedido);

  if (esElPrimero) return false;
  // La referencia para la NOTA es lo ultimo que vio el vigilante, no lo ultimo
  // que dio por visto una persona: dos re-escaneos seguidos sin que nadie mire
  // el aviso son dos noticias, y el hilo tiene que guardar las dos.
  //
  // El distintivo del tablero es otra cosa y va por `huella_vista`: lo pinta
  // `pedidosCambiados()` y lo apaga `marcarVisto` igualando las dos huellas.
  return hayCambio({
    pedido: previo.pedido,
    huellaVista: previo.huella_actual,
    huellaActual: vistazo.huella,
  });
}

/** Los pedidos con el parte re-escaneado y todavía sin dar por visto.
 *
 *  Es lo que pinta el distintivo, y lo lee `getTablero()` en cada vuelta, así
 *  que la comparación va en SQL y no trayéndose la tabla entera. */
export function pedidosCambiados(): Set<string> {
  return new Set(marcasDeCambiados().keys());
}

/** Lo mismo, con la huella del escaneo que está sin dar por visto.
 *
 *  La huella es lo que distingue un re-escaneo del siguiente: la campana de
 *  cada persona se apaga por ella (ver `parteNuevo` en lib/notificaciones.ts),
 *  así que quien quitó el aviso de ayer se entera igual del de hoy. */
export function marcasDeCambiados(): Map<string, string> {
  return new Map(
    (
      getDb()
        .prepare(
          `SELECT pedido, huella_actual FROM pedido_scan
            WHERE huella_vista IS NOT NULL AND huella_actual IS NOT NULL
              AND huella_actual <> huella_vista`,
        )
        .all() as { pedido: string; huella_actual: string }[]
    ).map((f) => [f.pedido, f.huella_actual]),
  );
}

/** Da por visto el parte nuevo. Apaga el DISTINTIVO del pedido para todos (el
 *  de la fila y el de la ficha): quien lo mira, lo mira por el equipo. La
 *  campana es otra cosa y va por persona, en el navegador de cada uno. La nota
 *  del hilo se queda: ese es el registro permanente. */
export function marcarVisto(pedido: string, ahora = new Date().toISOString()): boolean {
  return (
    getDb()
      .prepare(
        `UPDATE pedido_scan
            SET huella_vista = huella_actual, mtime_visto = mtime_actual, revisado_at = ?
          WHERE pedido = ? AND huella_actual IS NOT NULL`,
      )
      .run(ahora, pedido).changes > 0
  );
}
