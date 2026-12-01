// Solo tipos del servidor: este módulo lo importan componentes de cliente y
// no puede arrastrar código de servidor (SQLite, fs) al bundle.
import type { FilaImpresion, ModoImpresion } from "./server/impresion-cola";
import type { FilaCorreo, ModoCorreo } from "./server/correo-cola";
import type { AvisoLona, FaltaLona } from "./server/stock-lona-db";
import type { PaginaPdf, ParteImpresion } from "./planteamiento";
import { sufijoDe } from "./planteamiento";

// ─── Lo que la pantalla dice del planteamiento ───────────────────────────────
// Funciones puras para que el diálogo de pasar y la ficha del Historial digan
// siempre lo mismo, y se puedan probar sin montar componentes.

export interface VistaPlanteamiento {
  stockLona?: {
    faltas: (FaltaLona & { entrega: number; yaAvisado: AvisoLona | null })[];
  } | null;
  ofsLonaSinComprobar?: string[];
  modo: ModoImpresion;
  /** `adjunto`: va en el correo (PVC); si no, solo se imprime y el correo
   *  avisa. Opcional: un servidor de antes no lo manda. */
  /** `partes`: el reparto por tamaño de página (04/11/2026). Opcional: un
   *  servidor de antes no lo manda, y entonces se lee `todoA4` como siempre. */
  ficheros: { nombre: string; paginas: number; todoA4: boolean; adjunto?: boolean; partes?: ParteImpresion[]; tamanos?: PaginaPdf[] }[];
  /** Si la impresora de OT imprime sola (tiene código de departamento). */
  puedeOt?: boolean;
  aviso: string | null;
  impresiones: FilaImpresion[];
  /** El correo del planteamiento (spec 2026-10-14). Opcional: un servidor de
   *  antes no lo manda, y entonces la pantalla simplemente no lo cuenta. */
  correo?: {
    modo: ModoCorreo;
    /** Opcional para seguir leyendo respuestas de servidores anteriores. */
    cc?: string[];
    para?: string[];
    envios: FilaCorreo[];
    /** El permiso de Coordina para mandar correos caduca pronto (o caducó):
     *  su fecha y los días que quedan. Ver `avisoCaducidadSecreto`. */
    caducaSecreto?: { fecha: string; dias: number } | null;
  };
}

const pags = (n: number) => `${n} ${n === 1 ? "pág." : "págs."}`;

export function textoAntesDePasar(d: VistaPlanteamiento): string | null {
  if (d.modo === "off") return null;
  if (d.ficheros.length === 0) {
    return `${d.aviso ?? "No encuentro el planteamiento en Planteamientos"}: se pasará sin imprimir`;
  }
  // Con las medidas de cada página, qué sale en cada impresora lo enseña el
  // resumen de debajo (RepartoImpresion); aquí, solo el encabezado.
  if (d.ficheros.some((f) => (f.tamanos?.length ?? 0) > 0)) return `Planteamiento encontrado: ${d.ficheros.length === 1 ? "1 PDF" : `${d.ficheros.length} PDF`}. Se imprime así:`;
  const manual = d.ficheros.find((f) => !f.todoA4);
  if (manual) return `${manual.nombre} lleva una página que no es A4: al pasar se abrirá el cuadro de imprimir`;
  const donde = d.modo === "ensayo" ? "la impresora de OT (ensayo)" : "Producción";
  return `Se imprimirá en ${donde}: ${d.ficheros.map((f) => `${f.nombre} (${pags(f.paginas)})`).join(", ")}`;
}

/** «13/10 a las 13:05», en hora de Madrid. */
export function cuando(iso: string, separador = " a las "): string {
  const d = new Date(iso);
  const dia = d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", timeZone: "Europe/Madrid" });
  const hora = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
  return `${dia}${separador}${hora}`;
}

/** « (A5, pág. 2)»: qué parte del PDF es, si es una parte. */
function detalleParte(f: FilaImpresion): string {
  if (!f.paginasSel && (!f.papel || f.papel === "A4")) return "";
  const papel = f.papel ?? "otro tamaño";
  if (!f.paginasSel) return ` (${papel})`;
  return ` (${papel}, ${f.paginasSel.includes(",") ? "págs." : "pág."} ${f.paginasSel})`;
}

