import Database from "better-sqlite3";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { ESTADOS_OF, type CambioOF, type Overlay } from "./overlay";
import { claveDeCausa, correccionDe, huellaNota, type InfoDevolucion } from "../devolucion";
import type { MarcaRectificado } from "../rectificados";
import type { FilaOverlayConSeccion, FilaOverlayOf } from "@/lib/integracion";
import type { MovimientoRegistrado } from "../metricas";
import { SECCION_POR_DEFECTO, seccionDeRecurso, type SeccionId } from "../secciones";
import { condicionMetricasSeccionSql, seccionConocidaDeOperario, seccionDeOperario } from "./operarios";
import { marcarCambioTablero } from "./cambios-tablero";
import type { AccionRecorrido, FichajeRecorrido } from "../recorrido-historial";

// ─── BD propia de CoordinaOT (SQLite) ────────────────────────────────────────
// Guarda el estado del flujo de OT que RPS no conoce. Fichero único en
// COORDINA_DB_PATH (por defecto ./data/coordina.db); backup = copiar fichero.
// SOLO servidor. WAL para que lecturas y escrituras no se bloqueen entre sí.

const DB_PATH =
  process.env.COORDINA_DB_PATH ?? path.join(process.cwd(), "data", "coordina.db");

declare global {
  // Reutiliza la conexión entre recargas de módulo (HMR en dev).
  var __coordinaDb: Database.Database | undefined;
}

