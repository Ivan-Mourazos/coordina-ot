import sql from "mssql";
import { getPool } from "./db";
import { open } from "node:fs/promises";
import path from "node:path";
import { segmentosEnShare } from "../historial";
import {
  DESDE_SOLICITUDES,
  ROL_RPS,
  comoDocumentoRps,
  componerSolicitudes,
  extensionPorContenido,
  nombreDeRuta,
  type FilaVista,
  type Solicitud,
} from "../solicitudes";
import type { SeccionId } from "../secciones";

// ─── Solicitudes de comerciales: lectura de RPS ──────────────────────────────
// Solo lectura, de la vista TGM_WF_COORDINA de David (14/12/2026: ya no se
// mira ningún workflow). La lógica y qué es cada cosa, en lib/solicitudes.ts.
//
// La vista no trae la oportunidad: sale de la actividad del comercial
// (FACActivitySL.IDOportunity, en todas las de los últimos 180 días), y el
// presupuesto, de la oportunidad. Medido el 14/12/2026: ~0,4 s desde 2025.
//
// Fuera las de oportunidad ganada (EstadoOportunidad 1 = Won; 0 Pending,
// 2 Lost, 3 NotWonLost), terminadas o no. Lo pidió David el 15/12/2026: RPS
// borra instancias y dejaba peticiones sin su respuesta en oportunidades que
// ya eran pedido (ej. 034798). Iván eligió el filtro literal, aunque se lleve
// también las terminadas de esas oportunidades.

/** Un minuto de caché: lo piden a la vez la pestaña y su contador, y lo que se
 *  hace en RPS tiene que verse enseguida. */
const CACHE_MS = 60_000;

let guardado: { hasta: number; filas: Promise<FilaVista[]> } | null = null;

async function consultar(): Promise<FilaVista[]> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input("desde", sql.DateTime, new Date(`${DESDE_SOLICITUDES}T00:00:00`))
    .query<{
      rol: string;
      actividad: string;
      comercial: string | null;
      descripcionActividad: string | null;
      comentarioComercial: string | null;
      fechaCreacion: Date;
      documento1: string | null;
      documento2: string | null;
      actividadTecnico: string | null;
      tecnico: string | null;
      comentarioTecnico: string | null;
      fechaRealizacion: Date | null;
      documentoTecnico: string | null;
      idOportunidad: string | null;
      oportunidad: string | null;
      descripcionOportunidad: string | null;
      presupuesto: string | null;
    }>(`
      SELECT v.Rol AS rol, v.ActividadComercial AS actividad, v.Comercial AS comercial,
             v.DescripcionActividad AS descripcionActividad, v.ComentarioComercial AS comentarioComercial,
             v.FechaCreacion AS fechaCreacion,
             v.Documento1Comercial AS documento1, v.Documento2Comercial AS documento2,
             v.ActividadTecnico AS actividadTecnico, v.Tecnico AS tecnico,
             v.ComentarioTecnico AS comentarioTecnico, v.FechaRealizacion AS fechaRealizacion,
             v.DocumentoSubidoTecnico AS documentoTecnico,
             CONVERT(varchar(36), a.IDOportunity) AS idOportunidad, o.CodOportunity AS oportunidad,
             o.Description AS descripcionOportunidad, o.CodSalesQuote AS presupuesto
        FROM dbo.TGM_WF_COORDINA v
        LEFT JOIN dbo.FACActivitySL a ON a.CodCompany = '001' AND a.CodActivity = v.ActividadComercial
        LEFT JOIN dbo.FACOportunitySL o ON o.IDOportunity = a.IDOportunity
       WHERE v.FechaCreacion >= @desde AND v.ActividadComercial IS NOT NULL
         AND v.EstadoOportunidad <> 1`);
  return r.recordset.map((f) => ({
    ...f,
    actividad: f.actividad.trim(),
    fechaCreacion: f.fechaCreacion.toISOString(),
    fechaRealizacion: f.fechaRealizacion ? f.fechaRealizacion.toISOString() : null,
  }));
}