export function textoImpresion(f: FilaImpresion): string {
  switch (f.estado) {
    case "enviado": {
      // Se decide por el modo con el que salió y el destino de la parte,
      // guardados en la cola: deducirlo de la IP se rompería en cuanto
      // cambiase la impresora de ensayo.
      const donde = f.modo === "ensayo" ? "la impresora de OT (ensayo)" : f.destino === "ot" ? "la impresora de OT" : "Producción";
      return `Impreso en ${donde} el ${cuando(f.enviadoAt ?? f.creadoAt)} · ${f.fichero}${detalleParte(f)}`;
    }
    case "pendiente":
      return f.error
        ? `Pendiente de imprimir: ${f.error} (${f.intentos} ${f.intentos === 1 ? "intento" : "intentos"})`
        : "Pendiente de imprimir";
    case "manual":
      return f.papel !== undefined && f.paginasSel !== undefined && (f.papel || f.paginasSel)
        ? `Para imprimir a mano: ${f.fichero}${detalleParte(f)}`
        : `Impresión a mano: ${f.fichero} lleva páginas que no son A4`;
    case "sin_planteamiento":
      return "Se pasó sin planteamiento en Planteamientos";
    case "descartado":
      // Con el motivo: «descartado» a secas no dice qué hacer.
      return `No se imprimió ${f.fichero ?? ""}${f.error ? `: ${f.error}` : ""}`;
  }
}

/** La línea del correo en el diálogo de pasar. Sin planteamiento no dice nada:
 *  ya lo avisa la línea de la impresión, y sin PDF no se manda correo. */
export function textoCorreoAntesDePasar(d: VistaPlanteamiento): string | null {
  if (!d.correo || d.correo.modo === "off" || d.ficheros.length === 0) return null;
  const a = d.correo.modo === "ensayo" ? "solo a ti (prueba)" : "a Oficina Técnica y Producción";
  const copia = d.correo.modo === "activo" ? textoCopias(d.correo.cc) : "";
  // La norma: los de PVC van adjuntos; de los de toldos el correo solo avisa.
  const adjuntos = d.ficheros.filter((f) => f.adjunto).map((f) => f.nombre);
  return adjuntos.length
    ? `Se mandará el correo ${a} con ${adjuntos.join(", ")} adjunto${adjuntos.length === 1 ? "" : "s"}${copia}`
    : `Se mandará el correo ${a} avisando de que está impreso${copia}`;
}

function textoCopias(cc: readonly string[] = []): string {
  return cc.length ? `, con copia ${cc.length === 1 ? "al autor" : "a los autores"} (${cc.join(", ")})` : "";
}

/** El aviso de que el permiso de mandar correos caduca, en el diálogo de pasar
 *  y cada vez (Iván, 14/10/2026), para que se renueve a tiempo. */
export function textoCaducidadSecreto(d: VistaPlanteamiento): string | null {
  const c = d.correo?.caducaSecreto;
  if (!c || !d.correo || d.correo.modo === "off") return null;
  const [anio, mes, dia] = c.fecha.split("-");
  const fecha = `${dia}/${mes}/${anio}`;
  if (c.dias <= 0) {
    return `El permiso de Coordina para mandar correos caducó el ${fecha}: el correo NO va a salir. Avisa a Iván para que IT lo renueve.`;
  }
  const cuando = c.dias === 1 ? "mañana" : `en ${c.dias} días`;
  return `Ojo: el permiso de Coordina para mandar correos caduca el ${fecha} (${cuando}). Avisa a Iván para que IT lo renueve, o el correo dejará de salir.`;
}

export function textoCorreo(f: FilaCorreo): string {
  switch (f.estado) {
    case "enviado":
      return `Correo enviado el ${cuando(f.enviadoAt ?? f.creadoAt)} a ${f.para.join(", ")}${f.modo === "ensayo" ? " (prueba)" : textoCopias(f.cc)}`;
    case "pendiente":
      return f.error
        ? `Correo pendiente: ${f.error} (${f.intentos} ${f.intentos === 1 ? "intento" : "intentos"})`
        : "Correo pendiente";
    case "sin_planteamiento":
      return "Sin correo: no había planteamiento";
    case "descartado":
      return `Correo no enviado: ${f.error ?? "motivo desconocido"}`;
  }
}