function abrir(): Database.Database {
  if (globalThis.__coordinaDb) return globalThis.__coordinaDb;
  mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS of_overlay (
      of_id       TEXT PRIMARY KEY,
      autor_id    TEXT,
      revisor_id  TEXT,
      estado      TEXT NOT NULL,
      observacion TEXT,
      updated_at  TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pedido_overlay (
      pedido_id  TEXT PRIMARY KEY,
      completado INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS nota_pedido (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      pedido      TEXT NOT NULL,
      operario_id TEXT NOT NULL,
      texto       TEXT NOT NULL,
      creado_at   TEXT NOT NULL,
      editado_at  TEXT,
      borrado_at  TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_nota_pedido ON nota_pedido(pedido);
    CREATE TABLE IF NOT EXISTS pedido_scan (
      pedido        TEXT PRIMARY KEY,
      -- mtime del PDF que alguien ya dio por visto: la referencia contra la
      -- que se compara. NULL mientras no se haya mirado el fichero ni una vez.
      mtime_visto   INTEGER,
      -- Último mtime que vio el vigilante.
      mtime_actual  INTEGER,
      -- Cuándo entró este pedido en la lista de vigilados.
      registrado_at TEXT NOT NULL,
      -- Cuándo se le miró el PDF por última vez (haya cambiado o no): es lo
      -- que ordena a quién le toca el siguiente vistazo.
      revisado_at   TEXT,
      -- Huella (sha1) del CONTENIDO del PDF. Es la señal de verdad: el mtime
      -- solo dice si hay que volver a calcularla. Ver scan-db.ts.
      huella_actual TEXT,
      -- La huella que alguien ya dio por vista.
      huella_vista  TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_pedido_scan_revisado ON pedido_scan(revisado_at);
    -- En qué lista estuvo vivo cada pedido, cuándo se le vio por última vez y
    -- quién llevaba sus OF entonces. Es lo que queda cuando sale del tablero:
    -- a quién avisar si le re-escanean el parte ya pasado, y hasta cuándo
    -- vigilarlo. Ver scan-db.ts.
    CREATE TABLE IF NOT EXISTS pedido_scan_seccion (
      pedido  TEXT NOT NULL,
      seccion TEXT NOT NULL,
      -- JSON: los autores de sus OF no anuladas, ordenados. '[]' = sin autor.
      autores TEXT NOT NULL DEFAULT '[]',
      vivo_at TEXT NOT NULL,
      PRIMARY KEY (pedido, seccion)
    );
    -- Qué OF tenía el pedido en pantalla cuando alguien le puso autor. Una OF
    -- que no está aquí, sin autor, en un pedido que ya lleva alguien, es que
    -- llegó DESPUÉS: la vista de RPS tarda y la segunda OF entra más tarde.
    -- Sin esto salía en «Sin asignar» como un pedido libre más (AR.26.06003,
    -- 15/12/2026). Solo avisa; no impide que la coja cualquiera.
    CREATE TABLE IF NOT EXISTS pedido_ofs_vistas (
      pedido_id  TEXT NOT NULL,
      seccion    TEXT NOT NULL,
      -- JSON: ids de OF, unión de todo lo visto al asignar.
      of_ids     TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (pedido_id, seccion)
    );
    CREATE TABLE IF NOT EXISTS acciones_log (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      ts          TEXT NOT NULL,
      operario_id TEXT,
      motivo      TEXT NOT NULL,
      detalle     TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS fichaje_intervalo (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      operario_id TEXT NOT NULL,
      of_ids      TEXT NOT NULL,
      rol         TEXT NOT NULL,
      inicio      TEXT NOT NULL,
      fin         TEXT,
      updated_at  TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_fichaje_operario ON fichaje_intervalo(operario_id);
    -- La máquina de OLANET de cada tarea ("orden:tarea" → "P-PCUS"). Es lo que
    -- lleva el campo maquina de un bono, y la web escribía en su lugar una fija por
    -- PERSONA —la de su sección—, que solo acierta mientras esa sección tenga
    -- un único recurso. Dejó de acertar en cuanto Diseño ganó el plóter.
    --
    -- Se guarda aquí y no se consulta a RPS al escribir el bono porque el bono
    -- se construye después, a veces mucho después, y para entonces la OF puede
    -- haber desaparecido del tablero: justo las que se acaban de cerrar, que
    -- son el caso más común.
    CREATE TABLE IF NOT EXISTS tarea_maquina (
      of_id      TEXT PRIMARY KEY,
      maquina    TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    -- Latido: última vez que la pestaña de un operario avisó "sigo viva"
    -- (fichar/pausar cuenta igual que el aviso periódico, ver guardarFichaje
    -- más abajo). Sirve para cerrar solos los fichajes que se quedan abiertos
    -- porque alguien cerró el portátil sin pausar — ver cerrarPorInactividad
    -- en lib/fichaje.ts y cerrarFichajesSinLatido en server/olanet-worker.ts.
    CREATE TABLE IF NOT EXISTS fichaje_latido (
      operario_id TEXT PRIMARY KEY,
      ultimo      TEXT NOT NULL
    );
    -- Aviso pendiente de "tu fichaje se cerró solo": una fila por operario,
    -- creada cuando cerrarFichajesSinLatido cierra un intervalo suyo. Se lee
    -- y se borra en la misma operación (leerYConsumirAvisoCierre), así que
    -- /api/fichaje solo lo sirve UNA vez, la próxima carga ya no lo repite.
    CREATE TABLE IF NOT EXISTS fichaje_aviso_cierre (
      operario_id TEXT PRIMARY KEY,
      of_ids      TEXT NOT NULL,
      fin         TEXT NOT NULL,
      creado_at   TEXT NOT NULL
    );
    -- Cuántos intervalos de cada operario están ya enteros en la cola de
    -- salida. Solo el ÚLTIMO intervalo puede seguir abierto y cambiar, así que
    -- todo lo anterior es inmutable y no hace falta volver a derivarlo en cada
    -- fichaje. Sin esto, cada pulsación reprocesaba el histórico completo.
    CREATE TABLE IF NOT EXISTS olanet_watermark (
      operario_id TEXT PRIMARY KEY,
      procesados  INTEGER NOT NULL
    );
    -- Cola de salida hacia OLANET (patrón outbox). El fichaje se cierra aquí y
    -- se empuja después: si la VPN o el servidor de OLANET no responden, no se
    -- pierde nada y se reintenta.
    --
    -- Los dos tipos de evento ('bono' y 'fase') comparten tabla A PROPÓSITO:
    -- el orden importa. Las líneas de tiempo tienen que estar puestas antes de
    -- marcar la fase como finalizada, porque es ese estado el que dispara el
    -- traspaso a RPS; en dos colas separadas no habría forma de garantizarlo.
    --
    -- 'clave' es la clave natural del evento y su UNIQUE es lo que hace que
    -- volver a derivar los mismos intervalos no duplique nada.
    CREATE TABLE IF NOT EXISTS olanet_pendiente (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo        TEXT NOT NULL,
      clave       TEXT NOT NULL UNIQUE,
      operario_id TEXT NOT NULL,
      datos       TEXT NOT NULL,
      creado_at   TEXT NOT NULL,
      enviado_at  TEXT,
      error       TEXT,
      intentos    INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_olanet_pendiente ON olanet_pendiente(enviado_at, id);
    -- Por qué vuelve una OF al autor. La lista NO está en el código: se crea
    -- sobre la marcha desde la propia devolución, porque cerrarla de antemano
    -- exigía adivinar hoy las causas que van a hacer falta.
    --
    -- La columna clave es la etiqueta normalizada (ver claveDeCausa) y va con
    -- índice único: dos personas creando "Error en cotas" y "error en cotas" a la vez
    -- acaban en la MISMA fila, que es lo que permite contarlas después.
    --
    -- No se borran, se RETIRAN: las devoluciones guardan el id, y borrar la
    -- causa dejaría el histórico apuntando a la nada.
    -- La columna familia es de qué trabajo es esta causa (el código de RPS:
    -- LONA, TOLDO, CAMION…). NULL = de todas, que son las genéricas.
    --
    -- La columna mira es la MISMA causa en positivo, para la guía de revisión:
    -- "Medidas de la lona hecha" frente a "Medidas de la lona mal". Van en la
    -- misma fila a propósito — en dos tablas se descuadran, y lo que se marca
    -- al revisar tiene que ser exactamente lo que se apunta al devolver.
    -- NULL = esta causa no sale en la guía.
    -- Lo que el revisor ya ha comprobado de una OF, punto por punto.
    --
    -- SE GUARDA porque sin aprobar ni devolver hasta tenerlo todo mirado, un
    -- refresco a media revisión obligaría a repasar los ocho puntos otra vez
    -- para poder seguir. La columna punto_id es el id de la causa (una fila de
    -- causa_devolucion): la guía y las causas son la misma lista por las dos
    -- caras.
    --
    -- SE BORRA al aprobar o devolver: eso cierra esa revisión, y si la OF
    -- vuelve más adelante es otra distinta y se repasa entera. Ver
    -- limpiarMarcasRevision y guardarMutacion.
    CREATE TABLE IF NOT EXISTS marca_revision (
      of_id       TEXT NOT NULL,
      punto_id    INTEGER NOT NULL,
      estado      TEXT NOT NULL,
      operario_id TEXT,
      at          TEXT NOT NULL,
      PRIMARY KEY (of_id, punto_id)
    );
    CREATE TABLE IF NOT EXISTS causa_devolucion (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      etiqueta   TEXT NOT NULL,
      clave      TEXT NOT NULL,
      retirada   INTEGER NOT NULL DEFAULT 0,
      creada_at  TEXT NOT NULL,
      creada_por TEXT,
      familia    TEXT,
      mira       TEXT,
      orden      INTEGER NOT NULL DEFAULT 0
    );
    CREATE UNIQUE INDEX IF NOT EXISTS ux_causa_devolucion_clave
      ON causa_devolucion(clave);
    -- Cuándo salió cada entrada del log de novedades.
    --
    -- No va escrita en el código porque al escribir las novedades no se sabe
    -- qué día van a salir, y ponerla a mano significa acordarse de corregirla
    -- antes de desplegar. Se sella la PRIMERA vez que el servidor arranca con
    -- esa entrada dentro, y a partir de ahí no se mueve: reconstruir o
    -- reiniciar no puede cambiar la fecha de algo que ya salió.
    CREATE TABLE IF NOT EXISTS novedad_publicada (
      novedad_id   TEXT PRIMARY KEY,
      publicada_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS aviso_visto (
      operario_id TEXT NOT NULL,
      clave       TEXT NOT NULL,
      visto_at    TEXT NOT NULL,
      PRIMARY KEY (operario_id, clave)
    );
    -- Rectificados ya revisados (ver lib/rectificados.ts). Por sección: OT y
    -- Diseño corrigen cosas distintas del mismo pedido, y cada una cierra lo
    -- suyo. El nombre se guarda porque es lo que enseña la fila.
    CREATE TABLE IF NOT EXISTS rectificado_marca (
      nc         TEXT NOT NULL,
      seccion    TEXT NOT NULL,
      resultado  TEXT NOT NULL,
      quien      TEXT NOT NULL,
      nombre     TEXT NOT NULL,
      en         TEXT NOT NULL,
      PRIMARY KEY (nc, seccion)
    );
    -- OF que la web sigue enseñando en el tablero aunque RPS ya no las
    -- traiga: TGM_PENDIENTE_OT solo trae tareas por debajo del 100 %, y en OT
    -- el 100 llega al cerrar la fase. Dos casos comparten tabla: una OF
    -- cerrada desde el tablero antes de pasar el pedido (motivo 'cerrada') y
    -- las OF de un pedido que se vuelve a plantear desde el Historial
    -- ('recuperada' la que se reabre, 'del_pedido' el resto, para que el
    -- pedido se vea entero). Sale de aquí al pasar el pedido o al volver a
    -- plantear la OF a mano.
    CREATE TABLE IF NOT EXISTS of_retenida (
      of_id   TEXT NOT NULL,
      pedido  TEXT NOT NULL,
      seccion TEXT NOT NULL,
      motivo  TEXT NOT NULL,
      por     TEXT,
      at      TEXT NOT NULL,
      PRIMARY KEY (of_id, seccion)
    );
    CREATE INDEX IF NOT EXISTS idx_of_retenida_pedido ON of_retenida(pedido, seccion);

    -- Planteamientos de CAD que se mandan a la impresora de Producción al pasar
    -- un pedido de OT (spec 2026-10-13-planteamiento-a-produccion). Una fila
    -- por fichero y por pase; también las que NO se imprimen solas —«manual»,
    -- «sin_planteamiento»— para que el Historial pueda decir qué pasó.
    -- El modo (ensayo/activo) se anota al enviar: la IP de la impresora puede
    -- cambiar y no sirve para saber a posteriori si fue un ensayo.
    CREATE TABLE IF NOT EXISTS planteamiento_impresion (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      pedido_id   TEXT NOT NULL,
      fichero     TEXT,
      copia       TEXT,
      paginas     INTEGER,
      estado      TEXT NOT NULL,
      intentos    INTEGER NOT NULL DEFAULT 0,
      error       TEXT,
      trabajo_ipp INTEGER,
      impresora   TEXT,
      modo        TEXT,
      pasado_por  TEXT,
      creado_at   TEXT NOT NULL,
      proximo_at  TEXT,
      enviado_at  TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_planteamiento_impresion ON planteamiento_impresion(pedido_id, id);
    CREATE INDEX IF NOT EXISTS idx_planteamiento_impresion_cola ON planteamiento_impresion(estado, proximo_at);
    -- Correo del planteamiento a Oficina Técnica y Producción al pasar un pedido
    -- de OT (spec 2026-10-14). Una fila por pase, con TODO congelado: los PDF
    -- copiados, asunto, cuerpo y destinatarios. Un reintento manda lo mismo.
    -- Tabla propia y no un tipo más en la de impresión: esa ya existe en
    -- producción y añadirle columnas pediría migrarla.
    CREATE TABLE IF NOT EXISTS planteamiento_correo (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      pedido_id   TEXT NOT NULL,
      ficheros    TEXT NOT NULL,
      para        TEXT NOT NULL,
      asunto      TEXT,
      cuerpo      TEXT,
      estado      TEXT NOT NULL,
      intentos    INTEGER NOT NULL DEFAULT 0,
      error       TEXT,
      modo        TEXT,
      pasado_por  TEXT,
      creado_at   TEXT NOT NULL,
      proximo_at  TEXT,
      enviado_at  TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_planteamiento_correo ON planteamiento_correo(pedido_id, id);
    CREATE INDEX IF NOT EXISTS idx_planteamiento_correo_cola ON planteamiento_correo(estado, proximo_at);
    -- Última comprobación de stock de lona de cada pedido, la que manda
    -- Planteamientos al generar los archivos (spec 2026-11-23). Al pasar el
    -- pedido se ofrece el correo «Falta material» si tiene faltas.
    CREATE TABLE IF NOT EXISTS stock_lona (
      pedido_id TEXT PRIMARY KEY, datos TEXT NOT NULL, consultado TEXT NOT NULL,
      consultado_por TEXT, recibido_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stock_lona_entrega (
      pedido_id TEXT NOT NULL, entrega INTEGER NOT NULL, datos TEXT NOT NULL,
      consultado TEXT NOT NULL, consultado_por TEXT, recibido_at TEXT NOT NULL,
      PRIMARY KEY (pedido_id, entrega)
    );
    CREATE TABLE IF NOT EXISTS stock_lona_aviso (
      pedido_id TEXT NOT NULL, entrega INTEGER NOT NULL, codigo TEXT NOT NULL,
      avisado_por TEXT NOT NULL, avisado_at TEXT NOT NULL,
      PRIMARY KEY (pedido_id, entrega, codigo)
    );
    -- Dos planos de la misma entrega pueden avisar de la misma lona con distintos ML.
    CREATE TABLE IF NOT EXISTS stock_lona_aviso_of (
      pedido_id TEXT NOT NULL, entrega INTEGER NOT NULL, codigo TEXT NOT NULL, of TEXT NOT NULL,
      avisado_por TEXT NOT NULL, avisado_at TEXT NOT NULL, necesita REAL NOT NULL,
      PRIMARY KEY (pedido_id, entrega, codigo, of)
    );
  `);
  prepararClaveIntervalo(db);
  prepararTraspasado(db);
  prepararCierreRps(db);
  prepararCorreoHtml(db);
  prepararCorreoCopias(db);
  prepararMetrosAvisoLona(db);
  prepararComentarioMarca(db);
  prepararNotaPublica(db);
  prepararCorreccionHecha(db);
  migrar(db);
  globalThis.__coordinaDb = db;
  return db;
}

/** Quién pasó cada pedido a Producción. La columna se añade sobre la marcha
 *  porque la tabla ya existe en producción, y se rellena hacia atrás desde
 *  `acciones_log`, que lleva registrando el autor de cada "completar" desde el
 *  principio: así el historial también sabe quién pasó los pedidos anteriores
 *  a este cambio.
 *
 *  El relleno solo toca los HUECOS (`pasado_por IS NULL`). Sin ese filtro,
 *  volver a pasar por aquí reescribiría los que ya están, y un pedido cuyo
 *  "completar" no esté en el registro —porque se purgue, o porque se guardó con
 *  otro motivo— perdería el nombre que sí tenía. Rellenar huecos se puede
 *  repetir sin miedo; reescribirlo todo, no. */
function pasadoPor(db: Database.Database): void {
  const columnas = db.prepare("PRAGMA table_info(pedido_overlay)").all() as Array<{ name: string }>;
  if (!columnas.some((c) => c.name === "pasado_por"))
    db.exec("ALTER TABLE pedido_overlay ADD COLUMN pasado_por TEXT");
  db.exec(`
    UPDATE pedido_overlay SET pasado_por = (
      SELECT l.operario_id FROM acciones_log l
       WHERE l.motivo = 'completar'
         AND json_extract(l.detalle, '$.completarPedidoId') = pedido_overlay.pedido_id
       ORDER BY l.id DESC LIMIT 1
    )
    WHERE pasado_por IS NULL
  `);
}

/** (operario, inicio) identifica un intervalo: es lo que permite guardar el
 *  fichaje por lo alto en vez de reescribir el histórico entero (ver
 *  guardarFichaje). El índice se crea aparte porque una BD anterior puede
 *  tener duplicados: dos acciones en el mismo milisegundo dejan un intervalo
 *  de duración cero junto al bueno. Se conserva el de id mayor, que es el
 *  real; el de duración cero no aporta tiempo a ninguna OF. */
function prepararClaveIntervalo(db: Database.Database): void {
  db.exec(`
    DELETE FROM fichaje_intervalo
     WHERE id NOT IN (
       SELECT MAX(id) FROM fichaje_intervalo GROUP BY operario_id, inicio
     );
    CREATE UNIQUE INDEX IF NOT EXISTS ux_fichaje_intervalo
      ON fichaje_intervalo(operario_id, inicio);
  `);
}

/** Cuándo se confirmó que un tramo ya está imputado en RPS.
 *
 *  Mientras esté a NULL, el tiempo del tramo lo cuenta CoordinaOT; en cuanto se
 *  sella, lo cuenta RPS y deja de sumarse aquí, que es lo que evita contarlo dos
 *  veces cuando el fichaje empiece a subir de verdad (ver traspaso-fichaje.ts).
 *  La columna se añade sobre la marcha: la tabla ya existe en producción y
 *  todo lo de antes queda a NULL, que es justo lo correcto — nada de eso se ha
 *  traspasado nunca. */
function prepararTraspasado(db: Database.Database): void {
  const columnas = db.prepare("PRAGMA table_info(fichaje_intervalo)").all() as Array<{ name: string }>;
  if (columnas.some((c) => c.name === "traspasado_at")) return;
  db.exec("ALTER TABLE fichaje_intervalo ADD COLUMN traspasado_at TEXT");
}

function prepararMetrosAvisoLona(db: Database.Database): void {
  const columnas = db.prepare("PRAGMA table_info(stock_lona_aviso)").all() as Array<{ name: string }>;
  if (columnas.some((c) => c.name === "necesita")) return;
  db.exec("ALTER TABLE stock_lona_aviso ADD COLUMN necesita REAL");
}

/** Qué falla, en una línea, junto al ✗ de un paso de la guía (16/10/2026). De
 *  ahí sale la nota de la devolución, para no escribirla otra vez al final.
 *  Las marcas de antes quedan a NULL: un ✗ sin comentario, como eran. */
function prepararComentarioMarca(db: Database.Database): void {
  const columnas = db.prepare("PRAGMA table_info(marca_revision)").all() as Array<{ name: string }>;
  if (columnas.some((c) => c.name === "comentario")) return;
  db.exec("ALTER TABLE marca_revision ADD COLUMN comentario TEXT");
}

/** Para quién es una nota (19/10/2026): 0 = solo OT, 1 = para todos, y
 *  entonces la ve también la consulta sin sesión. Las de antes quedan en 0:
 *  nadie las escribió pensando que las leería alguien de fuera. */
/** Fase 2 de la vista del autor (27/11/2026). Solo AÑADE: una tabla nueva y
 *  un índice; no toca filas existentes.
 *
 *  · `correccion_hecha`: las casillas de «Qué corregir», hasta ahora en el
 *    navegador (se perdían al cambiar de PC o de autor). Atadas a la huella de
 *    la nota: otra devolución, otra lista.
 *  · el índice de `acciones_log.motivo`, para encontrar las devoluciones sin
 *    recorrer el registro entero en cada lectura del tablero. */
function prepararCorreccionHecha(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS correccion_hecha (
      of_id       TEXT NOT NULL,
      huella      TEXT NOT NULL,
      indice      INTEGER NOT NULL,
      operario_id TEXT,
      at          TEXT NOT NULL,
      PRIMARY KEY (of_id, huella, indice)
    );
    CREATE INDEX IF NOT EXISTS acciones_log_motivo ON acciones_log (motivo);
  `);
}

function prepararNotaPublica(db: Database.Database): void {
  const columnas = db.prepare("PRAGMA table_info(nota_pedido)").all() as Array<{ name: string }>;
  if (columnas.some((c) => c.name === "publica")) return;
  db.exec("ALTER TABLE nota_pedido ADD COLUMN publica INTEGER NOT NULL DEFAULT 0");
}

/** El correo del planteamiento en HTML (14/10/2026), junto al texto que ya se
 *  guardaba. Las filas de antes quedan a NULL y salen en texto, como salían. */
function prepararCorreoHtml(db: Database.Database): void {
  const columnas = db.prepare("PRAGMA table_info(planteamiento_correo)").all() as Array<{ name: string }>;
  if (columnas.some((c) => c.name === "cuerpo_html")) return;
  db.exec("ALTER TABLE planteamiento_correo ADD COLUMN cuerpo_html TEXT");
}

/** Las filas anteriores no llevaban copia y conservan esa lista vacía.
 *  Guardamos también los autores: en ensayo no hay copias, pero al reenviar
 *  en activo deben poder calcularse aunque el pedido ya no esté en RPS. */
function prepararCorreoCopias(db: Database.Database): void {
  const columnas = db.prepare("PRAGMA table_info(planteamiento_correo)").all() as Array<{ name: string }>;
  if (!columnas.some((c) => c.name === "tipo"))
    db.exec("ALTER TABLE planteamiento_correo ADD COLUMN tipo TEXT NOT NULL DEFAULT 'planteamiento'");
  for (const nombre of ["cc", "autores", "adjuntos_faltantes"]) {
    if (!columnas.some((c) => c.name === nombre))
      db.exec(`ALTER TABLE planteamiento_correo ADD COLUMN ${nombre} TEXT NOT NULL DEFAULT '[]'`);
  }
}

/** Las tres columnas de la marca «cerrada en RPS» (ver `OF.cerradaRps`). Sin
 *  backfill que hacer —toda OF existente sigue sin marca, que es lo
 *  correcto— así que basta el guardado de columna, como `prepararTraspasado`;
 *  no hace falta la maquinaria de `MIGRACIONES` (esa es para cuando el
 *  segundo paso, el relleno, puede fallar a medias). */
function prepararCierreRps(db: Database.Database): void {
  const columnas = db.prepare("PRAGMA table_info(of_overlay)").all() as Array<{ name: string }>;
  const tiene = (n: string) => columnas.some((c) => c.name === n);
  if (!tiene("cerrada_rps_at")) {
    db.exec(`
      ALTER TABLE of_overlay ADD COLUMN cerrada_rps_at TEXT;
      ALTER TABLE of_overlay ADD COLUMN cerrada_rps_por TEXT;
      ALTER TABLE of_overlay ADD COLUMN cerrada_rps_modo TEXT;
    `);
  }
  // Añadida aparte: bases que ya migraron las tres de arriba (Tarea 5/6) no
  // tienen esta todavía. Guarda un solo dato — el código de la operación
  // gemela de la trampa 2/02 que no se pudo escribir al cerrar — para que
  // «Reintentar la N» sepa qué reintentar después de refrescar la pantalla
  // (ver `OF.cerradaRps.gemelaSinEscribir`, «Confirmado con Iván» punto 4).
  if (!tiene("cerrada_rps_gemela")) {
    db.exec("ALTER TABLE of_overlay ADD COLUMN cerrada_rps_gemela TEXT");
  }
}

/** "Esta OF pasó por revisión". La columna se añade sobre la marcha porque la
 *  tabla ya existe en producción, y se rellena hacia atrás por dos vías:
 *
 *  1. El registro de acciones, que es la fuente buena: cada mutación guarda el
 *     snapshot de las OF que tocó, así que cualquier paso por `en_revision`
 *     dejó rastro ahí.
 *  2. Para lo que el registro no alcance, la regla vieja: tener revisor
 *     nombrado Y estar en un estado al que solo se llega pasando por revisión
 *     (`devuelta` sale de "Devolver con nota", `aprobada` de "Aprobar").
 *     `por_revisar` queda FUERA a propósito: ahí hay revisor nombrado pero
 *     todavía no la ha mirado nadie, que es justo el caso que se arregla.
 *
 *  Sin este relleno, todo lo aprobado hasta hoy pasaría a leerse como
 *  "Aprobada sin revisión", que es la misma mentira del revés.
 *
 *  POR QUÉ NO VALE "¿existe la columna?" COMO MARCA DE HECHO, y por qué va
 *  todo en una transacción: son dos pasos, y el segundo puede fallar. Pasó de
 *  verdad —el relleno se desplegó una vez con el SQL mal escrito—: el `ALTER`
 *  entró, el relleno reventó, y a partir de ahí la columna ya estaba, así que
 *  cada arranque salía por la puerta de atrás y el relleno no volvía a
 *  intentarse NUNCA. La base quedaba a medias, en silencio y para siempre,
 *  con todo el histórico leyéndose como "aprobada sin revisión".
 *
 *  La marca es `user_version`, que solo se sella cuando el relleno ha
 *  terminado. Y como va dentro de la transacción, o entran las dos cosas o no
 *  entra ninguna: una base a medias vuelve a intentarlo sola en el siguiente
 *  arranque, que es justo lo que arregla las que ya se quedaron así. */
function revisada(db: Database.Database): void {
  const columnas = db.prepare("PRAGMA table_info(of_overlay)").all() as Array<{ name: string }>;
  // La columna puede estar ya de un intento anterior que se quedó a medias.
  if (!columnas.some((c) => c.name === "revisada"))
    db.exec("ALTER TABLE of_overlay ADD COLUMN revisada INTEGER NOT NULL DEFAULT 0");
  db.exec(`
    UPDATE of_overlay SET revisada = 1
     WHERE of_id IN (
       SELECT json_extract(c.value, '$.ofId')
         FROM acciones_log l, json_each(l.detalle, '$.cambiosOF') c
        WHERE json_extract(c.value, '$.estado') = 'en_revision'
     );
    UPDATE of_overlay SET revisada = 1
     WHERE revisada = 0
       AND revisor_id IS NOT NULL
       AND estado IN ('en_revision', 'devuelta', 'aprobada');
  `);
}

// ─── Las migraciones con relleno, y cómo se sabe cuáles faltan ───────────────
// Añadir una columna y RELLENARLA son dos pasos, y el segundo puede fallar. Si
// la marca de "ya está hecho" es "¿existe la columna?", un fallo entre medias
// deja la columna puesta y el relleno sin correr: a partir de ahí cada arranque
// sale por la puerta de atrás y no se reintenta nunca. Pasó de verdad con
// `revisada`, y el histórico se quedó leyéndose como "aprobada sin revisión".
//
// Así que la marca es `user_version`, que se sella AL FINAL y dentro de la
// misma transacción que el relleno: o entran las dos cosas o no entra ninguna.
// Una base que se quedó a medias vuelve a intentarlo sola en el arranque
// siguiente.
//
// REGLAS PARA AÑADIR UNA:
//  · Al final de la lista y con el número siguiente. NO se renumera lo que ya
//    está: hay bases por ahí selladas con esos números.
//  · Que se pueda repetir sin estropear nada. Puede correr en una base donde ya
//    se hizo a mano, o a medias. Rellenar huecos, no reescribir.
//
// Las que solo añaden una columna (`prepararTraspasado`) no hacen falta aquí:
// sin relleno no hay nada que pueda quedarse a medias.
function pasosPorSeccion(db: Database.Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS pedido_paso_seccion (
    pedido_id TEXT NOT NULL,
    seccion TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    pasado_por TEXT,
    of_ids TEXT,
    PRIMARY KEY (pedido_id, seccion)
  )`);
  // Las marcas antiguas no registraban la sección ni sus OF. Se conserva la
  // última marca en la sección del firmante; la tabla original queda intacta.
  const guardar = db.prepare(`INSERT OR IGNORE INTO pedido_paso_seccion
    (pedido_id, seccion, updated_at, pasado_por) VALUES (?, ?, ?, ?)`);
  for (const fila of db.prepare("SELECT pedido_id, updated_at, pasado_por FROM pedido_overlay WHERE completado = 1").all() as Array<{ pedido_id: string; updated_at: string; pasado_por: string | null }>) {
    guardar.run(fila.pedido_id, seccionDeOperario(fila.pasado_por ?? ""), fila.updated_at, fila.pasado_por);
  }
}

const MIGRACIONES: ReadonlyArray<{
  version: number;
  nombre: string;
  aplicar: (db: Database.Database) => void;
}> = [
  { version: 1, nombre: "revisada", aplicar: revisada },
  // Estaba fuera, con la guarda de columna, y arrastraba el mismo problema: si
  // su relleno se hubiera cortado, el "quién pasó el pedido" del historial se
  // habría quedado vacío para siempre y sin avisar. Entra aquí para que se
  // repare solo. Rellena únicamente los huecos, así que en una base sana no
  // cambia nada.
  { version: 2, nombre: "pasado_por", aplicar: pasadoPor },
  // Las tres de arranque, para que la lista no salga vacía el primer día: con
  // ninguna delante, quien devuelve no entiende qué se le pide y tira de la
  // nota libre. Son a propósito GENÉRICAS —"error en medidas" y no "el largo
  // 2 cm"—: lo específico va en la nota, y las que falten se crean al usarlas.
  { version: 3, nombre: "causas_devolucion", aplicar: causasDeArranque },
  // El aviso de parte re-escaneado pasa a mirar el CONTENIDO. Las filas que ya
  // existen se quedan sin huella y la estrenan en el siguiente vistazo, con las
  // dos marcas iguales: eso apaga los avisos vigentes, que es lo que se quiere
  // —el único encendido al migrar era falso, 9 copias idénticas del mismo PDF.
  { version: 4, nombre: "huella_del_parte", aplicar: huellaDelParte },
  // Las causas de verdad, las que dictó Ángel (02/09/2026). Las tres de
  // arranque eran de relleno y se retiran aquí: dejarlas al lado de las nuevas
  // repartía los números entre dos que dicen lo mismo ("Error en medidas" y
  // "Medidas de la lona mal") y luego no se sabe cuál pesa.
  { version: 5, nombre: "causas_de_angel", aplicar: causasDeAngel },
  // Las causas pasan a tener familia y cara en positivo, para que Ángel las
  // edite desde la web en vez de pedírmelas a mí. Las suyas quedan como de
  // LONA —hablan de aumentos, simetría y corte— y las tres que se retiraron en
  // la migración 5 vuelven como genéricas: ahora que hay familias no compiten
  // con las de lona, y con su id de siempre, así la devolución de agosto que
  // apunta a "Error en medidas" sigue diciendo de qué fue.
  { version: 6, nombre: "causas_por_familia", aplicar: causasPorFamilia },
  // Las personas dejan de ser una constante del código y pasan a la base. El
  // motivo no es el login en sí: es que Cris, Carlos y Esteban tienen que poder
  // entrar sin aparecer en el tablero como si plantearan toldos, y una lista en
  // el código no distingue "sale en el tablero" de "puede entrar".
  //
  // Sin PIN ninguno. Los reales no se escriben aquí —quedarían en el historial
  // de git para siempre— y tampoco se piden por adelantado: cada uno teclea el
  // suyo la primera vez que entra. Ver ponerPin en server/personas-db.ts.
  { version: 7, nombre: "personas", aplicar: personas },
  { version: 8, nombre: "pasos_por_seccion", aplicar: pasosPorSeccion },
  // Iván pasa a supervisor además de técnico. No es un ascenso: el rol solo
  // sirve para resetearle el PIN a alguien, y hasta hoy eso colgaba de una
  // sola cuenta —la de Ángel—, que es la que no puede arreglarse a sí misma.
  { version: 9, nombre: "roles_de_supervisor", aplicar: rolesDeSupervisor },
  // Decisión de Iván (Task 14, 17/09/2026): una OF en `por_revisar` SIEMPRE
  // tiene revisor, o vuelve al panel de su autor — nunca se queda en tierra de
  // nadie. Desde esta versión /api/estado ya no deja guardar una sin uno (ver
  // route.ts), pero eso no arregla las que se colaron antes de esa guarda: la
  // pantalla ya exigía elegir revisor para pulsar "Pasar a revisión"
  // (PedirRevisor.tsx), así que solo pudieron llegar así por un camino que se
  // saltara la pantalla — la propia API sin comprobarlo, hasta hoy.
  { version: 10, nombre: "por_revisar_sin_revisor", aplicar: porRevisarSinRevisor },
  // Carlos y Esteban entran a verlo todo sin escribir (rol `direccion`, ver
  // lib/personas.ts). Se sembraron en la 7 como supervisores desactivados;
  // aquí se les cambia el rol y se activan. Iván gana `direccion` además de lo
  // suyo para poder mirar la web como ellos mientras se desarrolla — cuando
  // den el visto bueno, otra migración se lo quita. Cris no cambia.
  { version: 11, nombre: "cuentas_de_direccion", aplicar: cuentasDeDireccion },
  // Los pasos de revisión pasan a su propia tabla —comunes o de una familia,
  // cada uno apuntando a la causa que se marca si falla— y las causas quedan
  // en seis globales. Decisión de Iván tras leer las 204 devoluciones
  // (11/10/2026): la lista de antes no describía lo que se devuelve y solo se
  // marcaba en el 23 % de las devoluciones.
  { version: 12, nombre: "pasos_de_revision", aplicar: pasosDeRevision },
  // Impresión Digital abre con tablero propio y Manuel es quien imprime.
  { version: 13, nombre: "manuel_a_impresion", aplicar: manuelAImpresion },
  // El planteamiento se parte por tamaño de página y cada parte va a su
  // impresora (04/11/2026): cada fila dice a cuál, en qué papel y qué páginas.
  { version: 14, nombre: "reparto_impresion", aplicar: repartoImpresion },
  { version: 15, nombre: "trabajo_impresion", aplicar: trabajoImpresion },
  // Belén Alamancos (Producción) entra a su propia pantalla (09/11/2026). Sin
  // PIN: lo elige ella la primera vez, como todos.
  { version: 16, nombre: "cuenta_de_produccion", aplicar: (db) => altaDeProduccion(db, "belen-alamancos", "Belén Alamancos") },
  // Cristina Rivas (Producción) entra con la pantalla de Belén (16/11/2026).
  { version: 17, nombre: "cuenta_cristina_rivas", aplicar: (db) => altaDeProduccion(db, "cristina-rivas", "Cristina Rivas") },
  // La siembra de la 7 dejó solo el nombre de pila («Carrón», «Smith»), y es lo
  // que sale en el login y como autor de las notas. Iván (16/11/2026): nombre y
  // apellido, igual que en el tablero, antes de poder mencionar a la gente.
  { version: 18, nombre: "nombres_completos", aplicar: nombresCompletos },
  // Producción completa (Iván, 16/11/2026): entran Miguel Tato y Belén
  // Quintela, y Carlos Veiga (Dirección) es además su encargado.
  { version: 19, nombre: "produccion_completa", aplicar: produccionCompleta },
  // Notas para todos con @menciones (16/11/2026, docs/NOTAS-MENCIONES.md):
  // quién ve cada nota y a quién nombra pasan a sus tablas. Nadie gana ni
  // pierde acceso a las notas viejas.
  { version: 20, nombre: "notas_audiencia", aplicar: notasAudiencia },
  // Respuestas a una nota, sin límite de nivel, y hilos «resueltos» (fase 2).
  { version: 21, nombre: "notas_respuestas", aplicar: notasRespuestas },
  { version: 22, nombre: "notas_audiencia_fecha", aplicar: notasAudienciaFecha },
  // Cada uno elige el color de su cara (Iván, 17/11/2026). NULL = el de siempre
  // (el del catálogo del equipo, o el que sale del nombre en Producción).
  { version: 23, nombre: "persona_color", aplicar: personaColor },
  { version: 24, nombre: "visitas", aplicar: visitas },
];

/** El color elegido de cada cuenta. Se puede repetir: la columna solo se añade si falta. */
function personaColor(db: Database.Database): void {
  const cols = (db.prepare("PRAGMA table_info(persona)").all() as Array<{ name: string }>).map((c) => c.name);
  // Sin tabla (bases de prueba a medias): nada que añadir.
  if (cols.length > 0 && !cols.includes("color")) db.exec("ALTER TABLE persona ADD COLUMN color TEXT");
}

/** Pedir visita (spec 2026-11-19): las ausencias de cada técnico, los nombres
 *  de quien suele venir y la cola de su correo (aparte de la del
 *  planteamiento, que está atada a sus PDF). */
function visitas(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ausencia_fija (
      operario_id TEXT PRIMARY KEY,
      dias TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE IF NOT EXISTS ausencia_rango (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operario_id TEXT NOT NULL,
      desde TEXT NOT NULL,
      hasta TEXT NOT NULL,
      nota TEXT
    );
    CREATE INDEX IF NOT EXISTS ausencia_rango_operario ON ausencia_rango (operario_id);
    CREATE TABLE IF NOT EXISTS visita_nombre (
      nombre TEXT PRIMARY KEY COLLATE NOCASE,
      usado_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS visita_correo (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pedido_id TEXT NOT NULL,
      nota_id INTEGER,
      para TEXT NOT NULL,
      cc TEXT NOT NULL,
      responder_a TEXT,
      asunto TEXT NOT NULL,
      cuerpo TEXT NOT NULL,
      cuerpo_html TEXT,
      estado TEXT NOT NULL,
      intentos INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      modo TEXT,
      pedido_por TEXT NOT NULL,
      creado_at TEXT NOT NULL,
      proximo_at TEXT,
      enviado_at TEXT
    );
    CREATE INDEX IF NOT EXISTS visita_correo_pendiente ON visita_correo (estado, proximo_at);
  `);
}

/** Respuestas y hilos resueltos.
 *
 *  `padre_id` es la nota a la que responde; `raiz_id`, la primera del hilo
 *  (NULL en la propia raíz). Se guarda la raíz y no se recorre la cadena al
 *  leer: quién ve una respuesta lo decide el público de su raíz, y eso se
 *  pregunta en cada lectura. `resuelta_at`/`resuelta_por` solo en la raíz.
 *
 *  Se puede repetir: cada columna se añade solo si falta. */
function notasRespuestas(db: Database.Database): void {
  const hay = new Set(
    (db.prepare("PRAGMA table_info(nota_pedido)").all() as Array<{ name: string }>).map((c) => c.name),
  );
  const columnas: Array<[string, string]> = [
    ["padre_id", "INTEGER REFERENCES nota_pedido(id)"],
    ["raiz_id", "INTEGER REFERENCES nota_pedido(id)"],
    ["resuelta_at", "TEXT"],
    ["resuelta_por", "TEXT"],
  ];
  for (const [nombre, tipo] of columnas)
    if (!hay.has(nombre)) db.exec(`ALTER TABLE nota_pedido ADD COLUMN ${nombre} ${tipo}`);
  db.exec(`CREATE INDEX IF NOT EXISTS nota_pedido_raiz ON nota_pedido(raiz_id)`);
}

/** Las BD de desarrollo que pasaron por el primer borrador de la migración 20
 *  (16/11/2026) tienen `nota_audiencia` sin `creado_at`, y la 20 ya no se
 *  repite. NULL = fila de antes, que no avisa: lo mismo que hace la 20. En una
 *  BD sana no hace nada. */
function notasAudienciaFecha(db: Database.Database): void {
  const audiencia = (db.prepare("PRAGMA table_info(nota_audiencia)").all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  if (!audiencia.includes("creado_at")) db.exec(`ALTER TABLE nota_audiencia ADD COLUMN creado_at TEXT`);
}

/** Audiencia y menciones de las notas.
 *
 *  Las notas de antes se traducen sin cambiar quién las ve:
 *  · «solo OT» (`publica = 0`) la veían OT, Diseño, Impresión y Dirección →
 *    audiencia con esas cuatro secciones.
 *  · «para todos» (`publica = 1`) la veía cualquiera y la consulta pública →
 *    sin audiencia y `en_consulta_publica = 1`.
 *  Las viejas no llevan menciones: no existían.
 *
 *  `nota_audiencia.creado_at` es cuándo entró ese destino en el público: de ahí
 *  sale el aviso de la campana, y al editar solo suenan los recién añadidos.
 *  Las filas de la traducción van con NULL a propósito: son notas internas de
 *  antes, no notas «para ti», y no deben llenar de golpe la campana de Diseño,
 *  Impresión y Dirección.
 *
 *  Se puede repetir: la traducción de las viejas solo corre la vez que se crea
 *  la columna. Repetirla después pisaría la audiencia de notas nuevas. */
function notasAudiencia(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS nota_audiencia (
      nota_id   INTEGER NOT NULL REFERENCES nota_pedido(id),
      tipo      TEXT NOT NULL CHECK (tipo IN ('persona','seccion')),
      destino   TEXT NOT NULL,
      creado_at TEXT,
      PRIMARY KEY (nota_id, tipo, destino));
    CREATE TABLE IF NOT EXISTS nota_mencion (
      nota_id   INTEGER NOT NULL REFERENCES nota_pedido(id),
      tipo      TEXT NOT NULL CHECK (tipo IN ('persona','seccion')),
      destino   TEXT NOT NULL,
      creado_at TEXT NOT NULL,
      PRIMARY KEY (nota_id, tipo, destino));
    CREATE INDEX IF NOT EXISTS nota_mencion_destino ON nota_mencion(tipo, destino);
  `);
  const columnas = db.prepare("PRAGMA table_info(nota_pedido)").all() as Array<{ name: string }>;
  if (columnas.some((c) => c.name === "en_consulta_publica")) return;
  db.exec(`
    ALTER TABLE nota_pedido ADD COLUMN en_consulta_publica INTEGER NOT NULL DEFAULT 0;
    UPDATE nota_pedido SET en_consulta_publica = 1 WHERE publica = 1;
    INSERT INTO nota_audiencia (nota_id, tipo, destino)
      SELECT n.id, 'seccion', s.d FROM nota_pedido n
      CROSS JOIN (SELECT 'ot' d UNION ALL SELECT 'diseno' UNION ALL SELECT 'impresion' UNION ALL SELECT 'direccion') s
      WHERE n.publica = 0;
  `);
}

/** Nombre y primer apellido de cada cuenta sembrada, los mismos que pinta el
 *  tablero (mock.ts, OPERARIOS). Solo se cambia la fila que SIGUE con el nombre
 *  de la siembra: si alguien lo corrigió a mano, esa decisión manda.
 *
 *  `cris` era Cristina Rivas, sembrada desactivada en la 7. Su cuenta de verdad
 *  es `cristina-rivas` (la 17); esta se queda desactivada, con el nombre bien
 *  puesto para que el histórico no enseñe un «Cris» suelto. */
const NOMBRES_COMPLETOS: ReadonlyArray<[id: string, antes: string, ahora: string]> = [
  ["alberto", "Alberto", "Alberto Carbón"],
  ["jaime", "Jaime", "Jaime Vázquez"],
  ["tamara", "Tamara", "Tamara Villar"],
  ["adrian", "Adrián", "Adrián Quinteiro"],
  ["ivan", "Iván", "Iván Sánchez"],
  ["angel", "Ángel", "Ángel García"],
  ["carron", "Carrón", "José Luis Carrón"],
  ["manuel", "Manuel", "Manuel Ramón Gómez"],
  ["smith", "Smith", "Francisco Javier Smith"],
  ["esteban", "Esteban", "Esteban Raposo"],
  ["carlos", "Carlos", "Carlos Veiga"],
  ["cris", "Cris", "Cristina Rivas"],
];

function nombresCompletos(db: Database.Database): void {
  const poner = db.prepare("UPDATE persona SET nombre = ? WHERE id = ? AND nombre = ?");
  for (const [id, antes, ahora] of NOMBRES_COMPLETOS) poner.run(ahora, id, antes);
}

/** Se dan de alta Miguel Tato y Belén Quintela, y Carlos Veiga suma
 *  `produccion` a su `direccion`: es el encargado de Producción y escribe
 *  notas (Iván, 16/11/2026). Sigue entrando como Dirección (`vistaAMedida`). */
function produccionCompleta(db: Database.Database): void {
  altaDeProduccion(db, "carlos", "Carlos Veiga");
  altaDeProduccion(db, "miguel-tato", "Miguel Tato");
  altaDeProduccion(db, "belen-quintela", "Belén Quintela");
}

/** Da de alta a alguien de Producción con el rol `produccion` (ver
 *  lib/personas.ts). Sin PIN: lo elige la primera vez, como todos.
 *
 *  Se puede repetir sin estropear nada: si la fila ya existe (alguien la creó
 *  a mano) solo se le AÑADE el rol si le falta, sin tocar el PIN ni lo demás. */
function altaDeProduccion(db: Database.Database, id: string, nombre: string): void {
  const fila = db.prepare("SELECT roles FROM persona WHERE id = ?").get(id) as { roles: string } | undefined;
  if (!fila) {
    db.prepare(
      `INSERT INTO persona (id, nombre, pin_hash, roles, seccion, activo)
       VALUES (?, ?, NULL, 'produccion', NULL, 1)`,
    ).run(id, nombre);
    return;
  }
  const roles = fila.roles.split(",").map((r) => r.trim()).filter(Boolean);
  if (!roles.includes("produccion")) {
    roles.push("produccion");
    db.prepare("UPDATE persona SET roles = ? WHERE id = ?").run(roles.join(","), id);
  }
}

/** Manuel pasa de Diseño Gráfico a Impresión Digital (13/10/2026).
 *
 *  La semilla de la 7 solo entra en bases nuevas, así que producción hay que
 *  moverla aquí. Solo si sigue en Diseño: si alguien le puso otra sección a
 *  mano, esa decisión manda. Sigue siendo también de Diseño (`tambienEn` en
 *  operarios.ts): la columna `seccion` es solo la principal. */
function manuelAImpresion(db: Database.Database): void {
  db.prepare("UPDATE persona SET seccion = 'impresion' WHERE id = 'manuel' AND seccion = 'diseno'").run();
}

/** Columnas del reparto por tamaño de página: a qué impresora va cada parte,
 *  en qué papel y qué páginas lleva. Las filas de antes quedan con null y se
 *  leen como siempre: el PDF entero, a la impresora del modo. Con guarda, como
 *  `huellaDelParte`: la tabla puede venir ya con ellas. */
function repartoImpresion(db: Database.Database): void {
  const columnas = new Set(
    (db.prepare("PRAGMA table_info(planteamiento_impresion)").all() as { name: string }[]).map((c) => c.name),
  );
  for (const c of ["destino", "papel", "paginas_sel"]) {
    if (!columnas.has(c)) db.exec(`ALTER TABLE planteamiento_impresion ADD COLUMN ${c} TEXT`);
  }
}

/** Qué páginas lleva cada trabajo y con qué giro (JSON de `TrabajoPlan`), para
 *  que «Reimprimir» repita lo mismo que se eligió al pasar (04/11/2026). */
function trabajoImpresion(db: Database.Database): void {
  const columnas = new Set(
    (db.prepare("PRAGMA table_info(planteamiento_impresion)").all() as { name: string }[]).map((c) => c.name),
  );
  if (!columnas.has("trabajo")) db.exec("ALTER TABLE planteamiento_impresion ADD COLUMN trabajo TEXT");
}

/** Añade las columnas de huella a `pedido_scan`.
 *
 *  Con guarda de columna porque una base creada después de este cambio ya las
 *  trae del CREATE TABLE, y ALTER sobre una columna que existe lanza. */
function huellaDelParte(db: Database.Database): void {
  const columnas = new Set(
    (db.prepare("PRAGMA table_info(pedido_scan)").all() as { name: string }[]).map((c) => c.name),
  );
  if (!columnas.has("huella_actual")) db.exec("ALTER TABLE pedido_scan ADD COLUMN huella_actual TEXT");
  if (!columnas.has("huella_vista")) db.exec("ALTER TABLE pedido_scan ADD COLUMN huella_vista TEXT");
}

const CAUSAS_ARRANQUE = ["Error en medidas", "Error en cotas", "Material equivocado"];

/** Las causas por las que una OF vuelve, dictadas por Ángel el 02/09/2026.
 *
 *  Él las pasó como lista de lo que MIRA al revisar ("Están todos os elementos",
 *  "Simetría feita"). Aquí van del revés, porque lo que se marca al devolver es
 *  lo que FALLÓ: puestas en positivo, marcar "Están todos los elementos" para
 *  decir que no están es justo lo contrario de lo que pasó.
 *
 *  No hay un "Otros": el cuadro de devolver ya obliga a escribir la nota y deja
 *  crear una causa nueva sobre la marcha. Un cajón de sastre se acaba marcando
 *  siempre y deja la estadística sin decir nada — que es exactamente lo que
 *  pasa hoy con el 98 % de devoluciones sin causa.
 *
 *  En castellano, como el resto de la web, aunque él las escribiera en gallego.
 *  Y genéricas: lo específico ("el largo 2 cm") va en la nota. */
const CAUSAS_DE_ANGEL = [
  "Medidas de la lona mal",
  "Medidas de los aumentos mal",
  "Tipo de lona equivocado",
  "Faltan anotaciones de material",
  "Faltan elementos",
  "Faltan piezas en el corte",
  "Medidas de corte no corresponden",
  "Falta la simetría",
];

/** Siembra las causas de devolución del primer día.
 *
 *  `ON CONFLICT DO NOTHING` sobre la clave: si alguien ya creó "Error en
 *  cotas" a mano antes de que esto corra, se respeta la suya —con su id, al
 *  que ya pueden apuntar devoluciones— en vez de duplicarla. */
function causasDeArranque(db: Database.Database): void {
  const ahora = new Date().toISOString();
  const ins = db.prepare(
    `INSERT INTO causa_devolucion (etiqueta, clave, creada_at, creada_por)
     VALUES (?, ?, ?, NULL)
     ON CONFLICT(clave) DO NOTHING`,
  );
  for (const etiqueta of CAUSAS_ARRANQUE) ins.run(etiqueta, claveDeCausa(etiqueta), ahora);
}

/** Siembra las causas de Ángel y retira las tres de relleno.
 *
 *  Se puede repetir sin estropear nada, que es lo que se le pide a una
 *  migración: las nuevas entran con `DO NOTHING` sobre la clave —si alguien ya
 *  escribió "Faltan elementos" a mano, se respeta la suya con su id, al que ya
 *  pueden apuntar devoluciones—, y las viejas se retiran POR CLAVE y solo esas
 *  tres.
 *
 *  Retirar y no borrar: hay una devolución de agosto marcada con "Error en
 *  medidas", y borrarla dejaría esa devolución apuntando a la nada. Retirada
 *  sigue leyéndose en el historial; simplemente deja de ofrecerse al devolver.
 *
 *  Si alguna estaba retirada a mano y vuelve a hacer falta, se recupera desde
 *  el propio cuadro de devolver (escribirla otra vez la reactiva). */
function causasDeAngel(db: Database.Database): void {
  const ahora = new Date().toISOString();
  const ins = db.prepare(
    `INSERT INTO causa_devolucion (etiqueta, clave, creada_at, creada_por)
     VALUES (?, ?, ?, NULL)
     ON CONFLICT(clave) DO NOTHING`,
  );
  for (const etiqueta of CAUSAS_DE_ANGEL) ins.run(etiqueta, claveDeCausa(etiqueta), ahora);

  const retirar = db.prepare("UPDATE causa_devolucion SET retirada = 1 WHERE clave = ?");
  for (const etiqueta of CAUSAS_ARRANQUE) retirar.run(claveDeCausa(etiqueta));
}

/** Las causas de Ángel, con su cara en positivo para la guía y su familia.
 *
 *  Van juntas y en el mismo sitio porque son la misma frase por las dos caras:
 *  lo que se comprueba al revisar y lo que se apunta si falla. */
const PUNTOS_DE_LONA: Array<{ mira: string; causa: string }> = [
  { mira: "Medidas de la lona hecha", causa: "Medidas de la lona mal" },
  { mira: "Medidas de los aumentos", causa: "Medidas de los aumentos mal" },
  { mira: "Tipo de lona", causa: "Tipo de lona equivocado" },
  { mira: "Anotaciones de materiales", causa: "Faltan anotaciones de material" },
  { mira: "Están todos los elementos", causa: "Faltan elementos" },
  { mira: "Todas las piezas en el corte", causa: "Faltan piezas en el corte" },
  { mira: "Las medidas de corte corresponden", causa: "Medidas de corte no corresponden" },
  { mira: "Simetría hecha, si hace falta", causa: "Falta la simetría" },
];

/** Las de TODOS los trabajos. Pocas y muy generales a propósito: son el punto
 *  de partida para las familias que todavía no tienen las suyas, y lo que se
 *  usa en un remolque o en una funda mientras nadie dicte las de ahí. */
const PUNTOS_GENERICOS: Array<{ mira: string; causa: string }> = [
  { mira: "Las medidas", causa: "Error en medidas" },
  { mira: "Las cotas del croquis", causa: "Error en cotas" },
  { mira: "El material apuntado", causa: "Material equivocado" },
];

/** Añade familia, cara en positivo y orden a las causas, y las reparte.
 *
 *  Con guarda de columna porque una base creada después de este cambio ya las
 *  trae del CREATE TABLE, y ALTER sobre una columna que existe lanza.
 *
 *  Se puede repetir sin estropear nada: los textos se escriben POR CLAVE sobre
 *  la fila que ya existe (sin tocar su id, al que apuntan las devoluciones), y
 *  las que falten se crean. Lo que alguien haya editado a mano después se
 *  vuelve a poner como aquí — es el precio de que la migración sea repetible, y
 *  solo pasa una vez, al estrenar esta versión. */
function causasPorFamilia(db: Database.Database): void {
  const columnas = new Set(
    (db.pragma("table_info(causa_devolucion)") as Array<{ name: string }>).map((c) => c.name),
  );
  if (!columnas.has("familia")) db.exec("ALTER TABLE causa_devolucion ADD COLUMN familia TEXT");
  if (!columnas.has("mira")) db.exec("ALTER TABLE causa_devolucion ADD COLUMN mira TEXT");
  if (!columnas.has("orden"))
    db.exec("ALTER TABLE causa_devolucion ADD COLUMN orden INTEGER NOT NULL DEFAULT 0");

  const ahora = new Date().toISOString();
  const ins = db.prepare(
    `INSERT INTO causa_devolucion (etiqueta, clave, creada_at, creada_por, familia, mira, orden)
     VALUES (?, ?, ?, NULL, ?, ?, ?)
     ON CONFLICT(clave) DO UPDATE SET
       familia  = excluded.familia,
       mira     = excluded.mira,
       orden    = excluded.orden,
       -- Vuelven al servicio: las tres genéricas se habían retirado en la 5.
       retirada = 0`,
  );

  const sembrar = (puntos: typeof PUNTOS_DE_LONA, familia: string | null) =>
    puntos.forEach((p, i) =>
      ins.run(p.causa, claveDeCausa(p.causa), ahora, familia, p.mira, i + 1),
    );

  sembrar(PUNTOS_GENERICOS, null);
  sembrar(PUNTOS_DE_LONA, "LONA");
}

/** Quién puede resetearle el PIN a otro.
 *
 *  Ángel porque supervisa además de revisar, e Iván porque lleva la web. Los
 *  dos y no uno: el que resetea es el único que puede desatascar a alguien que
 *  olvidó su PIN, así que con una sola cuenta el día que se atasque ESA no
 *  queda nadie dentro que pueda arreglarlo — habría que abrir la base a mano
 *  con gente esperando (para eso está `pnpm pin:resetear`, pero eso ya es
 *  consola en el servidor).
 *
 *  A Iván no le da poder que no tuviera: ya tiene la base entera. Lo que
 *  cambia es que ahora lo hace desde la pantalla, con la persona delante. */
const SUPERVISORES = new Set(["angel", "ivan"]);

/** Crea la tabla de personas y siembra a quien ya existe.
 *
 *  Los ids son LOS DE SIEMPRE (los de mock.ts): fichajes, autorías, notas,
 *  causas y marcas de revisión apuntan a ellos, así que inventar otros dejaría
 *  el histórico entero señalando a gente que no existe.
 *
 *  Se puede repetir sin estropear nada: las filas se insertan con OR IGNORE, de
 *  modo que un PIN ya elegido no se borra si esto vuelve a pasar. */
function personas(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS persona (
      id       TEXT PRIMARY KEY,
      nombre   TEXT NOT NULL,
      -- NULL = todavía no ha elegido PIN. No es lo mismo que cadena vacía:
      -- con NULL no abre nada, y la pantalla se lo pide dos veces.
      pin_hash TEXT,
      -- Lista separada por comas: una persona puede llevar varios.
      roles    TEXT NOT NULL,
      seccion  TEXT,
      -- Las bajas se DESACTIVAN. Borrar la fila dejaría al historial sin saber
      -- quién planteó lo de hace dos años.
      activo   INTEGER NOT NULL DEFAULT 1
    );
  `);

  const ins = db.prepare(
    `INSERT OR IGNORE INTO persona (id, nombre, pin_hash, roles, seccion, activo)
     VALUES (?, ?, NULL, ?, ?, ?)`,
  );

  // Oficina Técnica, Diseño Gráfico e Impresión, en el orden en que salen en el tablero.
  const tecnicos: Array<[string, string, string]> = [
    ["alberto", "Alberto", "ot"],
    ["jaime", "Jaime", "ot"],
    ["tamara", "Tamara", "ot"],
    ["adrian", "Adrián", "ot"],
    ["ivan", "Iván", "ot"],
    ["angel", "Ángel", "ot"],
    ["carron", "Carrón", "diseno"],
    ["manuel", "Manuel", "impresion"],
    ["smith", "Smith", "diseno"],
  ];
  for (const [id, nombre, seccion] of tecnicos) {
    const roles = SUPERVISORES.has(id) ? "tecnico,supervisor" : "tecnico";
    ins.run(id, nombre, roles, seccion, 1);
  }

  // DESACTIVADOS a propósito. La vista de supervisión (fase 3) está aplazada:
  // si entraran hoy no tendrían nada que mirar. La fila se siembra ya para que
  // el día que se abra no haya que migrar nada, solo poner activo = 1.
  for (const [id, nombre] of [["cris", "Cris"], ["carlos", "Carlos"], ["esteban", "Esteban"]]) {
    ins.run(id, nombre, "supervisor", null, 0);
  }
}

/** Da el rol de supervisor a quien le toca y todavía no lo tenga.
 *
 *  La siembra de la migración 7 solo entra en una base nueva (`INSERT OR
 *  IGNORE`), y producción ya la pasó hace tiempo: sin esto, cambiar
 *  `SUPERVISORES` no le cambiaría el rol a nadie allí y habría que correr el
 *  `UPDATE` a mano el día de encender el login.
 *
 *  Se puede repetir sin estropear nada: solo AÑADE el rol que falta, sobre los
 *  que la fila ya tenga. Nunca reescribe la lista entera, que se llevaría por
 *  delante un rol puesto a mano. */
function rolesDeSupervisor(db: Database.Database): void {
  const leer = db.prepare("SELECT roles FROM persona WHERE id = ?");
  const guardar = db.prepare("UPDATE persona SET roles = ? WHERE id = ?");
  for (const id of SUPERVISORES) {
    const fila = leer.get(id) as { roles: string } | undefined;
    if (!fila) continue;
    const roles = fila.roles.split(",").map((r) => r.trim()).filter(Boolean);
    if (roles.includes("supervisor")) continue;
    roles.push("supervisor");
    guardar.run(roles.join(","), id);
  }
}

/** Activa las cuentas de Dirección y le da el rol a Iván.
 *
 *  Se puede repetir sin estropear nada: a Carlos y Esteban se les deja la
 *  lista en `direccion` (que es lo único que deben tener), y a Iván solo se le
 *  AÑADE el rol si le falta, como hace `rolesDeSupervisor`. Ni una ni otra
 *  tocan `pin_hash`: un PIN ya elegido sigue valiendo. Una fila que no existe
 *  se salta. */
function cuentasDeDireccion(db: Database.Database): void {
  const leer = db.prepare("SELECT roles FROM persona WHERE id = ?");
  const activar = db.prepare("UPDATE persona SET roles = 'direccion', activo = 1 WHERE id = ?");
  const guardar = db.prepare("UPDATE persona SET roles = ? WHERE id = ?");
  for (const id of ["carlos", "esteban"]) {
    if (leer.get(id)) activar.run(id);
  }
  const ivan = leer.get("ivan") as { roles: string } | undefined;
  if (ivan) {
    const roles = ivan.roles.split(",").map((r) => r.trim()).filter(Boolean);
    if (!roles.includes("direccion")) {
      roles.push("direccion");
      guardar.run(roles.join(","), "ivan");
    }
  }
}

/** Las seis causas globales, en el orden en que se piensan al revisar. `de`
 *  son las claves de las causas de antes que se convierten en cada una: se
 *  RENOMBRAN conservando el id, así las devoluciones viejas siguen contando. */
const CAUSAS_GLOBALES: ReadonlyArray<{ etiqueta: string; de: readonly string[] }> = [
  { etiqueta: "Medidas", de: ["error en medidas"] },
  { etiqueta: "Documentación incompleta", de: ["notas"] },
  { etiqueta: "Material y acabados", de: ["material equivocado"] },
  { etiqueta: "Corte", de: [] },
  { etiqueta: "Elementos y accesorios", de: [] },
  { etiqueta: "Modelo y colocación", de: ["modelo equivocado"] },
];

/** A qué causa global va el paso de cada causa de antes que no es global. */
const PASO_DE_CAUSA_A_GLOBAL: Readonly<Record<string, string>> = {
  "error en cotas": "medidas",
  "faltan anotacions": "documentacion incompleta",
  "medidas de la lona mal": "medidas",
  "medidas de los aumentos mal": "medidas",
  "tipo de lona equivocado": "material y acabados",
  "faltan anotaciones de material": "documentacion incompleta",
  "faltan elementos": "elementos y accesorios",
  "faltan piezas en el corte": "corte",
  "medidas de corte no corresponden": "corte",
  "falta la simetria": "corte",
};

/** Las que se retiran: lo suyo ya lo recoge una global, y lo que tenían de
 *  paso sigue vivo en la tabla de pasos. En producción las de lona ya estaban
 *  retiradas; esto es para que una base nueva quede igual. */
const CAUSAS_QUE_SE_RETIRAN = Object.keys(PASO_DE_CAUSA_A_GLOBAL);

/** Separa pasos y causas, y deja las causas en las seis globales.
 *
 *  Se puede repetir sin estropear nada: las causas se buscan por clave, y los
 *  pasos solo se crean (y las marcas solo se reapuntan) si la tabla de pasos
 *  está vacía. Los pasos de antes se leen ANTES de tocar las causas, porque
 *  «Modelo equivocado» pasa de TOLDO a común y su paso tiene que seguir siendo
 *  de toldo. */
function pasosDeRevision(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS paso_revision (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      texto      TEXT NOT NULL,
      -- NULL = paso común a todos los pedidos.
      familia    TEXT,
      -- La causa que se marca al devolver si este paso falla.
      causa_id   INTEGER NOT NULL,
      orden      INTEGER NOT NULL DEFAULT 0,
      retirado   INTEGER NOT NULL DEFAULT 0,
      creado_at  TEXT NOT NULL,
      creado_por TEXT
    );
  `);
  type Vieja = { id: number; clave: string; familia: string | null; mira: string | null; retirada: number; orden: number };
  const viejas = db
    .prepare("SELECT id, clave, familia, mira, retirada, orden FROM causa_devolucion WHERE mira IS NOT NULL AND TRIM(mira) <> '' ORDER BY CASE WHEN familia IS NULL THEN 0 ELSE 1 END, familia, orden, id")
    .all() as Vieja[];

  const porClave = db.prepare("SELECT id FROM causa_devolucion WHERE clave = ?");
  const ahora = new Date().toISOString();
  const idDe: Record<string, number> = {};
  CAUSAS_GLOBALES.forEach((g, i) => {
    const clave = claveDeCausa(g.etiqueta);
    let fila = porClave.get(clave) as { id: number } | undefined;
    if (!fila) {
      for (const vieja of g.de) {
        const v = porClave.get(vieja) as { id: number } | undefined;
        if (v) {
          db.prepare("UPDATE causa_devolucion SET etiqueta = ?, clave = ? WHERE id = ?").run(g.etiqueta, clave, v.id);
          fila = v;
          break;
        }
      }
    }
    if (!fila) {
      const r = db
        .prepare("INSERT INTO causa_devolucion (etiqueta, clave, creada_at, familia, orden) VALUES (?, ?, ?, NULL, ?)")
        .run(g.etiqueta, clave, ahora, i + 1);
      fila = { id: Number(r.lastInsertRowid) };
    }
    db.prepare("UPDATE causa_devolucion SET familia = NULL, retirada = 0, orden = ? WHERE id = ?").run(i + 1, fila.id);
    idDe[clave] = fila.id;
  });
  for (const clave of CAUSAS_QUE_SE_RETIRAN) db.prepare("UPDATE causa_devolucion SET retirada = 1 WHERE clave = ?").run(clave);

  const yaHayPasos = (db.prepare("SELECT COUNT(*) AS n FROM paso_revision").get() as { n: number }).n > 0;
  if (yaHayPasos) return;
  const globales = new Set(Object.values(idDe));
  const insPaso = db.prepare(
    "INSERT INTO paso_revision (texto, familia, causa_id, orden, retirado, creado_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const pasoDeCausa = new Map<number, number>();
  for (const v of viejas) {
    const causaId = globales.has(v.id) ? v.id : (idDe[PASO_DE_CAUSA_A_GLOBAL[v.clave] ?? ""] ?? idDe["medidas"]);
    const r = insPaso.run(v.mira!.trim(), v.familia, causaId, v.orden, v.retirada, ahora);
    pasoDeCausa.set(v.id, Number(r.lastInsertRowid));
  }
  // Las marcas en curso apuntaban al id de la causa; ahora, al del paso. Se
  // reescribe la tabla entera: reapuntar fila a fila podría chocar con un id
  // nuevo que coincida con uno viejo todavía sin reapuntar.
  const marcas = db.prepare("SELECT of_id, punto_id, estado, operario_id, at FROM marca_revision").all() as Array<{
    of_id: string; punto_id: number; estado: string; operario_id: string | null; at: string;
  }>;
  db.prepare("DELETE FROM marca_revision").run();
  const insMarca = db.prepare("INSERT INTO marca_revision (of_id, punto_id, estado, operario_id, at) VALUES (?, ?, ?, ?, ?)");
  for (const m of marcas) {
    const paso = pasoDeCausa.get(m.punto_id);
    if (paso !== undefined) insMarca.run(m.of_id, paso, m.estado, m.operario_id, m.at);
  }
}

/** Saca de `por_revisar` a las OF que se quedaron sin revisor.
 *
 *  Vuelve al panel de su autor (`en_curso`) — el mismo destino que
 *  "Recuperar para plantear" cuando lo pulsa él, solo que aquí no hay nadie al
 *  otro lado para pulsarlo. El tiempo ya fichado no se toca: vive en
 *  `fichaje_intervalo`, por OF y no por estado del overlay, así que cambiar
 *  aquí el estado no le quita ni un minuto de planteo.
 *
 *  Una sin autor TAMPOCO tiene panel al que volver. Se trata como "Quitar
 *  autor" trata siempre esa combinación (Board.tsx moverOFs): sin autor, a la
 *  bandeja (`pendiente`) — ya sin revisor tampoco, que es justo lo que tenía.
 *
 *  Se puede repetir sin estropear nada: solo toca filas que SIGAN en
 *  `por_revisar` sin revisor, así que una base ya arreglada no cambia en la
 *  segunda pasada. */
function porRevisarSinRevisor(db: Database.Database): void {
  db.exec(`
    UPDATE of_overlay SET estado = 'en_curso'
     WHERE estado = 'por_revisar' AND revisor_id IS NULL AND autor_id IS NOT NULL;
    UPDATE of_overlay SET estado = 'pendiente'
     WHERE estado = 'por_revisar' AND revisor_id IS NULL AND autor_id IS NULL;
  `);
}

/** Pone al día el esquema. Cada migración va en su transacción y sella su
 *  número; la siguiente arranca solo si la anterior entró. */
function migrar(db: Database.Database): void {
  const hecho = () => db.pragma("user_version", { simple: true }) as number;
  for (const m of MIGRACIONES) {
    if (hecho() >= m.version) continue;
    db.transaction(() => {
      m.aplicar(db);
      db.pragma(`user_version = ${m.version}`);
    })();
  }
}

/** Los movimientos que cuentan para las métricas de rechazo, del registro.
 *
 *  Del REGISTRO y no del estado de las OF: `observacion` guarda solo la
 *  última devolución de cada una, así que una OF que vuelve tres veces
 *  contaría una — y en cuanto se aprueba deja de parecer devuelta. Ver la
 *  cabecera de lib/metricas.ts.
 *
 *  Se filtra por motivo EN SQL y se desdobla el JSON con `json_each`: el
 *  registro lo guarda todo (asignaciones, traspasos, fichajes) y traérselo
 *  entero a memoria para tirar el 90 % sería trabajo por gusto.
 *
 *  `desde`/`hasta` son ISO y opcionales. `hasta` se compara con `<` sobre el
 *  día siguiente en quien llama: aquí llega ya listo.
 *
 *  `seccion` acota a una de las dos: sus números son suyos y mezclarlos no
 *  diría nada de ninguno de los dos equipos. Se filtra por el OPERARIO que
 *  firma el movimiento, porque el registro no guarda la sección — y no hace
 *  falta que la guarde: cada uno trabaja en la suya, así que el histórico se
 *  reparte solo sin migrar nada.
 *
 *  LA APROXIMACIÓN, dicha: si alguien de una sección tocara una OF de la otra
 *  —Ángel supervisa las dos y puede—, ese movimiento contaría en la SUYA y no
 *  en la de la OF. Saber de qué sección es una OF exige preguntárselo a RPS por
 *  cada una, y eso son 7-15 s para afinar un caso que casi no se da.
 *
 *  LA EXCEPCIÓN es quien está en dos secciones (Manuel: Impresión y Diseño).
 *  Para él no vale "cada uno en la suya", así que sus filas se reparten por
 *  la máquina de la OF que guarda `tarea_maquina`, sin preguntar a RPS. Ver
 *  `condicionMetricasSeccionSql`.
 */
export function leerMovimientosMetricas(
  desde?: string,
  hasta?: string,
  seccion?: SeccionId,
): MovimientoRegistrado[] {
  // Los movimientos del ciclo que se miden. `recuperar_planteo` entra aunque no
  // se cuente: cancela la espera en la cola, y sin él una OF recuperada seguiria
  // sumando espera hasta que alguien la mirase meses despues.
  // UNA REVISIÓN EMPIEZA AL PASAR DE «POR REVISAR» A «EN REVISIÓN», la apunte
  // el botón que la apunte. Desde septiembre casi nadie pulsa «Empezar
  // revisión»: el revisor pulsa Fichar y eso la arranca, y queda en el
  // registro como `fichar`. Contando solo `empezar_revision` salían 64
  // revisiones en septiembre de las 329 que hubo, y 10 de 166 en octubre
  // (base del 15/10/2026) — y el % de devueltas, sobre ese denominador
  // encogido, inflado (Iván, 16/10/2026).
  //
  // Mirando el estado de antes (`previos`) y no solo el de después: fichar
  // en una OF que ya estaba en revisión es retomarla, no otra revisión.
  const empiezaRevision = `(json_extract(c.value, '$.estado') = 'en_revision'
      AND EXISTS (SELECT 1 FROM json_each(l.detalle, '$.previos') p
                   WHERE json_extract(p.value, '$.ofId') = json_extract(c.value, '$.ofId')
                     AND json_extract(p.value, '$.estado') = 'por_revisar'))`;
  // Igual con la corrección (21/10/2026): una devuelta que vuelve a «en
  // curso» es que el autor se ha puesto con ella, fichando o con «Retomar».
  // Abre el tramo de corrección y cierra el de espera a corregir.
  const empiezaCorreccion = `(json_extract(c.value, '$.estado') = 'en_curso'
      AND EXISTS (SELECT 1 FROM json_each(l.detalle, '$.previos') p
                   WHERE json_extract(p.value, '$.ofId') = json_extract(c.value, '$.ofId')
                     AND json_extract(p.value, '$.estado') = 'devuelta'))`;
  const filtros = [
    // `aprobar_sin_revision` entra desde que las métricas cuentan volumen: es
    // una de las TRES formas de dar por buena una OF, y sin ella todo el
    // trabajo que no lleva revisión salía de los números como si no existiera.
    `(l.motivo IN ('devolver','empezar_revision','anular','terminar_planteo','aprobar','aprobar_corregida','aprobar_sin_revision','recuperar_planteo') OR ${empiezaRevision} OR ${empiezaCorreccion})`,
  ];
  const args: string[] = [];
  if (seccion) {
    // Los movimientos SIN autor conocido entran en la sección de siempre: los
    // hay en el histórico, y perderlos descuadraría los totales de OT por un
    // detalle de cómo se registraron hace meses. Quien está en dos secciones
    // cuenta por la máquina de la OF (ver `condicionMetricasSeccionSql`).
    const cond = condicionMetricasSeccionSql(
      seccion,
      "l.operario_id",
      (lista) =>
        `EXISTS (SELECT 1 FROM tarea_maquina t
                  WHERE t.of_id = json_extract(c.value, '$.ofId')
                    AND lower(trim(t.maquina)) IN (${lista}))`,
      seccion === SECCION_POR_DEFECTO,
    );
    filtros.push(cond.sql);
    args.push(...cond.args);
  }
  if (desde) {
    filtros.push("l.ts >= ?");
    args.push(desde);
  }
  if (hasta) {
    filtros.push("l.ts < ?");
    args.push(hasta);
  }
  const filas = abrir()
    .prepare(
      `SELECT l.ts AS at,
              CASE WHEN l.motivo <> 'empezar_revision' AND ${empiezaRevision}
                   THEN 'empezar_revision'
                   WHEN ${empiezaCorreccion} THEN 'empezar_correccion'
                   ELSE l.motivo END AS motivo,
              l.operario_id AS operarioId,
              json_extract(c.value, '$.ofId') AS ofId,
              json_extract(c.value, '$.observacion') AS observacion
         FROM acciones_log l, json_each(l.detalle, '$.cambiosOF') c
        WHERE ${filtros.join(" AND ")}
        ORDER BY l.ts`,
    )
    .all(...args) as MovimientoRegistrado[];
  return filas;
}

/** Los pases a Producción, para medir «hasta Producción» (21/10/2026). Uno por
 *  pase, con las OF del pedido en `ofIds`: el pase no lleva `cambiosOF`, y por
 *  eso no sale en `leerMovimientosMetricas`.
 *
 *  La sección va en el propio apunte; los antiguos no la llevan y cuentan como
 *  de la sección de siempre, igual que los movimientos sin autor. «Devolver al
 *  Historial» también marca pasado, pero no es un pase y se queda fuera. */
export function leerPasesMetricas(desde?: string, hasta?: string, seccion?: SeccionId): MovimientoRegistrado[] {
  const filtros = ["l.motivo = 'completar'", "json_extract(l.detalle, '$.completarPedidoId') IS NOT NULL"];
  const args: string[] = [];
  if (seccion) {
    filtros.push(seccion === SECCION_POR_DEFECTO
      ? "(json_extract(l.detalle, '$.seccion') = ? OR json_extract(l.detalle, '$.seccion') IS NULL)"
      : "json_extract(l.detalle, '$.seccion') = ?");
    args.push(seccion);
  }
  if (desde) { filtros.push("l.ts >= ?"); args.push(desde); }
  if (hasta) { filtros.push("l.ts < ?"); args.push(hasta); }
  const filas = abrir()
    .prepare(
      `SELECT l.ts AS at, l.operario_id AS operarioId,
              json_extract(l.detalle, '$.completarPedidoId') AS pedido,
              json_extract(l.detalle, '$.ofIdsPedido') AS ofIds
         FROM acciones_log l
        WHERE ${filtros.join(" AND ")}
        ORDER BY l.ts`,
    )
    .all(...args) as Array<{ at: string; operarioId: string | null; pedido: string; ofIds: string | null }>;
  return filas.map((f) => {
    let ofIds: string[] = [];
    try {
      const v = JSON.parse(f.ofIds ?? "[]") as unknown;
      if (Array.isArray(v)) ofIds = v.filter((x): x is string => typeof x === "string");
    } catch { /* apunte raro: el pase cuenta, sin OF que medir */ }
    return { at: f.at, motivo: "pasar_produccion", ofId: f.pedido, operarioId: f.operarioId, observacion: null, ofIds };
  });
}

/** Cronología de un pedido. Los apuntes antiguos de pase sin sección son de OT.
 * La recuperación no guarda ni pedido ni sección: se reconoce por las tareas
 * afectadas, incluidas las que aún aparecen en un pase antiguo del pedido. */
export function leerAccionesRecorrido(
  pedido: string,
  seccion: SeccionId,
  fuentes: { tareas: readonly string[]; otrasTareas: readonly string[]; ofs: readonly string[] },
  conexion?: Database.Database,
) {
  const compartida = conexion ?? globalThis.__coordinaDb;
  if (!compartida && !existsSync(/*turbopackIgnore: true*/ DB_PATH)) return [];
  const db = compartida ?? new Database(DB_PATH, { readonly: true, fileMustExist: true });
  try {
    const filas = db.prepare(`
      WITH Log AS (
        SELECT id, ts, operario_id, motivo, iif(json_valid(detalle), detalle, '{}') AS datos
        FROM acciones_log
        WHERE motivo IN ('completar', 'devolver_al_historial', 'recuperar_pedido',
          'terminar_planteo', 'aprobar', 'aprobar_sin_revision', 'aprobar_corregida', 'devolver',
          -- Lo que abre o deshace un tramo de planteo o de revisión: con ellos
          -- el recorrido sabe cuándo empezó cada uno (Iván, 14/12/2026).
          'empezar_planteo', 'retomar', 'fichar', 'recuperar_planteo', 'recuperar_aprobada',
          'reabrir', 'volver_a_plantear', 'cerrar_en_rps')
      ), PasesPedido AS (
        SELECT * FROM Log
        WHERE motivo IN ('completar', 'devolver_al_historial')
          AND json_extract(datos, '$.completarPedidoId') = @pedido
      ), Pases AS (
        SELECT * FROM PasesPedido
        WHERE coalesce(json_extract(datos, '$.seccion'), 'ot') = @seccion
      ), Tareas AS (
        SELECT value AS ofId FROM json_each(@tareas)
        UNION SELECT j.value FROM Pases p, json_each(p.datos, '$.ofIdsPedido') j WHERE j.type = 'text'
      ), OtrasTareas AS (
        SELECT value AS ofId FROM json_each(@otrasTareas)
        UNION SELECT j.value FROM PasesPedido p, json_each(p.datos, '$.ofIdsPedido') j
          WHERE j.type = 'text' AND coalesce(json_extract(p.datos, '$.seccion'), 'ot') <> @seccion
      )
      SELECT id, ts, operario_id AS operarioId, motivo, datos, NULL AS ofId, NULL AS observacion, NULL AS estado
      FROM Pases
      UNION ALL
      SELECT l.id, l.ts, l.operario_id, l.motivo, NULL,
        json_extract(l.datos, c.fullkey || '.ofId'), json_extract(l.datos, c.fullkey || '.observacion'),
        json_extract(l.datos, c.fullkey || '.estado')
      FROM Log l, json_each(l.datos, '$.cambiosOF') c
      WHERE l.motivo NOT IN ('completar', 'devolver_al_historial') AND c.type = 'object'
        AND (
          json_extract(l.datos, c.fullkey || '.ofId') IN (SELECT ofId FROM Tareas)
          OR (
            json_extract(l.datos, c.fullkey || '.ofId') NOT IN (SELECT ofId FROM OtrasTareas)
            AND substr(json_extract(l.datos, c.fullkey || '.ofId'), 1, instr(json_extract(l.datos, c.fullkey || '.ofId'), ':') - 1)
              IN (SELECT value FROM json_each(@ofs))
          )
        )
      ORDER BY ts, id
    `).all({
      pedido, seccion, tareas: JSON.stringify(fuentes.tareas), otrasTareas: JSON.stringify(fuentes.otrasTareas), ofs: JSON.stringify(fuentes.ofs),
    }) as {
      id: number; ts: string; operarioId: string | null; motivo: AccionRecorrido["motivo"];
      datos: string | null; ofId: string | null; observacion: string | null; estado: string | null;
    }[];
    const acciones = new Map<number, Pick<AccionRecorrido, "motivo" | "tareas"> & { ts: string; operarioId: string | null }>();
    const propias = new Set(fuentes.tareas);
    const tareasPorPase = new Map<number, AccionRecorrido["tareas"]>();
    for (const f of filas) {
      if (!f.datos) continue;
      const { ofIdsPedido } = JSON.parse(f.datos) as { ofIdsPedido?: unknown };
      if (!Array.isArray(ofIdsPedido)) continue;
      const ids = ofIdsPedido.filter((ofId): ofId is string => typeof ofId === "string");
      for (const id of ids) propias.add(id);
      tareasPorPase.set(f.id, ids.map((ofId) => ({ ofId, observacion: null })));
    }
    for (const f of filas) {
      if (f.ofId && !propias.has(f.ofId)
        && (f.operarioId ? seccionDeOperario(f.operarioId) : SECCION_POR_DEFECTO) !== seccion) continue;
      const accion = acciones.get(f.id) ?? { ts: f.ts, motivo: f.motivo, operarioId: f.operarioId, tareas: [] };
      if (f.ofId) accion.tareas.push({ ofId: f.ofId, observacion: f.observacion, ...(f.estado ? { estado: f.estado } : {}) });
      accion.tareas.push(...(tareasPorPase.get(f.id) ?? []));
      acciones.set(f.id, accion);
    }
    return [...acciones.values()];
  } finally {
    if (!compartida) db.close();
  }
}

/** Los ratos fichados en estas tareas, traspasados a RPS o no: dicen qué días
 *  se planteó y se revisó de verdad. */
export function leerFichajesRecorrido(tareas: readonly string[], conexion?: Database.Database) {
  const compartida = conexion ?? globalThis.__coordinaDb;
  if (!tareas.length || (!compartida && !existsSync(/*turbopackIgnore: true*/ DB_PATH))) return [];
  const db = compartida ?? new Database(DB_PATH, { readonly: true, fileMustExist: true });
  try {
    return db.prepare(`
      SELECT j.value AS ofId, f.rol, f.inicio, f.fin
      FROM fichaje_intervalo f, json_each(iif(json_valid(f.of_ids), f.of_ids, '[]')) j
      WHERE j.value IN (SELECT value FROM json_each(?)) AND f.rol IN ('plantear', 'revisar')
      ORDER BY f.inicio
    `).all(JSON.stringify(tareas)) as { ofId: string; rol: FichajeRecorrido["rol"]; inicio: string; fin: string | null }[];
  } finally {
    if (!compartida) db.close();
  }
}

/** La fecha de salida de cada entrada del log, sellando las que no la tengan.
 *
 *  Se llama al servirlas, no al arrancar: da igual el momento exacto —lo que
 *  importa es que sea la primera vez— y así no hay que acordarse de encadenar
 *  otra cosa al arranque.
 *
 *  `INSERT OR IGNORE`: si ya está, no se toca. Es lo que hace que la fecha no
 *  se mueva nunca, ni al reconstruir ni al reiniciar.
 *
 *  Ojo con una rareza esperada: cada base sella la suya, así que en desarrollo
 *  se ven fechas distintas a las del servidor. Es correcto —cada instalación
 *  estrenó la versión cuando la estrenó— y no afecta a nadie: el log que lee el
 *  equipo es el del servidor. */
export function fechasDeNovedades(ids: readonly string[]): Record<string, string> {
  if (ids.length === 0) return {};
  const db = abrir();
  const ahora = new Date().toISOString();
  const ins = db.prepare(
    "INSERT OR IGNORE INTO novedad_publicada (novedad_id, publicada_at) VALUES (?, ?)",
  );
  db.transaction(() => {
    for (const id of ids) ins.run(id, ahora);
  })();

  const filas = db
    .prepare(
      `SELECT novedad_id, publicada_at FROM novedad_publicada
        WHERE novedad_id IN (${ids.map(() => "?").join(",")})`,
    )
    .all(...ids) as Array<{ novedad_id: string; publicada_at: string }>;
  return Object.fromEntries(filas.map((f) => [f.novedad_id, f.publicada_at]));
}

export interface CausaDevolucion {
  id: number;
  etiqueta: string;
  /** Retirada = ya no se ofrece al devolver, pero sigue existiendo para que
   *  las devoluciones que la usaron se puedan leer. */
  retirada: boolean;
  /** De qué trabajo es (el código de familia de RPS: LONA, TOLDO…). null = de
   *  todas. Las de una familia solo se ofrecen cuando la OF es de esa. */
  familia: string | null;
  /** La misma causa en positivo, para la guía de revisión ("Medidas de la lona
   *  hecha" ↔ "Medidas de la lona mal"). null = no sale en la guía: se puede
   *  marcar al devolver, pero no es un punto que haya que repasar. */
  mira: string | null;
  /** En qué orden se enseña dentro de su familia. Lo pone quien la escribe: el
   *  orden de una guía no es alfabético, es el del repaso. */
  orden: number;
}

/** Las causas de devolución. Con `incluirRetiradas` salen todas, que es lo
 *  que hace falta para PINTAR una devolución vieja; sin ello, solo las que se
 *  ofrecen al devolver hoy. */
export function leerCausasDevolucion(incluirRetiradas = false): CausaDevolucion[] {
  const filas = abrir()
    .prepare(
      `SELECT id, etiqueta, retirada, familia, mira, orden FROM causa_devolucion
        ${incluirRetiradas ? "" : "WHERE retirada = 0"}
        -- Primero las genéricas y luego cada familia; dentro, el orden que puso
        -- quien las escribió. Alfabético dejaba la guía en un orden que no es
        -- el del repaso, y el repaso tiene uno.
        ORDER BY CASE WHEN familia IS NULL THEN 0 ELSE 1 END,
                 familia COLLATE NOCASE,
                 orden,
                 etiqueta COLLATE NOCASE`,
    )
    .all() as Array<{
    id: number;
    etiqueta: string;
    retirada: number;
    familia: string | null;
    mira: string | null;
    orden: number;
  }>;
  return filas.map((f) => ({
    id: f.id,
    etiqueta: f.etiqueta,
    retirada: f.retirada === 1,
    familia: f.familia,
    mira: f.mira,
    orden: f.orden,
  }));
}

/** Crea una causa, o devuelve la que ya decía lo mismo.
 *
 *  NO falla cuando ya existe, y es a propósito: dos revisores pueden crear
 *  "Error en cotas" y "error en cotas" con segundos de diferencia, y lo que
 *  tiene que pasar es que acaben usando la misma —si no, la lista se
 *  deshilacha y las métricas dejan de contar—. Ninguno de los dos se entera,
 *  que es lo correcto: los dos querían lo mismo.
 *
 *  Si la que existía estaba RETIRADA, vuelve a activarse: alguien la necesita
 *  otra vez, y crear una gemela dejaría el histórico partido en dos.
 */
export function crearCausaDevolucion(
  etiqueta: string,
  operarioId: string | null,
  extras: { familia?: string | null; mira?: string | null } = {},
): CausaDevolucion {
  const db = abrir();
  const limpia = etiqueta.trim();
  const clave = claveDeCausa(limpia);
  const familia = extras.familia?.trim() || null;
  const mira = extras.mira?.trim() || null;
  return db.transaction(() => {
    const ya = db
      .prepare(
        "SELECT id, etiqueta, retirada, familia, mira, orden FROM causa_devolucion WHERE clave = ?",
      )
      .get(clave) as
      | {
          id: number;
          etiqueta: string;
          retirada: number;
          familia: string | null;
          mira: string | null;
          orden: number;
        }
      | undefined;
    if (ya) {
      if (ya.retirada === 1)
        db.prepare("UPDATE causa_devolucion SET retirada = 0 WHERE id = ?").run(ya.id);
      return { ...ya, retirada: false };
    }
    // Al final de su familia: quien la crea la está añadiendo, no colándola
    // entre las que ya se repasan.
    const ultimo = db
      .prepare(
        `SELECT MAX(orden) AS n FROM causa_devolucion
          WHERE familia IS ?`,
      )
      .get(familia) as { n: number | null };
    const orden = (ultimo.n ?? 0) + 1;
    const r = db
      .prepare(
        `INSERT INTO causa_devolucion (etiqueta, clave, creada_at, creada_por, familia, mira, orden)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(limpia, clave, new Date().toISOString(), operarioId, familia, mira, orden);
    return { id: Number(r.lastInsertRowid), etiqueta: limpia, retirada: false, familia, mira, orden };
  })();
}

/** Cambia el texto, la familia o la cara en positivo de una causa.
 *
 *  Se edita la MISMA fila y no se crea otra: las devoluciones guardan el id, y
 *  duplicarla partiría en dos el histórico de un mismo fallo. Corregir una
 *  falta de ortografía o afinar la frase tiene que poder hacerse sin perder lo
 *  contado hasta hoy.
 *
 *  La clave se recalcula al cambiar la etiqueta, que es lo que sigue evitando
 *  que acaben existiendo "Falta la simetría" y "falta la simetria". Si ya hay
 *  otra con esa clave, no se toca nada y se devuelve null: quien edita verá que
 *  esa causa ya existe.
 *
 *  `mira` a cadena vacía la saca de la guía; a texto, la mete. Es la misma
 *  edición porque son la misma frase por las dos caras. */
export function editarCausaDevolucion(
  id: number,
  cambios: { etiqueta?: string; familia?: string | null; mira?: string | null; orden?: number },
): CausaDevolucion | null {
  const db = abrir();
  return db.transaction(() => {
    const fila = db
      .prepare(
        "SELECT id, etiqueta, retirada, familia, mira, orden FROM causa_devolucion WHERE id = ?",
      )
      .get(id) as
      | {
          id: number;
          etiqueta: string;
          retirada: number;
          familia: string | null;
          mira: string | null;
          orden: number;
        }
      | undefined;
    if (!fila) return null;

    const etiqueta = cambios.etiqueta?.trim() || fila.etiqueta;
    const clave = claveDeCausa(etiqueta);
    const choca = db
      .prepare("SELECT id FROM causa_devolucion WHERE clave = ? AND id <> ?")
      .get(clave, id) as { id: number } | undefined;
    if (choca) return null;

    const familia =
      cambios.familia === undefined ? fila.familia : (cambios.familia?.trim() || null);
    const mira = cambios.mira === undefined ? fila.mira : (cambios.mira?.trim() || null);
    const orden = cambios.orden === undefined ? fila.orden : cambios.orden;

    db.prepare(
      `UPDATE causa_devolucion
          SET etiqueta = ?, clave = ?, familia = ?, mira = ?, orden = ?
        WHERE id = ?`,
    ).run(etiqueta, clave, familia, mira, orden, id);

    return { id, etiqueta, retirada: fila.retirada === 1, familia, mira, orden };
  })();
}

/** Retira una causa (o la devuelve al servicio). No se borra nunca: las
 *  devoluciones guardan su id, y borrarla dejaría el histórico apuntando a la
 *  nada. */
/** Lo que ya se ha comprobado en estas OF: `ofId → { puntoId: estado }`.
 *
 *  Vacío para las que no tengan nada marcado, que es lo normal: solo hay filas
 *  mientras una revisión está en marcha. */
// ─── Pasos de revisión ───────────────────────────────────────────────────────
// Lo que se mira al revisar, separado de las causas desde la migración 12:
// comunes a todos los pedidos (familia NULL) o de una familia, y cada uno con
// la causa que se marca al devolver si falla. Los mantienen los técnicos desde
// la guía de revisión.

export interface PasoRevision {
  id: number;
  texto: string;
  familia: string | null;
  causaId: number;
  orden: number;
  retirado: boolean;
}

type FilaPaso = { id: number; texto: string; familia: string | null; causa_id: number; orden: number; retirado: number };
const aPaso = (f: FilaPaso): PasoRevision => ({
  id: f.id,
  texto: f.texto,
  familia: f.familia,
  causaId: f.causa_id,
  orden: f.orden,
  retirado: f.retirado === 1,
});

export function leerPasosRevision(incluirRetirados = false): PasoRevision[] {
  const filas = abrir()
    .prepare(
      `SELECT id, texto, familia, causa_id, orden, retirado FROM paso_revision
        ${incluirRetirados ? "" : "WHERE retirado = 0"}
        -- Primero los comunes y luego cada familia; dentro, el orden puesto.
        ORDER BY CASE WHEN familia IS NULL THEN 0 ELSE 1 END, familia COLLATE NOCASE, orden, id`,
    )
    .all() as FilaPaso[];
  return filas.map(aPaso);
}

/** `null` si la causa no existe: un paso sin causa no sabría qué marcar. */
export function crearPasoRevision(
  texto: string,
  causaId: number,
  familia: string | null,
  operarioId: string | null,
): PasoRevision | null {
  const db = abrir();
  const limpio = texto.trim();
  if (!limpio) return null;
  const fam = familia?.trim() || null;
  return db.transaction(() => {
    if (!db.prepare("SELECT 1 FROM causa_devolucion WHERE id = ?").get(causaId)) return null;
    const ultimo = db.prepare("SELECT MAX(orden) AS n FROM paso_revision WHERE familia IS ?").get(fam) as { n: number | null };
    const r = db
      .prepare("INSERT INTO paso_revision (texto, familia, causa_id, orden, retirado, creado_at, creado_por) VALUES (?, ?, ?, ?, 0, ?, ?)")
      .run(limpio, fam, causaId, (ultimo.n ?? 0) + 1, new Date().toISOString(), operarioId);
    return aPaso(db.prepare("SELECT id, texto, familia, causa_id, orden, retirado FROM paso_revision WHERE id = ?").get(Number(r.lastInsertRowid)) as FilaPaso);
  })();
}

export function editarPasoRevision(
  id: number,
  cambios: { texto?: string; familia?: string | null; causaId?: number; orden?: number; retirado?: boolean },
): PasoRevision | null {
  const db = abrir();
  return db.transaction(() => {
    const fila = db.prepare("SELECT id, texto, familia, causa_id, orden, retirado FROM paso_revision WHERE id = ?").get(id) as FilaPaso | undefined;
    if (!fila) return null;
    const texto = cambios.texto?.trim() || fila.texto;
    const familia = cambios.familia === undefined ? fila.familia : cambios.familia?.trim() || null;
    const causaId = cambios.causaId ?? fila.causa_id;
    if (!db.prepare("SELECT 1 FROM causa_devolucion WHERE id = ?").get(causaId)) return null;
    const orden = cambios.orden ?? fila.orden;
    const retirado = cambios.retirado === undefined ? fila.retirado : cambios.retirado ? 1 : 0;
    db.prepare("UPDATE paso_revision SET texto = ?, familia = ?, causa_id = ?, orden = ?, retirado = ? WHERE id = ?").run(
      texto, familia, causaId, orden, retirado, id,
    );
    return aPaso({ id, texto, familia, causa_id: causaId, orden, retirado });
  })();
}

export function leerMarcasRevision(
  ofIds: readonly string[],
): Record<string, Record<number, string>> {
  if (ofIds.length === 0) return {};
  const filas = abrir()
    .prepare(
      `SELECT of_id, punto_id, estado FROM marca_revision
        WHERE of_id IN (${ofIds.map(() => "?").join(",")})`,
    )
    .all(...ofIds) as Array<{ of_id: string; punto_id: number; estado: string }>;

  const salida: Record<string, Record<number, string>> = {};
  for (const f of filas) {
    (salida[f.of_id] ??= {})[f.punto_id] = f.estado;
  }
  return salida;
}

/** Los comentarios de los pasos que fallan («la cota del primer ollao»), con
 *  la misma forma que `leerMarcasRevision`. Solo los que tienen texto. */
export function leerComentariosRevision(
  ofIds: readonly string[],
): Record<string, Record<number, string>> {
  if (ofIds.length === 0) return {};
  const filas = abrir()
    .prepare(
      `SELECT of_id, punto_id, comentario FROM marca_revision
        WHERE comentario IS NOT NULL AND comentario <> ''
          AND of_id IN (${ofIds.map(() => "?").join(",")})`,
    )
    .all(...ofIds) as Array<{ of_id: string; punto_id: number; comentario: string }>;
  const salida: Record<string, Record<number, string>> = {};
  for (const f of filas) (salida[f.of_id] ??= {})[f.punto_id] = f.comentario;
  return salida;
}

/** Marca (o desmarca, con `estado` null) un punto en varias OF a la vez.
 *
 *  VARIAS porque la guía es del PEDIDO: el revisor mira el trabajo entero y va
 *  marcando una sola lista, aunque el pedido traiga cuatro OF. Guardarlo por OF
 *  es lo que permite después dejar volver una sola. */
export function marcarPuntoRevision(
  ofIds: readonly string[],
  puntoId: number,
  estado: string | null,
  operarioId: string | null,
  /** Qué falla. `undefined` deja el que hubiera; solo cuenta en un ✗: al
   *  pasar a ✓ se borra, que ya no hay fallo que contar. */
  comentario?: string | null,
): void {
  if (ofIds.length === 0) return;
  const db = abrir();
  const ahora = new Date().toISOString();
  db.transaction(() => {
    for (const ofId of ofIds) {
      if (estado === null) {
        db.prepare("DELETE FROM marca_revision WHERE of_id = ? AND punto_id = ?").run(
          ofId,
          puntoId,
        );
        continue;
      }
      db.prepare(
        `INSERT INTO marca_revision (of_id, punto_id, estado, operario_id, at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(of_id, punto_id) DO UPDATE SET
           estado = excluded.estado, operario_id = excluded.operario_id, at = excluded.at`,
      ).run(ofId, puntoId, estado, operarioId, ahora);
      if (estado !== "falla") {
        db.prepare("UPDATE marca_revision SET comentario = NULL WHERE of_id = ? AND punto_id = ?").run(ofId, puntoId);
      } else if (comentario !== undefined) {
        db.prepare("UPDATE marca_revision SET comentario = ? WHERE of_id = ? AND punto_id = ?").run(
          comentario?.trim() || null,
          ofId,
          puntoId,
        );
      }
    }
  })();
}

/** Borra lo comprobado de estas OF: su revisión ha terminado.
 *
 *  Se llama al aprobar y al devolver. Si la OF vuelve a revisión más adelante
 *  es otra revisión distinta y se repasa entera; conservar los ✓ de la anterior
 *  sería dar por mirado lo que nadie ha vuelto a mirar. */
export function limpiarMarcasRevision(ofIds: readonly string[]): void {
  if (ofIds.length === 0) return;
  abrir()
    .prepare(`DELETE FROM marca_revision WHERE of_id IN (${ofIds.map(() => "?").join(",")})`)
    .run(...ofIds);
}

export function retirarCausaDevolucion(id: number, retirada: boolean): boolean {
  return (
    abrir()
      .prepare("UPDATE causa_devolucion SET retirada = ? WHERE id = ?")
      .run(retirada ? 1 : 0, id).changes > 0
  );
}
interface FilaOverlay {
  of_id: string;
  autor_id: string | null;
  revisor_id: string | null;
  estado: string;
  observacion: string | null;
  revisada: number;
  updated_at: string;
  cerrada_rps_at: string | null;
  cerrada_rps_por: string | null;
  cerrada_rps_modo: string | null;
  cerrada_rps_gemela: string | null;
}

const OVERLAY_COLUMNAS = `of_id, autor_id, revisor_id, estado, observacion, revisada, updated_at,
              cerrada_rps_at, cerrada_rps_por, cerrada_rps_modo, cerrada_rps_gemela`;

function filaACambioOF(fila: FilaOverlay): CambioOF | null {
  if (!ESTADOS_OF.has(fila.estado)) return null; // fila corrupta: ignorar
  return {
    ofId: fila.of_id,
    autorId: fila.autor_id,
    revisorId: fila.revisor_id,
    estado: fila.estado as CambioOF["estado"],
    observacion: fila.observacion,
    revisada: fila.revisada === 1,
    actualizadoAt: fila.updated_at,
    // Las tres primeras columnas van juntas o ninguna: solo se escriben
    // desde la misma llamada a upsertOF (ver guardarMutacion). La gemela es
    // aparte: puede faltar aunque la OF SÍ esté cerrada (el caso normal, sin
    // trampa 2/02, o ya reintentada).
    cerradaRps:
      fila.cerrada_rps_at && fila.cerrada_rps_por && fila.cerrada_rps_modo
        ? {
            at: fila.cerrada_rps_at,
            por: fila.cerrada_rps_por,
            modo: fila.cerrada_rps_modo as "sombra" | "ensayo" | "activo",
            gemelaSinEscribir: fila.cerrada_rps_gemela ?? undefined,
          }
        : undefined,
  };
}

export function leerOverlay(seccion: SeccionId = SECCION_POR_DEFECTO): Overlay {
  const db = abrir();
  const ofs = new Map<string, CambioOF>();
  for (const fila of db
    .prepare(`SELECT ${OVERLAY_COLUMNAS} FROM of_overlay`)
    .all() as FilaOverlay[]) {
    const c = filaACambioOF(fila);
    if (c) ofs.set(c.ofId, c);
  }
  const pasos = leerPedidosPasados(seccion);
  const recuperados = new Set(
    (db
      .prepare("SELECT DISTINCT pedido FROM of_retenida WHERE seccion = ? AND motivo = 'recuperada'")
      .all(seccion) as Array<{ pedido: string }>).map((f) => f.pedido),
  );
  const ofsVistas = new Map(
    (db
      .prepare("SELECT pedido_id, of_ids FROM pedido_ofs_vistas WHERE seccion = ?")
      .all(seccion) as Array<{ pedido_id: string; of_ids: string }>).map(
      (f) => [f.pedido_id, new Set(JSON.parse(f.of_ids) as string[])] as const,
    ),
  );
  return { ofs, pedidosCompletados: new Set(pasos.keys()), pasos, recuperados, devoluciones: leerDevoluciones(ofs), ofsVistas };
}

/** Quién la devolvió, cuándo, en qué vuelta va y qué lleva marcado el autor,
 *  para las OF que tienen una corrección que enseñar (ver `correccionDe`).
 *
 *  Sin columnas nuevas: cada «devolver» ya queda en `acciones_log` con quién y
 *  cuándo, y contar las de una OF da la vuelta. Va por el índice de `motivo`
 *  (ver `prepararCorreccionHecha`): son unos cientos de filas de las decenas
 *  de miles del registro. */
function leerDevoluciones(ofs: ReadonlyMap<string, CambioOF>): Map<string, InfoDevolucion> {
  const salida = new Map<string, InfoDevolucion>();
  const conCorreccion = new Set([...ofs.values()].filter((c) => correccionDe(c)).map((c) => c.ofId));
  if (conCorreccion.size === 0) return salida;
  const db = abrir();
  const filas = db
    .prepare(
      `SELECT json_extract(c.value, '$.ofId') AS ofId, l.operario_id AS por, l.ts AS at
         FROM acciones_log l, json_each(l.detalle, '$.cambiosOF') c
        WHERE l.motivo = 'devolver' AND json_valid(l.detalle)
        ORDER BY l.id`,
    )
    .all() as Array<{ ofId: string | null; por: string | null; at: string }>;
  for (const f of filas) {
    if (!f.ofId || !conCorreccion.has(f.ofId)) continue;
    const previa = salida.get(f.ofId);
    salida.set(f.ofId, { por: f.por, at: f.at, vuelta: (previa?.vuelta ?? 0) + 1, hechas: [] });
  }
  // Lo marcado, solo si es de la nota de AHORA: una devolución nueva empieza
  // limpia aunque queden filas de la anterior.
  for (const f of db.prepare("SELECT of_id, huella, indice FROM correccion_hecha ORDER BY indice").all() as Array<{
    of_id: string;
    huella: string;
    indice: number;
  }>) {
    const info = salida.get(f.of_id);
    const obs = ofs.get(f.of_id)?.observacion;
    if (info && obs && huellaNota(obs) === f.huella) info.hechas.push(f.indice);
  }
  return salida;
}

/** Guarda lo que el autor lleva marcado como corregido. SOLO INFORMATIVO
 *  (Iván, 27/11/2026): no bloquea pasar a revisión ni nada más; sirve para que
 *  la lista sea la misma desde cualquier PC y para quien coja la OF después.
 *
 *  Solo el AUTOR de la OF, y solo con una corrección viva: lo marcado se ata a
 *  la huella de la nota actual. */
export function guardarCorreccionHecha(
  ofId: string,
  indices: readonly number[],
  operarioId: string,
): "ok" | "sin_correccion" | "no_autor" {
  const db = abrir();
  const fila = db.prepare("SELECT autor_id, estado, observacion FROM of_overlay WHERE of_id = ?").get(ofId) as
    | { autor_id: string | null; estado: string; observacion: string | null }
    | undefined;
  if (!fila || !correccionDe(fila) || !fila.observacion) return "sin_correccion";
  if (fila.autor_id !== operarioId) return "no_autor";
  const huella = huellaNota(fila.observacion);
  const ahora = new Date().toISOString();
  db.transaction(() => {
    db.prepare("DELETE FROM correccion_hecha WHERE of_id = ?").run(ofId);
    const ins = db.prepare(
      "INSERT OR IGNORE INTO correccion_hecha (of_id, huella, indice, operario_id, at) VALUES (?, ?, ?, ?, ?)",
    );
    for (const i of indices) ins.run(ofId, huella, i, operarioId, ahora);
  })();
  return "ok";
}

/** Cómo estaban las OF de un pedido recuperado JUSTO ANTES de recuperarlo,
 *  por id. Sale del `previos` del último `recuperar_pedido` del log que tocó
 *  todas esas OF. Una OF sin fila en el overlay antes de recuperar no sale
 *  (no había nada guardado que devolverle). */
export function previosDeRecuperacion(ofIds: readonly string[]): Map<string, CambioOF> {
  const salida = new Map<string, CambioOF>();
  if (ofIds.length === 0) return salida;
  const filas = abrir()
    .prepare("SELECT detalle FROM acciones_log WHERE motivo = 'recuperar_pedido' ORDER BY id DESC")
    .all() as Array<{ detalle: string }>;
  for (const f of filas) {
    let d: { cambiosOF?: CambioOF[]; previos?: CambioOF[] } | null;
    try {
      d = JSON.parse(f.detalle) as { cambiosOF?: CambioOF[]; previos?: CambioOF[] } | null;
    } catch {
      continue;
    }
    const tocadas = new Set((d?.cambiosOF ?? []).map((c) => c.ofId));
    if (!ofIds.every((id) => tocadas.has(id))) continue;
    for (const p of d?.previos ?? []) if (ofIds.includes(p.ofId)) salida.set(p.ofId, p);
    return salida;
  }
  return salida;
}

/** El overlay de solo estas OF, sin barrer `of_overlay` entera.
 *
 *  Lo usa POST /api/fichaje en cada fichaje: de las filas que pueda tener la
 *  tabla, aquí solo hacen falta las pocas que se están fichando ahora mismo,
 *  para mirar si alguna lleva la marca «cerrada en RPS». `leerOverlay()` a
 *  secas leía la tabla entera en cada POST solo para eso. */
export function leerOverlayDeOfs(ofIds: readonly string[]): Map<string, CambioOF> {
  const ofs = new Map<string, CambioOF>();
  if (ofIds.length === 0) return ofs;
  const filas = abrir()
    .prepare(
      `SELECT ${OVERLAY_COLUMNAS} FROM of_overlay WHERE of_id IN (${ofIds.map(() => "?").join(",")})`,
    )
    .all(...ofIds) as FilaOverlay[];
  for (const fila of filas) {
    const c = filaACambioOF(fila);
    if (c) ofs.set(c.ofId, c);
  }
  return ofs;
}

/** Filas de `of_overlay` de estas OF, agrupadas por número de OF (lo que va
 *  antes de `:` en `of_id`). Para la integración de solo lectura con la web
 *  de planteamientos (`/api/integracion/ofs`): una OF puede tener varias
 *  tareas y allí se decide cuál manda. Trae también `revisor_id`, el único
 *  dato de personas que sale: planteamientos lo pone en su campo REVISOR.
 *
 *  Cada fila lleva también la SECCIÓN de su tarea, porque planteamientos solo
 *  quiere la revisión de Oficina Técnica (ver `filasDeOficinaTecnica`). Se
 *  decide con lo más fiable que haya:
 *    1. el recurso de la tarea en RPS (`tarea_maquina`): es lo que de verdad
 *       dice de qué centro es la tarea, aunque la haya tocado otra persona;
 *    2. si no está, quién la hizo (`autor_id`) y si no quién la revisó
 *       (`revisor_id`), solo si es alguien del mapa de operarios;
 *    3. si tampoco, null: "no se sabe", que NO es lo mismo que OT. */
export function leerOverlayPorOrdenes(
  ordenes: readonly string[],
): Map<string, FilaOverlayConSeccion[]> {
  const porOrden = new Map<string, FilaOverlayConSeccion[]>();
  if (ordenes.length === 0) return porOrden;
  const filas = abrir()
    .prepare(
      `SELECT substr(o.of_id, 1, instr(o.of_id || ':', ':') - 1) AS orden, o.estado, o.observacion,
              o.updated_at AS updatedAt, o.revisor_id AS revisorId, o.autor_id AS autorId,
              t.maquina AS maquina
         FROM of_overlay o
         LEFT JOIN tarea_maquina t ON t.of_id = o.of_id
        WHERE substr(o.of_id, 1, instr(o.of_id || ':', ':') - 1) IN (${ordenes.map(() => "?").join(",")})`,
    )
    .all(...ordenes) as Array<FilaOverlayOf & { orden: string; autorId: string | null; maquina: string | null }>;
  for (const { orden, maquina, ...fila } of filas) {
    const seccion =
      seccionDeRecurso(maquina) ??
      seccionConocidaDeOperario(fila.autorId ?? null) ??
      seccionConocidaDeOperario(fila.revisorId);
    const lista = porOrden.get(orden) ?? [];
    lista.push({ ...fila, seccion });
    porOrden.set(orden, lista);
  }
  return porOrden;
}

/** OF que esta sección sigue enseñando en el tablero aunque RPS ya no las
 *  traiga (ver el comentario de la tabla `of_retenida`). Las suma
 *  `filasDeLaSeccion` (server/rps.ts) a lo que trae la vista u OLANET. */
export function leerOfsRetenidas(seccion: SeccionId): OfRetenida[] {
  const filas = abrir()
    .prepare("SELECT of_id AS ofId, pedido, motivo, por, at FROM of_retenida WHERE seccion = ?")
    .all(seccion) as Array<{ ofId: string; pedido: string; motivo: string; por: string | null; at: string }>;
  return filas.map((f) => ({ ...f, motivo: f.motivo as MotivoRetenida }));
}

export interface PasoAProduccion {
  at: string; // ISO
  operarioId: string | null;
  ofIds?: string[];
}

/** Cuándo y quién pasó cada pedido a Producción, por id de pedido. La hora es
 *  la del botón en CoordinaOT, más fiel que la de RPS: la de RPS es cuando
 *  OLANET registró el cambio de estado, y puede ir por detrás. Solo existe
 *  para lo pasado desde aquí. */
export function leerPedidosPasados(seccion: SeccionId = SECCION_POR_DEFECTO): Map<string, PasoAProduccion> {
  const filas = abrir()
    .prepare(
      "SELECT pedido_id, updated_at, pasado_por, of_ids FROM pedido_paso_seccion WHERE seccion = ?",
    )
    .all(seccion) as Array<{ pedido_id: string; updated_at: string; pasado_por: string | null; of_ids: string | null }>;
  return new Map(
    filas.map((f) => [f.pedido_id, { at: f.updated_at, operarioId: f.pasado_por, ...(f.of_ids ? { ofIds: JSON.parse(f.of_ids) as string[] } : {}) }]),
  );
}

export type MotivoRetenida = "cerrada" | "recuperada" | "del_pedido";

export interface OfRetenida {
  ofId: string;
  pedido: string;
  motivo: MotivoRetenida;
  por: string | null;
  at: string;
}

export interface Mutacion {
  seccion?: SeccionId;
  ofIdsPedido?: string[];
  operarioId: string | null;
  motivo: string;
  cambiosOF?: CambioOF[];
  /** Cómo estaban esas OF antes, según el cliente. Solo se usa para las que
   *  todavía no tienen fila en `of_overlay`: ver `guardarMutacion`. */
  previosOF?: CambioOF[];
  completarPedidoId?: string;
  /** Filas que ENTRAN en `of_retenida`, en la misma transacción. Una sola OF
   *  (cerrar una OF suelta) o varias de golpe (recuperar un pedido entero). */
  ofRetenida?: OfRetenida | OfRetenida[];
  /** Ids que SALEN de `of_retenida`, en la misma transacción. Lo usa
   *  "Volver a plantear": la OF deja de estar retenida y vuelve a depender
   *  solo de lo que traiga RPS/OLANET. */
  quitarRetenida?: string[];
  /** De quién creía el navegador que era cada OF a la que le pone autor.
   *  Si al guardar resulta que ya es de otra persona, no se guarda NADA y se
   *  lanza `ConflictoAutor`: dos personas cogiendo el mismo pedido, gana la
   *  primera. Ver `api/estado` y Board.tsx `arrancarFichaje`. */
  autorEsperado?: Record<string, string | null>;
  /** Por pedido, las OF que tenía en pantalla quien le pone autor. Se suman a
   *  `pedido_ofs_vistas` (ver allí). Lo manda el navegador: solo decide un
   *  aviso, no un permiso. */
  ofsVistas?: Record<string, string[]>;
}

/** Alguien ha cogido la OF mientras tu pantalla aún la enseñaba como antes. */
export class ConflictoAutor extends Error {
  constructor(public readonly conflictos: Array<{ ofId: string; autorId: string }>) {
    super("Otra persona acaba de coger este trabajo.");
    this.name = "ConflictoAutor";
  }
}

/** Aplica una mutación completa en una transacción y la deja en el log. */
export function guardarMutacion(m: Mutacion): void {
  const db = abrir();
  const ahora = new Date().toISOString();
  // `revisada` NO viene del cliente: se deduce aquí de que el estado que llega
  // sea `en_revision`, y el MAX la hace de una sola dirección —una vez que
  // alguien la revisó, eso ya pasó y ningún movimiento posterior lo borra—.
  const upsertOF = db.prepare(`
    INSERT INTO of_overlay (of_id, autor_id, revisor_id, estado, observacion, updated_at, revisada,
                             cerrada_rps_at, cerrada_rps_por, cerrada_rps_modo, cerrada_rps_gemela)
    VALUES (@ofId, @autorId, @revisorId, @estado, @observacion, @ahora, @revisada,
            @cerradaRpsAt, @cerradaRpsPor, @cerradaRpsModo, @cerradaRpsGemela)
    ON CONFLICT(of_id) DO UPDATE SET
      autor_id = excluded.autor_id,
      revisor_id = excluded.revisor_id,
      estado = excluded.estado,
      observacion = excluded.observacion,
      updated_at = excluded.updated_at,
      revisada = MAX(of_overlay.revisada, excluded.revisada),
      cerrada_rps_at = excluded.cerrada_rps_at,
      cerrada_rps_por = excluded.cerrada_rps_por,
      cerrada_rps_modo = excluded.cerrada_rps_modo,
      cerrada_rps_gemela = excluded.cerrada_rps_gemela
  `);
  const upsertRetenida = db.prepare(`
    INSERT INTO of_retenida (of_id, pedido, seccion, motivo, por, at)
    VALUES (@ofId, @pedido, @seccion, @motivo, @por, @at)
    ON CONFLICT(of_id, seccion) DO UPDATE SET
      pedido = excluded.pedido, motivo = excluded.motivo, por = excluded.por, at = excluded.at
  `);
  const deleteRetenida = db.prepare("DELETE FROM of_retenida WHERE of_id = ? AND seccion = ?");
  const deleteRetenidaDelPedido = db.prepare("DELETE FROM of_retenida WHERE pedido = ? AND seccion = ?");
  const upsertPedido = db.prepare(`
    INSERT INTO pedido_paso_seccion (pedido_id, seccion, updated_at, pasado_por, of_ids)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(pedido_id, seccion) DO UPDATE SET
      updated_at = excluded.updated_at,
      pasado_por = excluded.pasado_por,
      of_ids = excluded.of_ids
  `);
  const log = db.prepare(
    "INSERT INTO acciones_log (ts, operario_id, motivo, detalle) VALUES (?, ?, ?, ?)",
  );
  // El cliente manda el snapshot NUEVO de cada OF; el anterior solo lo sabe el
  // servidor, y hace falta para poder decir "antes Tamara" en los avisos.
  const leerPrevio = db.prepare(
    "SELECT of_id AS ofId, autor_id AS autorId, revisor_id AS revisorId, estado, observacion FROM of_overlay WHERE of_id = ?",
  );

  // Respaldo del cliente para las OF que aún no tienen fila en el overlay.
  // No es un capricho: RPS trae OF que YA tienen autor (quien las imputó allí)
  // y que CoordinaOT no ha tocado nunca. Sin esto, el primer traspaso de una
  // de ellas no dejaría previo, y por tanto no avisaría a nadie — justo lo
  // contrario del principio de que ningún cambio es silencioso.
  const previoCliente = new Map((m.previosOF ?? []).map((p) => [p.ofId, p]));

  db.transaction(() => {
    // Primero el candado de autor, dentro de la transacción: entre leer y
    // escribir no se cuela nadie. Solo las OF que YA tienen fila: una que
    // CoordinaOT no ha tocado nunca la ve igual el navegador que el servidor
    // (sale de RPS), así que no hay foto vieja que comparar.
    if (m.autorEsperado) {
      const conflictos: Array<{ ofId: string; autorId: string }> = [];
      for (const c of m.cambiosOF ?? []) {
        if (!Object.hasOwn(m.autorEsperado, c.ofId)) continue;
        const guardado = leerPrevio.get(c.ofId) as CambioOF | undefined;
        const actual = guardado?.autorId ?? null;
        if (guardado && actual !== null && actual !== m.autorEsperado[c.ofId] && actual !== c.autorId)
          conflictos.push({ ofId: c.ofId, autorId: actual });
      }
      if (conflictos.length > 0) throw new ConflictoAutor(conflictos);
    }
    // Se lee ANTES de los upserts: después ya solo quedaría el estado nuevo.
    const previos = (m.cambiosOF ?? [])
      .map(
        (c) => (leerPrevio.get(c.ofId) as CambioOF | undefined) ?? previoCliente.get(c.ofId),
      )
      .filter((x): x is CambioOF => x !== undefined);
    for (const c of m.cambiosOF ?? [])
      upsertOF.run({
        ofId: c.ofId,
        autorId: c.autorId,
        revisorId: c.revisorId,
        estado: c.estado,
        observacion: c.observacion,
        ahora,
        revisada: c.estado === "en_revision" ? 1 : 0,
        // undefined ("no lo sé", CambioOF construidos antes de esta marca) se
        // trata igual que null: cada mutación manda el snapshot COMPLETO de
        // la OF, así que quien de verdad quiera conservar la marca tiene que
        // incluirla, igual que ya pasa con autorId o estado.
        cerradaRpsAt: c.cerradaRps?.at ?? null,
        cerradaRpsPor: c.cerradaRps?.por ?? null,
        cerradaRpsModo: c.cerradaRps?.modo ?? null,
        cerradaRpsGemela: c.cerradaRps?.gemelaSinEscribir ?? null,
      });
    if (m.ofsVistas) {
      const seccionVistas = m.seccion ?? seccionDeOperario(m.operarioId ?? "");
      const leerVistas = db.prepare("SELECT of_ids FROM pedido_ofs_vistas WHERE pedido_id = ? AND seccion = ?");
      const upsertVistas = db.prepare(`
        INSERT INTO pedido_ofs_vistas (pedido_id, seccion, of_ids, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(pedido_id, seccion) DO UPDATE SET of_ids = excluded.of_ids, updated_at = excluded.updated_at
      `);
      for (const [pedidoId, ids] of Object.entries(m.ofsVistas)) {
        const fila = leerVistas.get(pedidoId, seccionVistas) as { of_ids: string } | undefined;
        const union = new Set<string>(fila ? (JSON.parse(fila.of_ids) as string[]) : []);
        for (const id of ids) union.add(id);
        upsertVistas.run(pedidoId, seccionVistas, JSON.stringify([...union].sort()), ahora);
      }
    }
    if (m.completarPedidoId) upsertPedido.run(m.completarPedidoId, m.seccion ?? seccionDeOperario(m.operarioId ?? ""), ahora, m.operarioId, m.ofIdsPedido ? JSON.stringify(m.ofIdsPedido) : null);

    for (const r of Array.isArray(m.ofRetenida) ? m.ofRetenida : m.ofRetenida ? [m.ofRetenida] : [])
      upsertRetenida.run({ ofId: r.ofId, pedido: r.pedido, seccion: m.seccion ?? seccionDeOperario(m.operarioId ?? ""), motivo: r.motivo, por: r.por, at: r.at });
    for (const ofId of m.quitarRetenida ?? [])
      deleteRetenida.run(ofId, m.seccion ?? seccionDeOperario(m.operarioId ?? ""));
    // Al pasar el pedido, sea cual sea el motivo por el que estuviera
    // retenida alguna de sus OF: desde este momento el pedido depende otra
    // vez solo de RPS, que es lo que tiene que pasar.
    if (m.completarPedidoId)
      deleteRetenidaDelPedido.run(m.completarPedidoId, m.seccion ?? seccionDeOperario(m.operarioId ?? ""));

    // La revisión de esta OF ha terminado: lo comprobado ya no vale para nada
    // y se borra. Va AQUÍ, en la misma transacción que el cambio de estado, y
    // no en el cliente: así no depende de que nadie se acuerde de pedirlo, y
    // una OF que salga de revisión por cualquier camino —aprobar, devolver,
    // darla por corregida, anularla— queda limpia igual.
    const cierraRevision =
      m.motivo === "aprobar" ||
      m.motivo === "devolver" ||
      m.motivo === "aprobar_corregida" ||
      m.motivo === "aprobar_sin_revision" ||
      m.motivo === "anular" ||
      // Darla por terminada en RPS la deja aprobada sin pasar por aquí: lo
      // que quedara marcado de una revisión anterior ya no vale.
      m.motivo === "cerrar_en_rps" ||
      // Salir de la revisión sin decidir nada también la cierra: quien la
      // suelta o la manda atrás no ha comprobado lo que quede marcado, y el
      // siguiente que la coja tiene que repasarla entera.
      m.motivo === "soltar_revision" ||
      m.motivo === "recuperar_planteo";
    if (cierraRevision) {
      const ids = (m.cambiosOF ?? []).map((c) => c.ofId);
      if (ids.length > 0) {
        db.prepare(
          `DELETE FROM marca_revision WHERE of_id IN (${ids.map(() => "?").join(",")})`,
        ).run(...ids);
      }
    }

    log.run(
      ahora,
      m.operarioId,
      m.motivo,
      JSON.stringify({
        cambiosOF: m.cambiosOF ?? [],
        previos,
        completarPedidoId: m.completarPedidoId ?? null,
        ...(m.completarPedidoId ? { seccion: m.seccion ?? seccionDeOperario(m.operarioId ?? ""), ofIdsPedido: m.ofIdsPedido ?? [] } : {}),
      }),
    );
  })();
  // Los demás navegadores lo piden al momento (ver cambios-tablero.ts).
  marcarCambioTablero();
}

export interface AccionLog {
  id: number;
  ts: string;
  operarioId: string | null;
  motivo: string;
  cambiosOF: CambioOF[];
  previos: CambioOF[];
}

/** Movimientos registrados desde `desde` (ISO), del más reciente al más
 *  antiguo. Es la materia prima de los avisos de traspaso: un cambio de manos
 *  no deja marca en la OF, así que solo se puede saber leyendo el registro. */
export function leerAccionesDesde(desde: string): AccionLog[] {
  const filas = abrir()
    .prepare(
      "SELECT id, ts, operario_id, motivo, detalle FROM acciones_log WHERE ts >= ? ORDER BY id DESC",
    )
    .all(desde) as Array<{
    id: number;
    ts: string;
    operario_id: string | null;
    motivo: string;
    detalle: string;
  }>;
  return filas.flatMap((f) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(f.detalle);
    } catch {
      return []; // fila corrupta: se ignora, nunca se propaga a medias
    }
    // JSON.parse("null") o JSON.parse("42") no lanzan: son JSON sintácticamente
    // válido pero no el objeto que se espera. Si no se comprueba aquí, el acceso
    // a d.cambiosOF revienta FUERA del try y tira la lectura ENTERA en vez de
    // descartar solo esta fila (mismo criterio que filaAIntervalo en fichaje-db.ts).
    if (typeof parsed !== "object" || parsed === null) return [];
    const d = parsed as { cambiosOF?: CambioOF[]; previos?: CambioOF[] };
    return [
      {
        id: f.id,
        ts: f.ts,
        operarioId: f.operario_id,
        motivo: f.motivo,
        cambiosOF: d.cambiosOF ?? [],
        previos: d.previos ?? [],
      },
    ];
  });
}

/** Conexión compartida (misma que el flujo). La usan otros módulos de datos
 *  propios, p. ej. fichaje-db.ts, para no duplicar apertura ni esquema. */
export function getDb(): Database.Database {
  return abrir();
}

/** Marca avisos como vistos por un operario.
 *
 *  La clave es la pareja (operario, movimiento) y no una marca de "último
 *  visto": los avisos se apagan de uno en uno, al abrir el pedido al que
 *  pertenecen, y un mismo movimiento le llega a dos personas que lo verán en
 *  momentos distintos. */
export function marcarAvisosVistos(operarioId: string, claves: string[]): void {
  if (claves.length === 0) return;
  const db = abrir();
  const ins = db.prepare(
    "INSERT OR IGNORE INTO aviso_visto (operario_id, clave, visto_at) VALUES (?, ?, ?)",
  );
  const ahora = new Date().toISOString();
  db.transaction(() => {
    for (const clave of claves) ins.run(operarioId, clave, ahora);
  })();
}

/** Cómo se revisó cada rectificado de la sección, por código de NC. */
export function leerMarcasRectificado(seccion: SeccionId): Map<string, MarcaRectificado> {
  const filas = abrir()
    .prepare("SELECT nc, resultado, quien, nombre, en FROM rectificado_marca WHERE seccion = ?")
    .all(seccion) as Array<MarcaRectificado & { nc: string }>;
  return new Map(filas.map(({ nc, ...marca }) => [nc, marca]));
}

/** Marcar otra vez corrige la marca: gana la última. */
export function guardarMarcaRectificado(nc: string, seccion: SeccionId, marca: MarcaRectificado): void {
  abrir()
    .prepare(
      `INSERT INTO rectificado_marca (nc, seccion, resultado, quien, nombre, en) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (nc, seccion) DO UPDATE SET
         resultado = excluded.resultado, quien = excluded.quien, nombre = excluded.nombre, en = excluded.en`,
    )
    .run(nc, seccion, marca.resultado, marca.quien, marca.nombre, marca.en);
}

/** Deshacer: el rectificado vuelve a estar por revisar. */
export function borrarMarcaRectificado(nc: string, seccion: SeccionId): void {
  abrir().prepare("DELETE FROM rectificado_marca WHERE nc = ? AND seccion = ?").run(nc, seccion);
}

export function leerAvisosVistos(operarioId: string): Set<string> {
  const filas = abrir()
    .prepare("SELECT clave FROM aviso_visto WHERE operario_id = ?")
    .all(operarioId) as Array<{ clave: string }>;
  return new Set(filas.map((f) => f.clave));
}

/** Guarda la máquina de cada tarea que trae el tablero.
 *
 *  Se llama en cada refresco: son unas pocas centenas de filas y un `UPSERT`
 *  por tarea, todo en una transacción. No se borra nada de lo que ya hay — una
 *  OF que sale del tablero (porque se acaba de cerrar) es justo aquella cuyo
 *  bono está a punto de escribirse, así que su máquina tiene que seguir aquí.
 *
 *  Lo que se escribe es lo último que RPS dijo: si a una tarea le cambian el
 *  recurso, el siguiente refresco lo recoge. */
export function guardarMaquinasDeTarea(pares: Iterable<readonly [string, string]>): void {
  const db = getDb();
  const ahora = new Date().toISOString();
  const ins = db.prepare(
    `INSERT INTO tarea_maquina (of_id, maquina, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(of_id) DO UPDATE SET maquina = excluded.maquina, updated_at = excluded.updated_at`,
  );
  db.transaction(() => {
    for (const [ofId, maquina] of pares) {
      if (ofId && maquina) ins.run(ofId, maquina, ahora);
    }
  })();
}

/** La máquina de cada una de estas tareas, para escribir sus bonos.
 *
 *  Lo que no esté cae fuera del mapa y quien lo use decide: hoy `bonosDe` se
 *  queda entonces con la máquina de la sección de la persona, que es lo que
 *  hacía siempre. Un bono sin máquina no se puede escribir, así que nunca se
 *  devuelve vacío para algo conocido. */
export function maquinasDeTareas(ofIds: readonly string[]): Map<string, string> {
  if (ofIds.length === 0) return new Map();
  const db = getDb();
  const marcas = ofIds.map(() => "?").join(",");
  const filas = db
    .prepare(`SELECT of_id, maquina FROM tarea_maquina WHERE of_id IN (${marcas})`)
    .all(...ofIds) as Array<{ of_id: string; maquina: string }>;
  return new Map(filas.map((f) => [f.of_id, f.maquina]));
}
