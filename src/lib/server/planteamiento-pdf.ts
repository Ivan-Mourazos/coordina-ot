import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { anioPedido, conAnio, esA4, nombreArchivoRps, papelDe, sufijoDe, type PaginaPdf } from "../planteamiento";
import { cargarPdfjs } from "./pdfjs";

// ─── Dónde está el planteamiento de un pedido, y cómo es ─────────────────────
// Dos sitios, en este orden: la carpeta Planteamientos, donde OT lo deja desde
// CAD, y el archivo de RPS, adonde va cuando RPS lo procesa (en pocos minutos).
// Un mismo sufijo en los dos es el mismo documento, y manda el de Planteamientos
// por ser el último que se guardó.
//
// Cuentan TODOS, también los de la web de toldos (toldos-testar): esa web solo
// guarda el PDF en la carpeta, no lo imprime ni lo manda (Iván, 13/10/2026).

export interface InfoPdf {
  paginas: number;
  todoA4: boolean;
  /** El papel y la orientación de cada página, para repartirlas. */
  tamanos: PaginaPdf[];
  /** Su texto, para saber el material (ver `esPedidoDePvc`). Vacío en los
   *  dibujos sin texto, como los de ZWCAD. */
  texto: string;
}

export async function leerPdf(bytes: Uint8Array): Promise<InfoPdf> {
  const { pdfjs, pdfjsDir } = await cargarPdfjs();
  // Copia: pdfjs se queda con el buffer que recibe y lo deja inservible.
  const tarea = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl: `${pdfjsDir}/standard_fonts/`,
  });
  try {
    const doc = await tarea.promise;
    let todoA4 = true;
    const tamanos: PaginaPdf[] = [];
    const textos: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const pagina = await doc.getPage(n);
      // El viewport ya lleva el giro de la página: es como se ve, y como sale.
      const { width, height } = pagina.getViewport({ scale: 1 });
      if (!esA4(width, height)) todoA4 = false;
      tamanos.push({ papel: papelDe(width, height), horizontal: width > height });
      textos.push((await pagina.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" "));
    }
    return { paginas: doc.numPages, todoA4, tamanos, texto: textos.join(" ").replace(/\s+/g, " ").trim() };
  } finally {
    await tarea.destroy();
  }
}

export interface CarpetasPlanteamiento {
  entrada: string | null;
  archivo: string | null;
}

/** Igual que el PDF del pedido (pdf-pedido.ts): ruta Linux en el servidor y
 *  UNC en un PC de desarrollo. La entrada no tiene valor por defecto en Windows
 *  porque no se sabe su ruta de red; sin ella, la búsqueda lo dice. */
export function carpetasPlanteamiento(): CarpetasPlanteamiento {
  return process.platform === "win32"
    ? {
        entrada: process.env.PLANTEAMIENTOS_DIR_WIN ?? null,
        archivo: process.env.PLANTEAMIENTOS_ARCHIVO_DIR_WIN ?? "\\\\192.168.0.128\\RPS\\VENTAS\\PLANTEAMIENTOS\\{YYYY}",
      }
    : {
        entrada: process.env.PLANTEAMIENTOS_DIR ?? "/mnt/escaner/Planteamientos",
        archivo: process.env.PLANTEAMIENTOS_ARCHIVO_DIR ?? "/mnt/rps/VENTAS/PLANTEAMIENTOS/{YYYY}",
      };
}

export interface FicheroPlanteamiento {
  nombre: string;
  ruta: string;
  origen: "planteamientos" | "archivo";
  paginas: number;
  todoA4: boolean;
  /** Ausente en ficheros de prueba de antes: entonces se reparte por `todoA4`. */
  tamanos?: PaginaPdf[];
  /** Ausente en ficheros de prueba de antes. */
  texto?: string;
}

export interface Planteamientos {
  ficheros: FicheroPlanteamiento[];
  ilegibles?: string[];
  /** Por qué la lista puede no ser fiable (carpeta sin montar o sin
   *  configurar). null = se miró bien. Nunca lanza: esto se llama al pasar un
   *  pedido, y un disco que falla no puede impedirlo. */
  aviso: string | null;
}

async function listar(dir: string): Promise<string[] | null> {
  try {
    return await readdir(dir);
  } catch {
    return null;
  }
}

export async function planteamientosDe(
  codigo: string,
  carpetas: CarpetasPlanteamiento = carpetasPlanteamiento(),
): Promise<Planteamientos> {
  const anio = anioPedido(codigo);
  if (anio === null) return { ficheros: [], aviso: null };
  if (!carpetas.entrada) return { ficheros: [], aviso: "La carpeta Planteamientos no está configurada" };

  const entrada = conAnio(carpetas.entrada, anio);
  const enEntrada = await listar(entrada);
  // El archivo del año puede no existir todavía (enero): eso no es un fallo.
  const dirArchivo = carpetas.archivo ? conAnio(carpetas.archivo, anio) : null;
  const enArchivo = dirArchivo ? ((await listar(dirArchivo)) ?? []) : [];

  const porSufijo = new Map<string, { nombre: string; ruta: string; origen: FicheroPlanteamiento["origen"] }>();
  for (const nombre of enArchivo) {
    const s = sufijoDe(nombre, codigo);
    if (s && nombre === nombreArchivoRps(codigo, s)) porSufijo.set(s, { nombre, ruta: path.join(dirArchivo!, nombre), origen: "archivo" });
  }
  for (const nombre of enEntrada ?? []) {
    const s = sufijoDe(nombre, codigo);
    if (s) porSufijo.set(s, { nombre, ruta: path.join(entrada, nombre), origen: "planteamientos" });
  }

  const ficheros: FicheroPlanteamiento[] = [];
  const ilegibles: string[] = [];
  for (const [, f] of [...porSufijo].sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1)))) {
    try {
      const info = await leerPdf(new Uint8Array(await readFile(f.ruta)));
      ficheros.push({ ...f, paginas: info.paginas, todoA4: info.todoA4, tamanos: info.tamanos, texto: info.texto });
    } catch (e) {
      // Un PDF roto no se imprime ni tumba la lista: se anota y se sigue.
      ilegibles.push(f.nombre);
      console.warn(`[planteamiento] no se pudo leer ${f.ruta}:`, (e as Error).message);
    }
  }
  return {
    ficheros,
    ...(ilegibles.length ? { ilegibles } : {}),
    aviso: [
      enEntrada === null ? "No puedo leer la carpeta Planteamientos" : null,
      ilegibles.length ? `No se pudo leer el PDF: ${ilegibles.join(", ")}` : null,
    ].filter(Boolean).join(" · ") || null,
  };
}