/** ¿Este pedido ya se pasó a Producción alguna vez? Se sabe porque hay rastro de
 *  una impresión o de un correo suyos. Pasa cuando se recupera del Historial
 *  para volver a plantearlo: entonces, al pasarlo otra vez, se PREGUNTA si
 *  imprimir y mandar el correo de nuevo (Iván, 14/10/2026). La primera vez no
 *  se pregunta: la norma es hacer las dos cosas siempre. */
export function yaSePasoAntes(d: VistaPlanteamiento): boolean {
  return d.impresiones.length > 0 || (d.correo?.envios.length ?? 0) > 0;
}

const paginasEnviadas = (f: FilaImpresion): number[] =>
  f.paginasSel ? f.paginasSel.split(",").map(Number) : Array.from({ length: f.paginas ?? 0 }, (_, i) => i + 1);

/** Un PDF cuenta si, en un mismo envío, todas sus partes salieron en activo
 * y cubren el PDF entero. No se juntan páginas de reimpresiones distintas. */
export function impresosAntes(d: VistaPlanteamiento): Map<string, FilaImpresion> {
  const porFichero = new Map<string, Map<string, FilaImpresion[]>>();
  for (const f of d.impresiones) {
    if (!f.fichero) continue;
    const envios = porFichero.get(f.fichero) ?? new Map<string, FilaImpresion[]>();
    porFichero.set(f.fichero, envios);
    const envio = envios.get(f.creadoAt) ?? [];
    envio.push(f);
    envios.set(f.creadoAt, envio);
  }
  const impresos = new Map<string, FilaImpresion>();
  for (const { nombre, paginas } of d.ficheros) {
    for (const envio of porFichero.get(nombre)?.values() ?? []) {
      if (!envio.every((f) => f.estado === "enviado" && f.modo === "activo")) continue;
      if (envio.some((f) => !f.paginasSel && f.paginas !== paginas)) continue;
      const cubiertas = new Set(envio.flatMap(paginasEnviadas));
      if (paginas > 0 && cubiertas.size === paginas && [...cubiertas].every((n) => Number.isInteger(n) && n >= 1 && n <= paginas)) {
        impresos.set(nombre, envio[0]);
        break;
      }
    }
  }
  return impresos;
}

export interface LineaEnvio {
  texto: string;
  tono: "ok" | "aviso" | "fallo";
  detalle?: string;
  title?: string;
}

type DestinoImpresion = "produccion" | "ot" | "ensayo";
const destinoImpresion = (f: FilaImpresion, modo: ModoImpresion): DestinoImpresion =>
  (f.modo ?? modo) === "ensayo" ? "ensayo" : f.destino === "ot" ? "ot" : "produccion";
const nombresImpresion = { produccion: "Producción", ot: "OT", ensayo: "OT (prueba)" };

function causaImpresion(error: string | null): string {
  if (/departamento|abortó|canceló|papel/i.test(error ?? "")) return "¿papel o código de departamento?";
  if (/copia|leer el pdf|copiar el pdf/i.test(error ?? "")) return "revisa el PDF";
  return "revisa la impresora";
}

