import { asuntoCorreoStock, cuerpoCorreoStock, cuerpoCorreoStockHtml } from "../correo-stock";
import { leerStockLona, registrarAvisoLona } from "./stock-lona-db";
import { leerPersona } from "./personas-db";
import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { asuntoCorreo, cuerpoCorreo, cuerpoCorreoHtml, esDePlanteamiento, type DatosCorreo } from "../correo-planteamiento";
import { getDb } from "./estado-db";
import { dirCopias, esperaTras, modoImpresion } from "./impresion-cola";
import { sufijoDe, vaAdjunto } from "../planteamiento";
import { planteamientosDe } from "./planteamiento-pdf";
import { pedidoEsDePvc } from "./pvc-db";
import { correoDeOperario } from "./operarios";

// ─── Cola del correo del planteamiento ───────────────────────────────────────
// Al pasar un pedido de OT, el planteamiento sale por correo desde coordina@
// a Oficina Técnica y Producción (spec 2026-10-14), en vez del que cada uno
// mandaba a mano. Se encola por lo mismo que la impresión: Microsoft puede no
// responder, y pasar el pedido no puede depender de eso.
//
// Todo se CONGELA al encolar —los PDF copiados, el asunto, el cuerpo y a quién
// va—: un reintento manda exactamente el mismo correo, aunque RPS ya se haya
// llevado el fichero o alguien haya cambiado el modo entretanto.

export type ModoCorreo = "off" | "ensayo" | "activo";

/** Apagado salvo que se pida: un correo a Producción por error es ruido para
 *  toda la fábrica. `ensayo` solo le llega a Iván. */
export function modoCorreo(): ModoCorreo {
  const v = process.env.CORREO_PLANTEAMIENTO;
  return v === "activo" || v === "ensayo" ? v : "off";
}

const lista = (v: string | undefined, porDefecto: string[]) =>
  v ? v.split(",").map((s) => s.trim()).filter(Boolean) : porDefecto;

export function destinatariosCorreo(modo: ModoCorreo): string[] {
  if (modo === "activo") return lista(process.env.CORREO_PARA, ["of.tecnica@toldosgomez.com", "produccion@toldosgomez.com"]);
  if (modo === "ensayo") return lista(process.env.CORREO_ENSAYO_PARA, ["ivan.sanchez@toldosgomez.com"]);
  return [];
}

/** El ensayo solo le llega a Iván. En activo, cada autor recibe una copia,
 *  salvo que ya vaya en «para» o lo hayamos contado por otra OF del pedido. */
export function copiasCorreo(modo: ModoCorreo, autores: readonly (string | null | undefined)[], para = destinatariosCorreo(modo)): string[] {
  if (modo !== "activo") return [];
  const vistos = new Set(para.map((c) => c.trim().toLowerCase()));
  const cc: string[] = [];
  for (const autor of autores) {
    const correo = correoDeOperario(autor);
    if (!correo || vistos.has(correo.toLowerCase())) continue;
    vistos.add(correo.toLowerCase());
    cc.push(correo);
  }
  return cc;
}

export type EstadoCorreo = "pendiente" | "enviado" | "sin_planteamiento" | "descartado";

export interface FilaCorreo {
  id: number;
  pedidoId: string;
  ficheros: string[];
  para: string[];
  cc: string[];
  asunto: string | null;
  adjuntosFaltantes?: string[];
  estado: EstadoCorreo;
  intentos: number;
  error: string | null;
  modo: ModoCorreo | null;
  pasadoPor: string | null;
  creadoAt: string;
  enviadoAt: string | null;
}

interface FicheroCopiado {
  nombre: string;
  copia: string;
}

interface FilaDb {
  id: number; pedido_id: string; ficheros: string; adjuntos_faltantes: string; para: string; cc: string; autores: string; asunto: string | null; cuerpo: string | null; cuerpo_html: string | null;
  estado: EstadoCorreo; intentos: number; error: string | null; modo: ModoCorreo | null;
  pasado_por: string | null; creado_at: string; enviado_at: string | null;
}

const parsear = <T>(json: string, porDefecto: T): T => {
  try { return JSON.parse(json) as T; } catch { return porDefecto; }
};