function filasVista(): Promise<FilaVista[]> {
  if (guardado && guardado.hasta > Date.now()) return guardado.filas;
  const filas = consultar();
  guardado = { hasta: Date.now() + CACHE_MS, filas };
  filas.catch(() => {
    guardado = null;
  });
  return filas;
}

const RAIZ_DOCS =
  process.platform === "win32"
    ? (process.env.RPS_DOCS_DIR_WIN ?? "\\\\192.168.0.128\\RPS")
    : (process.env.RPS_DOCS_DIR ?? "/mnt/rps");

/** De una ruta de RPS a la del disco de este servidor, o null si no cuelga del
 *  share. Mismas defensas que los documentos del pedido. */
export function rutaLocal(guardada: string): string | null {
  const segmentos = segmentosEnShare(comoDocumentoRps(guardada));
  if (!segmentos) return null;
  const ruta = path.join(/*turbopackIgnore: true*/ RAIZ_DOCS, ...segmentos);
  return path.resolve(ruta).startsWith(path.resolve(/*turbopackIgnore: true*/ RAIZ_DOCS)) ? ruta : null;
}

/** El nombre con extensión de cada documento sin ella, por ruta. Para saberla
 *  hay que leer el principio del fichero: se hace una vez y se recuerda. */
const extensiones = new Map<string, string | null>();

const conExtension = (nombre: string) => /\.[a-z0-9]{2,4}$/i.test(nombre);

async function nombreDocumento(guardada: string): Promise<string | null> {
  const nombre = nombreDeRuta(guardada);
  if (conExtension(nombre)) return nombre;
  if (!extensiones.has(guardada)) {
    const ruta = rutaLocal(guardada);
    let ext: string | null = null;
    if (ruta) {
      try {
        const f = await open(/*turbopackIgnore: true*/ ruta, "r");
        try {
          const { buffer, bytesRead } = await f.read(Buffer.alloc(8), 0, 8, 0);
          ext = extensionPorContenido(buffer.subarray(0, bytesRead));
        } finally {
          await f.close();
        }
      } catch {
        ext = null;
      }
    }
    extensiones.set(guardada, ext);
  }
  const ext = extensiones.get(guardada);
  return ext ? `${nombre}.${ext}` : nombre;
}

export async function leerSolicitudes(seccion: SeccionId): Promise<Solicitud[]> {
  const rol = ROL_RPS[seccion];
  if (!rol || process.env.DATASOURCE !== "rps") return [];
  const filas = await filasVista();
  // Solo se abre el fichero de los documentos del técnico sin extensión, y de
  // ocho en ocho: la primera vez pueden ser muchos en el share.
  const nombres = new Map<string, string | null>();
  const pendientes = filas.filter((f) => f.documentoTecnico?.trim());
  for (let i = 0; i < pendientes.length; i += 8) {
    await Promise.all(
      pendientes.slice(i, i + 8).map(async (f) => nombres.set(f.actividad, await nombreDocumento(f.documentoTecnico!))),
    );
  }
  return componerSolicitudes(filas, rol, (actividad) => nombres.get(actividad) ?? null);
}

/** La fila de una actividad del comercial, de la vista y solo si es de OT o
 *  Diseño: el navegador solo manda el código de la actividad. */
async function filaDe(actividad: string): Promise<FilaVista | null> {
  if (process.env.DATASOURCE !== "rps") return null;
  const roles = new Set(Object.values(ROL_RPS));
  return (await filasVista()).find((f) => f.actividad === actividad && roles.has(f.rol)) ?? null;
}

/** La ruta y el nombre del documento del técnico de una solicitud. */
export async function documentoTecnico(actividad: string): Promise<{ guardada: string; archivo: string } | null> {
  const f = await filaDe(actividad);
  const guardada = f?.documentoTecnico?.trim();
  if (!guardada) return null;
  const archivo = await nombreDocumento(guardada);
  return archivo ? { guardada, archivo } : null;
}

/** La ruta de un adjunto del comercial, por actividad y número: el navegador
 *  nunca manda una ruta. */
export async function rutaAdjunto(actividad: string, numero: 1 | 2): Promise<string | null> {
  const f = await filaDe(actividad);
  return (numero === 1 ? f?.documento1 : f?.documento2)?.trim() || null;
}