function resumenImpresion(filas: FilaImpresion[], modo: ModoImpresion): LineaEnvio {
  const destinos = (estado: FilaImpresion["estado"]) => [...new Set(
    filas.filter((f) => f.estado === estado).map((f) => destinoImpresion(f, f.estado === "pendiente" ? modo : "activo")),
  )].sort((a, b) => ["produccion", "ot", "ensayo"].indexOf(a) - ["produccion", "ot", "ensayo"].indexOf(b));
  const fallos = filas.filter((f) => f.estado === "descartado");
  const cola = destinos("pendiente");
  const fallidos = destinos("descartado");
  const enviados = destinos("enviado").filter((d) => !cola.includes(d) && !fallidos.includes(d));
  const textos: LineaEnvio[] = fallidos.map((d) => {
    const fallosDestino = fallos.filter((f) => destinoImpresion(f, "activo") === d);
    const preparacion = fallosDestino.every((f) => /copia|leer el pdf|copiar el pdf/i.test(f.error ?? ""));
    const destinoConfirmado = fallosDestino.some((f) => f.modo === "activo" || f.modo === "ensayo");
    const texto = preparacion ? "No se pudo preparar la impresión"
      : destinoConfirmado ? `${nombresImpresion[d]} no lo imprimió` : "La impresora no lo imprimió";
    return { tono: "fallo", texto, detalle: [...new Set(fallosDestino.map((f) => causaImpresion(f.error)))].join(" · ") };
  });
  if (cola.length) {
    const en = cola.map((d) => nombresImpresion[d]).join(" y en ");
    const errores = filas.filter((f) => f.estado === "pendiente" && f.error);
    textos.push({ tono: "aviso", texto: errores.length ? `Impresión en cola en ${en}…` : `Imprimiéndose en ${en}…`,
      detalle: errores.length ? [...new Set(errores.map((f) => causaImpresion(f.error)))].join(" · ") : undefined });
  }
  if (filas.some((f) => f.estado === "manual")) textos.push({ tono: "aviso", texto: "Para imprimir a mano" });
  if (enviados.length) textos.push({ tono: "ok", texto: `Impreso en ${enviados.map((d) => nombresImpresion[d]).join(" y en ")}` });
  if (!textos.length) return { tono: "aviso", texto: "Se pasó sin imprimir", detalle: filas[0]?.error ?? undefined };
  const [principal, ...resto] = textos;
  return { ...principal, detalle: [principal.detalle, ...resto.flatMap((l) => [l.texto, l.detalle])].filter(Boolean).join(" · ") || undefined };
}

export function destinatarioBreve(modo: ModoCorreo | null, para?: readonly string[]): string {
  if (modo === "ensayo") return para && para.length !== 1 ? "a los destinatarios de prueba" : "solo a ti (prueba)";
  const nombres = new Set(para?.map((p) => p.toLowerCase()));
  if (!para || (nombres.size === 2 && nombres.has("of.tecnica@toldosgomez.com") && nombres.has("produccion@toldosgomez.com"))) return "a OT y Producción";
  if (nombres.size === 1 && nombres.has("of.tecnica@toldosgomez.com")) return "a OT";
  if (nombres.size === 1 && nombres.has("produccion@toldosgomez.com")) return "a Producción";
  return "a los destinatarios configurados";
}

const faltaPdf = (f: FilaCorreo) => {
  const faltan = f.adjuntosFaltantes ?? [];
  return faltan.length ? `${faltan.length === 1 ? "falta el" : "faltan"} ${faltan.map((n) => sufijoDe(n, f.pedidoId) ?? n).join(", ")}` : undefined;
};

function resumenCorreo(f: FilaCorreo): LineaEnvio {
  const title = [...f.para, ...f.cc].join(", ");
  const detalle = faltaPdf(f);
  const formato = f.ficheros.length ? ", con el PDF" : /^Impreso\b/i.test(f.asunto ?? "") ? ", aviso de impreso" : "";
  switch (f.estado) {
    case "enviado":
      if (detalle) return { tono: "aviso", texto: f.adjuntosFaltantes?.length === 1 ? "Correo enviado sin un PDF" : "Correo enviado sin todos los PDF", detalle, title };
      return { tono: "ok", texto: f.modo === "ensayo" && f.para.length === 1
        ? "Correo de prueba, solo a ti" : `Correo ${destinatarioBreve(f.modo, f.para)}${formato}`, title };
    case "pendiente":
      return { tono: "aviso", texto: "Correo en cola…", detalle: [f.error && !detalle ? "se volverá a intentar" : null, detalle].filter(Boolean).join(" · ") || undefined, title };
    case "descartado":
      return { tono: "fallo", texto: "Correo no enviado", detalle: detalle ?? (/PDF/i.test(f.error ?? "") ? "revisa el PDF" : "revisa el envío"), title };
    case "sin_planteamiento":
      return { tono: "aviso", texto: "Se pasó sin correo", detalle: f.error ?? undefined };
  }
}