function adjuntosFaltantes(r: FilaDb): string[] {
  const guardados = parsear<string[]>(r.adjuntos_faltantes, []);
  if (guardados.length || !r.error?.startsWith("No he podido copiar:")) return guardados;
  // Las filas antiguas guardaban el nombre solo en el mensaje de copia.
  return [...new Set((r.error.match(/[A-Z0-9.]+-\d{1,3}\.pdf/gi) ?? []).filter((n) => sufijoDe(n, r.pedido_id)))];
}

const aFila = (r: FilaDb): FilaCorreo => ({
  id: r.id,
  pedidoId: r.pedido_id,
  ficheros: parsear<FicheroCopiado[]>(r.ficheros, []).map((f) => f.nombre),
  para: parsear<string[]>(r.para, []),
  cc: parsear<string[]>(r.cc, []),
  asunto: r.asunto,
  adjuntosFaltantes: adjuntosFaltantes(r),
  estado: r.estado,
  intentos: r.intentos,
  error: r.error,
  modo: r.modo,
  pasadoPor: r.pasado_por,
  creadoAt: r.creado_at,
  enviadoAt: r.enviado_at,
});

/** Copia cada PDF con un nombre único. Los que no se dejan copiar (RPS ya los
 *  movió, la red falla) se quedan fuera y se devuelven aparte para anotarlos:
 *  un fichero malo no puede tumbar el correo de los demás. */
function copiar(ficheros: Array<{ nombre: string; ruta: string }>): { copiados: FicheroCopiado[]; fallos: string[] } {
  if (ficheros.length) mkdirSync(dirCopias(), { recursive: true });
  const copiados: FicheroCopiado[] = [];
  const fallos: string[] = [];
  for (const f of ficheros) {
    const copia = path.join(dirCopias(), `correo-${randomUUID()}-${f.nombre}`);
    try {
      copyFileSync(f.ruta, copia);
      copiados.push({ nombre: f.nombre, copia });
    } catch {
      fallos.push(f.nombre);
    }
  }
  return { copiados, fallos };
}