export const correoReenviable = (f: FilaCorreo): boolean =>
  (f.estado === "enviado" || f.estado === "descartado") &&
  (!!f.asunto || !!f.error?.startsWith("No he podido copiar:"));

export function textoReenvio(f: FilaCorreo, modo: ModoCorreo, para?: string[]): string {
  const adjunto = f.ficheros.length || f.adjuntosFaltantes?.length ? ", con el PDF" : "";
  return `${f.asunto ? "Mismo correo" : "Correo de planteamiento"}${adjunto}, ${destinatarioBreve(modo, para)}.`;
}

function mismoPdf(a: string, b: string, pedido: string): boolean {
  return a.toLowerCase() === b.toLowerCase() || (!!sufijoDe(a, pedido) && sufijoDe(a, pedido) === sufijoDe(b, pedido));
}

function impresionResuelta(fallo: FilaImpresion, filas: FilaImpresion[]): boolean {
  const reparaciones = filas.filter((f) => f.id > fallo.id && f.estado === "enviado" && f.modo === (fallo.modo === "ensayo" ? "ensayo" : "activo") &&
    f.fichero && fallo.fichero && mismoPdf(f.fichero, fallo.fichero, f.pedidoId) &&
    (!fallo.destino || destinoImpresion(f, "activo") === destinoImpresion(fallo, "activo")));
  const paginas = paginasEnviadas(fallo);
  if (!paginas.length) return reparaciones.some((f) => !f.paginasSel);
  const cubiertas = new Set(reparaciones.flatMap(paginasEnviadas));
  return paginas.every((n) => cubiertas.has(n));
}

function correoResuelto(fallo: FilaCorreo, filas: FilaCorreo[]): boolean {
  const pdfs = [...fallo.ficheros, ...(fallo.adjuntosFaltantes ?? [])];
  return filas.some((f) => f.id > fallo.id && f.estado === "enviado" && (fallo.modo !== "activo" || f.modo === "activo") &&
    (pdfs.length ? pdfs.every((n) => f.ficheros.some((pdf) => mismoPdf(n, pdf, f.pedidoId))) : f.asunto === fallo.asunto));
}

export function resumenEnvios(d: VistaPlanteamiento) {
  const correos = d.correo?.envios ?? [];
  const ultimaImpresion = d.impresiones.find((f) => f.estado !== "sin_planteamiento");
  const ultimoCorreo = correos.find((f) => f.estado !== "sin_planteamiento");
  const impresionesVisibles = d.impresiones.filter((f) => (ultimaImpresion && f.creadoAt === ultimaImpresion.creadoAt) ||
    f.estado === "pendiente" || (f.estado === "descartado" && !impresionResuelta(f, d.impresiones)));
  const correosVisibles = correos.filter((f) => f === ultimoCorreo || f.estado === "pendiente" ||
    (f.estado === "descartado" && !correoResuelto(f, correos)));
  const correoVisible = correosVisibles.map(resumenCorreo).sort((a, b) => {
    const orden = ["fallo", "aviso", "ok"];
    return orden.indexOf(a.tono) - orden.indexOf(b.tono);
  });
  const principal = correoVisible[0];
  const otrosCorreos = Array.from(new Set(correoVisible.slice(1).map((c) => [c.texto, c.detalle].filter(Boolean).join(" · "))));
  const anteriores = [
    ...d.impresiones.filter((f) => !impresionesVisibles.includes(f)).map((f) => ({
      clave: `i${f.id}`, fecha: f.creadoAt, linea: resumenImpresion([f], d.modo),
    })),
    ...correos.filter((f) => !correosVisibles.includes(f)).map((f) => ({
      clave: `c${f.id}`, fecha: f.creadoAt, linea: resumenCorreo(f),
    })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
  return {
    fecha: [ultimaImpresion?.creadoAt, ultimoCorreo?.creadoAt].filter(Boolean).sort().at(-1),
    impresion: impresionesVisibles.length ? resumenImpresion(impresionesVisibles, d.modo) : null,
    correo: principal ? { ...principal, detalle: [principal.detalle, ...otrosCorreos].filter(Boolean).join(" · ") || undefined } : null,
    anteriores,
  };
}