const insertar = (
  pedido: string, ficheros: FicheroCopiado[], para: string[], cc: string[], autores: string[], asunto: string | null, cuerpo: string | null,
  html: string | null, estado: EstadoCorreo, error: string | null, modo: ModoCorreo, operarioId: string, ts: string, tipo: "stock" | "planteamiento" = "planteamiento",
  faltantes: string[] = [],
) =>
  getDb()
    .prepare(
      `INSERT INTO planteamiento_correo (pedido_id, ficheros, para, cc, autores, asunto, cuerpo, cuerpo_html, estado, error, modo, pasado_por, creado_at, proximo_at, tipo, adjuntos_faltantes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(pedido, JSON.stringify(ficheros), JSON.stringify(para), JSON.stringify(cc), JSON.stringify(autores), asunto, cuerpo, html, estado,
      error?.slice(0, 500) ?? null, modo, operarioId, ts, estado === "pendiente" ? ts : null, tipo, JSON.stringify(faltantes));

/** Dónde se imprimen los planteamientos, para decirlo en el correo. null si la
 *  impresión está apagada: entonces no se puede decir «impreso». */
function dondeSeImprime(): string | null {
  const m = modoImpresion();
  return m === "activo" ? "Producción" : m === "ensayo" ? "la impresora de OT (prueba)" : null;
}

const textosDe = (ficheros: readonly { texto?: string }[]) => ficheros.flatMap((f) => (f.texto ? [f.texto] : []));

/** Encola el correo del pase. Nunca lanza por un PDF que no se deja copiar.
 *
 *  La norma de la casa (Iván, 14/10/2026): siempre hay correo; los PDF de PVC
 *  (-10 en adelante) van ADJUNTOS y los de toldos y acrílico solo se imprimen,
 *  así que de esos el correo solo avisa. Sin ningún planteamiento no hay
 *  correo: no habría nada que contar. */
export async function prepararCorreo(
  datos: DatosCorreo,
  operarioId: string,
  ahora = new Date(),
  buscar: typeof planteamientosDe = planteamientosDe,
  /** Lo elegido a mano al pasar: qué va adjunto y qué se imprime. Lo que no
   *  venga, por la norma. `imprimir` vacío = no se imprime nada (y entonces el
   *  correo no puede decir «impreso»). */
  eleccion: { adjuntar?: ReadonlySet<string>; imprimir?: ReadonlySet<string> } = {},
  esDePvc: (pedido: string, pdfs: readonly string[]) => Promise<boolean> = pedidoEsDePvc,
): Promise<{ encolado: boolean; aviso: string | null }> {
  const modo = modoCorreo();
  const ts = ahora.toISOString();
  const para = destinatariosCorreo(modo);
  const autores = [...new Set(datos.autoresPedido ?? datos.ofs.flatMap((of) => of.autorId ? [of.autorId] : []))];
  const cc = copiasCorreo(modo, autores, para);
  const { ficheros, aviso, ilegibles } = await buscar(datos.pedido);
  if (ficheros.length === 0) {
    insertar(datos.pedido, [], para, cc, autores, null, null, null, ilegibles?.length ? "descartado" : "sin_planteamiento", aviso, modo, operarioId, ts);
    return { encolado: false, aviso };
  }
  // Un pedido de PVC adjunta todo, se llame como se llame el PDF (esPedidoDePvc).
  const pvc = eleccion.adjuntar ? false : await esDePvc(datos.pedido, textosDe(ficheros));
  const adjunta = (n: string) => (eleccion.adjuntar ? eleccion.adjuntar.has(n) : vaAdjunto(n, datos.pedido, pvc));
  const imprime = (n: string) => (eleccion.imprimir ? eleccion.imprimir.has(n) : true);
  const paraAdjuntar = ficheros.filter((f) => adjunta(f.nombre));
  // Los adjuntos también se imprimen, pero el correo los cuenta como adjuntos.
  const soloImpresos = ficheros.filter((f) => !adjunta(f.nombre) && imprime(f.nombre));
  const { copiados, fallos } = copiar(paraAdjuntar);
  const error = fallos.length ? `No he podido copiar: ${fallos.join(", ")}` : null;
  const descartado = paraAdjuntar.length > 0 && copiados.length === 0;
  const listas = {
    adjuntos: descartado ? fallos : copiados.map((c) => c.nombre),
    impresos: soloImpresos.filter((f) => f.todoA4).map((f) => f.nombre),
    aMano: soloImpresos.filter((f) => !f.todoA4).map((f) => f.nombre),
    dondeImprime: dondeSeImprime(),
  };
  insertar(datos.pedido, copiados, para, cc, autores, asuntoCorreo(datos, esDePlanteamiento(listas)), cuerpoCorreo(datos, listas),
    cuerpoCorreoHtml(datos, listas), descartado ? "descartado" : "pendiente", error, modo, operarioId, ts, "planteamiento", fallos);
  return { encolado: !descartado, aviso: descartado ? error : aviso };
}

export function destinatariosStock(modo: ModoCorreo) {
  return modo === "activo" ? lista(process.env.CORREO_STOCK_PARA, ["compras@toldosgomez.com", "almacen@toldosgomez.com"]) : destinatariosCorreo(modo);
}

export function prepararCorreoStock(pedido: string, operarioId: string, ofs: readonly string[], reenviar = false, ahora = new Date()) {
  const modo = modoCorreo();
  if (modo === "off") return { encolado: false, aviso: null };
  const para = destinatariosStock(modo);
  const cc = modo === "activo" ? destinatariosCorreo(modo).filter((c, i, todos) =>
    !para.some(p => p.toLowerCase() === c.toLowerCase()) && todos.findIndex(p => p.toLowerCase() === c.toLowerCase()) === i) : [];
  cc.push(...copiasCorreo(modo, [operarioId], [...para, ...cc]));
  const ts = ahora.toISOString();
  return getDb().transaction(() => {
    const comprobaciones = leerStockLona(pedido, ofs);
    const hayNuevas = comprobaciones.some(s => s.faltas.some(f => !f.yaAvisado));
    let encolado = false;
    for (const s of comprobaciones) {
      const nombre = s.consultadoPor && (leerPersona(s.consultadoPor)?.nombre ?? s.consultadoPor);
      for (const falta of s.faltas) {
        if (falta.yaAvisado && (hayNuevas || !reenviar)) continue;
        const datos = { ...s, faltas: [falta] };
        insertar(pedido, [], para, cc, [], asuntoCorreoStock(pedido, s.cliente), cuerpoCorreoStock(datos, nombre || "—"),
          cuerpoCorreoStockHtml(datos, nombre || "—"), "pendiente", null, modo, operarioId, ts, "stock");
        registrarAvisoLona(pedido, s.entrega, falta, operarioId, ts);
        encolado = true;
      }
    }
    return { encolado, aviso: null };
  }).immediate();
}

export function leerCorreosDe(pedidoId: string, completo = false): FilaCorreo[] {
  return (getDb()
    .prepare(`SELECT * FROM planteamiento_correo WHERE tipo = 'planteamiento' AND pedido_id = ? ORDER BY id DESC ${completo ? "" : "LIMIT 20"}`)
    .all(pedidoId) as FilaDb[]).map(aFila);
}

export interface CorreoPendiente {
  id: number;
  pedidoId: string;
  ficheros: FicheroCopiado[];
  para: string[];
  cc: string[];
  asunto: string;
  cuerpo: string;
  /** null en las filas de antes del HTML: esas salen en texto. */
  html: string | null;
  intentos: number;
}

export function correosParaEnviar(ahora: Date): CorreoPendiente[] {
  return (getDb()
    .prepare("SELECT * FROM planteamiento_correo WHERE estado = 'pendiente' AND proximo_at <= ? ORDER BY id LIMIT 20")
    .all(ahora.toISOString()) as FilaDb[]).map((r) => ({
    id: r.id,
    pedidoId: r.pedido_id,
    ficheros: parsear<FicheroCopiado[]>(r.ficheros, []),
    para: parsear<string[]>(r.para, []),
    cc: parsear<string[]>(r.cc, []),
    asunto: r.asunto ?? `Planteamiento ${r.pedido_id}`,
    cuerpo: r.cuerpo ?? "",
    html: r.cuerpo_html,
    intentos: r.intentos,
  }));
}

const borrarCopias = (ficheros: FicheroCopiado[]) => {
  for (const f of ficheros) {
    try { rmSync(f.copia, { force: true }); }
    catch (e) { console.warn(`[correo] no pude borrar la copia ${f.copia}:`, (e as Error).message); }
  }
};

export function marcarCorreoEnviado(id: number, ahora: Date): void {
  const fila = getDb().prepare("SELECT * FROM planteamiento_correo WHERE id = ?").get(id) as FilaDb | undefined;
  if (!fila) return;
  getDb()
    .prepare("UPDATE planteamiento_correo SET estado = 'enviado', enviado_at = ?, error = NULL, adjuntos_faltantes = ? WHERE id = ?")
    .run(ahora.toISOString(), JSON.stringify(adjuntosFaltantes(fila)), id);
  // Ya salió: borrar las copias es limpieza y no puede tocar el estado.
  borrarCopias(parsear<FicheroCopiado[]>(fila.ficheros, []));
}

/** Lo que no se arregla reintentando (permisos, secreto caducado, copia
 *  perdida, demasiado grande): se para y se dice. */
export function descartarCorreo(id: number, error: string): void {
  getDb()
    .prepare("UPDATE planteamiento_correo SET estado = 'descartado', error = ? WHERE id = ?")
    .run(error.slice(0, 500), id);
}

export function marcarFalloCorreo(id: number, intentosAntes: number, error: string, ahora: Date): void {
  const intentos = intentosAntes + 1;
  getDb()
    .prepare("UPDATE planteamiento_correo SET intentos = ?, error = ?, proximo_at = ? WHERE id = ?")
    .run(intentos, error.slice(0, 500), new Date(ahora.getTime() + esperaTras(intentos)).toISOString(), id);
}

type ResultadoReenvio = { encolado: true; aviso: string | null } | { encolado: false; error: string; status: 404 | 409 | 422 };

/** Repite lo guardado, con los destinatarios que correspondan hoy. */
export async function reenviarUltimo(
  pedidoId: string,
  operarioId: string,
  ahora = new Date(),
  buscar: typeof planteamientosDe = planteamientosDe,
): Promise<ResultadoReenvio> {
  const db = getDb();
  const pendiente = db.prepare("SELECT 1 FROM planteamiento_correo WHERE tipo = 'planteamiento' AND pedido_id = ? AND estado = 'pendiente'");
  const conflicto = { encolado: false, error: "Ya hay un correo de este pedido en cola.", status: 409 } as const;
  if (pendiente.get(pedidoId)) return conflicto;
  const fila = db
    .prepare(`SELECT * FROM planteamiento_correo WHERE tipo = 'planteamiento' AND pedido_id = ?
      AND estado IN ('enviado', 'descartado') AND (asunto IS NOT NULL OR error LIKE 'No he podido copiar:%')
      ORDER BY id DESC LIMIT 1`)
    .get(pedidoId) as FilaDb | undefined;
  if (!fila) return { encolado: false, error: "No hay correo que reenviar", status: 404 };
  const antes = parsear<FicheroCopiado[]>(fila.ficheros, []);
  const faltaban = adjuntosFaltantes(fila);
  const descartadoAlCopiar = fila.estado === "descartado" && antes.length === 0 && faltaban.length > 0;
  // Si nunca se llegó a mandar por falta de copias, repetir la selección que falló.
  const nombres = descartadoAlCopiar ? faltaban : antes.map((f) => f.nombre);
  const sinAdjuntos = { encolado: false, error: "No se encuentra ningún PDF del correo original. Revisa el planteamiento.", status: 422 } as const;
  if (!fila.asunto && !nombres.length) return sinAdjuntos;
  const vivas = antes.filter((f) => existsSync(f.copia)).map((f) => ({ nombre: f.nombre, ruta: f.copia }));
  const { copiados } = copiar(vivas);
  try {
    const porRecuperar = nombres.filter((n) => !copiados.some((f) => f.nombre === n));
    if (porRecuperar.length) {
      const { ficheros } = await buscar(pedidoId);
      const origen = porRecuperar.flatMap((nombre) => {
        const sufijo = sufijoDe(nombre, pedidoId);
        const f = ficheros.find((f) => nombre.toLowerCase() === f.nombre.toLowerCase())
          ?? (sufijo && ficheros.find((f) => sufijoDe(f.nombre, pedidoId) === sufijo));
        return f ? [{ nombre, ruta: f.ruta }] : [];
      });
      copiados.push(...copiar(origen).copiados);
    }
    const resultado = db.transaction((): ResultadoReenvio => {
      if (pendiente.get(pedidoId)) return conflicto;
      if (nombres.length && !copiados.length) return sinAdjuntos;
      const modo = modoCorreo();
      if (modo === "off") return { encolado: false, error: "El correo está apagado", status: 409 };
      const para = destinatariosCorreo(modo);
      const autores = parsear<string[]>(fila.autores, []);
      const porNombre = new Map(copiados.map((f) => [f.nombre, f]));
      const adjuntos = nombres.flatMap((n) => porNombre.get(n) ?? []);
      const faltantes = [...(descartadoAlCopiar ? [] : faltaban), ...nombres.filter((n) => !porNombre.has(n))];
      const aviso = faltantes.length ? `Faltan PDF del correo original: ${faltantes.join(", ")}.` : null;
      // Antes se descartaba sin guardar asunto ni cuerpo. Solo quedan el pedido y los PDF.
      const asunto = fila.asunto ?? asuntoCorreo({ pedido: pedidoId, cliente: "" }, true);
      const cuerpo = fila.cuerpo ?? `Adjuntamos el planteamiento del pedido ${pedidoId}.`;
      insertar(pedidoId, adjuntos, para, copiasCorreo(modo, autores, para), autores, asunto, cuerpo, fila.cuerpo_html,
        "pendiente", null, modo, operarioId, ahora.toISOString(), "planteamiento", faltantes);
      return { encolado: true, aviso };
    }).immediate();
    if (!resultado.encolado) borrarCopias(copiados);
    return resultado;
  } catch (e) {
    borrarCopias(copiados);
    throw e;
  }
}
