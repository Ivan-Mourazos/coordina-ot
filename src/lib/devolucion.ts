// ─── Por qué vuelve una OF al autor ──────────────────────────────────────────
// Devolver ya obligaba a escribir el motivo, pero en texto libre: sirve para
// que el autor sepa qué corregir y no sirve para nada más. No se puede contar
// cuántas vuelven por medidas ni si un tipo de fallo se repite, que es lo que
// se pidió poder mirar.
//
// Así que la devolución lleva ahora dos cosas, y hacen trabajos distintos:
//
//   · las CAUSAS dicen DE QUÉ TIPO es el fallo. Se eligen de una lista y son
//     lo que se cuenta.
//   · la NOTA dice CUÁL es, con nombres y números ("la cota del primer ollao,
//     y el largo 2 cm de más"). Es lo que se arregla, y sigue siendo
//     obligatoria: una causa sola no le dice al autor dónde mirar.
//
// VARIAS CAUSAS A LA VEZ, y no una. El revisor repasa la OF entera y apunta
// todo lo que ve; obligarle a elegir "la principal" tiraría el resto del dato
// justo en las devoluciones que más cosas cuentan.
//
// LA LISTA NO ESTÁ AQUÍ. Vive en la base (tabla `causa_devolucion`) porque se
// crea sobre la marcha: cerrarla de antemano exigía adivinar hoy las que van a
// hacer falta, y una lista que nadie ha usado se cierra mal. Aquí solo está el
// formato con el que viaja.

import { leerAnulacion } from "./anulacion";

/** Una devolución: por qué vuelve y qué hay que corregir. */
export interface Devolucion {
  /** Ids de `causa_devolucion`. Vacío = devolución sin causas, que es lo que
   *  son todas las anteriores a esto. */
  causas: number[];
  /** Ids de `paso_revision` que fallaron en la guía (16/10/2026). Las marcas
   *  las borra la propia revisión al cerrarse; aquí quedan para la segunda
   *  vuelta —lo que falló sale primero— y para contar qué paso falla más.
   *  Vacío en las de antes y en las de «Otra cosa». */
  pasos?: number[];
  /** Siempre. Ver la cabecera. */
  nota: string;
}

/** Marca de "aquí delante van causas". Se eligió con NÚMEROS entre corchetes
 *  para que no se pueda confundir con una nota escrita a mano: el formato de
 *  `anulacion.ts` es `causa: texto`, y ahí las causas son palabras conocidas,
 *  pero aquí la lista crece y no hay conjunto contra el que comprobar. Con
 *  `dos: mira las medidas` no habría forma de saber si "dos" es una causa o el
 *  principio de una frase; con `[2] mira las medidas`, sí. */
const CAUSAS_AL_PRINCIPIO = /^\[(\d+(?:,\d+)*)(?:;p(\d+(?:,\d+)*))?\]\s*/;

/** Empaqueta la devolución para que viaje en `observacion`, el campo que ya
 *  llega hasta la base local (mismo sitio y mismo motivo que en `anulacion.ts`:
 *  los usos de ese campo son excluyentes y el estado dice cuál es). */
export function codificarDevolucion(d: Devolucion): string {
  const nota = d.nota.trim();
  if (d.causas.length === 0) return nota;
  const orden = (xs: readonly number[]) => [...new Set(xs)].sort((a, b) => a - b).join(",");
  // Los pasos, detrás de las causas: `[1,3;p4,7]`. Las de antes, sin pasos,
  // siguen leyéndose igual.
  const pasos = d.pasos?.length ? `;p${orden(d.pasos)}` : "";
  return `[${orden(d.causas)}${pasos}] ${nota}`;
}

/** Lo contrario.
 *
 *  Nunca devuelve null: una devolución sin marca de causas NO es un texto
 *  corrupto, es una de las de antes de que esto existiera —o una que se hizo
 *  con "Otro"—, y su nota vale igual. Sale con `causas: []`, que es la verdad:
 *  no se sabe de qué tipo fue. */
export function leerDevolucion(observacion: string | null | undefined): Devolucion {
  const texto = (observacion ?? "").trim();
  const m = CAUSAS_AL_PRINCIPIO.exec(texto);
  if (!m) return { causas: [], nota: texto };
  return {
    causas: m[1].split(",").map(Number),
    ...(m[2] ? { pasos: m[2].split(",").map(Number) } : {}),
    nota: texto.slice(m[0].length),
  };
}

/** La nota que sale de la guía: una línea por cosa que corregir, con el paso
 *  delante. Es lo que el autor recibe como lista de qué corregir.
 *  Con `extra`, lo que el revisor añadió a mano, detrás.
 *
 *  VARIAS COSAS EN UN PASO (21/12/2026). El comentario de una ✗ puede traer
 *  varias líneas («la cota del primer ollao» / «falta indicar ollao INOX»):
 *  cada una sale como su propia «✗ paso — …», y el autor las ve como puntos
 *  separados del mismo paso. Juntarlas en una línea las mezclaría, y dejarlas
 *  con su salto de línea haría que `partirNota` tomara la segunda por texto
 *  suelto. */
export function notaDeLaGuia(
  fallos: readonly { mira: string; comentario?: string }[],
  extra = "",
): string {
  const lineas = fallos.flatMap((f) => {
    const cosas = lineasComentario(f.comentario);
    return cosas.length ? cosas.map((c) => `✗ ${f.mira} — ${c}`) : [`✗ ${f.mira}`];
  });
  return [...lineas, extra.trim()].filter(Boolean).join("\n");
}

/** Las cosas escritas en una ✗, una por línea y sin las vacías. */
export function lineasComentario(comentario: string | undefined | null): string[] {
  return (comentario ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Lo contrario de `notaDeLaGuia`, para enseñarla: las líneas «✗ …» como
 *  lista y el resto como texto. Una nota escrita a mano sale toda como texto. */
export function partirNota(nota: string): { fallos: string[]; texto: string } {
  const fallos: string[] = [];
  const resto: string[] = [];
  for (const l of nota.split(/\r?\n/)) {
    if (/^\s*✗\s/.test(l)) fallos.push(l.replace(/^\s*✗\s+/, "").trim());
    else resto.push(l);
  }
  return { fallos, texto: resto.join("\n").trim() };
}

/** Un punto a corregir tal como lo lee el autor: primero QUÉ hacer y, si salió
 *  de la guía, debajo y en pequeño el PASO al que pertenece. */
export interface PuntoCorreccion {
  que: string;
  paso?: string;
}

/** La nota partida para el AUTOR (27/11/2026, comité de la vista del autor).
 *
 *  La guía escribe «✗ Las medidas — Faltan 3 cm»: el nombre del paso delante y
 *  lo que hay que hacer al final, que es lo que el autor busca. Aquí se da la
 *  vuelta: `que` = lo escrito en la ✗, `paso` = el nombre del paso. Una ✗ sin
 *  texto (las de antes de que fuera obligatorio) se queda con el paso como
 *  `que`.
 *
 *  `extra` son las «Indicaciones extra»: texto, no casillas. Una nota sin
 *  ninguna ✗ (escrita a mano, o de antes de la guía) no tiene extra: cada
 *  línea suya ES un punto a corregir. */
export function puntosDeCorreccion(nota: string): { puntos: PuntoCorreccion[]; extra: string } {
  const { fallos, texto } = partirNota(nota);
  if (fallos.length === 0) return { puntos: lineasDe(nota).map((que) => ({ que })), extra: "" };
  const puntos = fallos.map((f) => {
    const i = f.indexOf(" — ");
    if (i < 0) return { que: f };
    const que = f.slice(i + 3).trim();
    const paso = f.slice(0, i).trim();
    return que ? { que, paso } : { que: paso };
  });
  return { puntos, extra: texto };
}

/** En qué punto está la corrección de una OF devuelta, para el autor:
 *
 *  · `a_corregir`: devuelta, o ya retomada (en curso) — la nota manda.
 *  · `enviada`: vuelve a estar en revisión — la nota se pliega en gris.
 *  · `null`: no hay corrección que enseñar (sin nota, aprobada, anulada, o el
 *    campo lleva el motivo de una anulación: los dos usos lo comparten, ver
 *    `anulacion.ts`, y una OF restaurada lo conserva).
 *
 *  La nota no se borra al retomar ni al reenviar: sigue en `observacion` hasta
 *  la siguiente devolución, así que el estado es lo que dice cuál de las tres. */
export function correccionDe(of: {
  estado: string;
  observacion?: string | null;
}): "a_corregir" | "enviada" | null {
  if (!of.observacion?.trim() || leerAnulacion(of.observacion)) return null;
  if (of.estado === "devuelta" || of.estado === "en_curso" || of.estado === "pendiente") return "a_corregir";
  if (of.estado === "por_revisar" || of.estado === "en_revision") return "enviada";
  return null;
}

/** Un resumen corto de la nota: otra devolución, otra lista de casillas. La
 *  usan el navegador y el servidor para saber si lo marcado es de ESTA nota. */
export function huellaNota(texto: string): string {
  let h = 0;
  for (let i = 0; i < texto.length; i++) h = (h * 31 + texto.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Quién devolvió la OF, cuándo, en qué vuelta va y qué lleva marcado el
 *  autor como corregido (fase 2, 27/11/2026). Sale del registro de acciones:
 *  cada «devolver» queda apuntado con su autor y su hora. */
export interface InfoDevolucion {
  por: string | null;
  at: string;
  /** 1 = primera devolución de esta OF. */
  vuelta: number;
  /** Índices de los puntos marcados. SOLO INFORMATIVO: no bloquea nada. */
  hechas: number[];
}

/** Las líneas con algo, sin la viñeta que se le ponga a mano («- », «• »,
 *  «1.»): las notas de antes se escribían así, y al pegarlas en las líneas de
 *  corrección o marcarlas como hechas el guion sobra. */
export function lineasDe(texto: string): string[] {
  return texto
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-•*·]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
}

/** ¿Se puede devolver con esto? La nota es lo que manda al autor a hacer algo,
 *  así que sin ella no hay devolución — con causas o sin ellas. */
export function devolucionCompleta(d: Devolucion): boolean {
  return d.nota.trim().length > 0;
}

/** Cómo se compara una causa con otra para saber si ya existe.
 *
 *  Sin acentos, en minúsculas y con los espacios recogidos: "Error en Cotas",
 *  "error en cotas" y "  ERROR  EN  COTAS " son la misma, y crearlas por
 *  separado deshace justo lo que se busca —poder contarlas—. Es lo que se
 *  guarda en la columna `clave`, con índice único, así que dos personas
 *  creándola a la vez acaban en la misma fila en vez de en dos. */
export function claveDeCausa(etiqueta: string): string {
  return etiqueta
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

/** Una etiqueta que no vale: en blanco, o tan corta que no dice nada. El tope
 *  de arriba es para que quepa en el distintivo sin partirlo: lo que necesite
 *  más letras es una nota, no una causa. */
export const CAUSA_MIN = 3;
export const CAUSA_MAX = 40;

export function etiquetaValida(etiqueta: string): boolean {
  const t = etiqueta.trim();
  return t.length >= CAUSA_MIN && t.length <= CAUSA_MAX;
}

/** Las causas ya existentes que se parecen a lo que se está escribiendo, para
 *  ofrecerlas ANTES de crear una nueva.
 *
 *  Es la única defensa real contra la lista deshilachada: si a quien escribe
 *  "falta cota" se le enseña "Error en cotas" en ese momento, la pulsa. Sin
 *  esto, en dos meses hay cuatro causas para el mismo fallo y las métricas ya
 *  no dicen nada.
 *
 *  Coincidencia por trozo de texto, en los dos sentidos: "cotas" encuentra
 *  "Error en cotas", y "error en cotas mal" también. No hace falta más
 *  finura — el objetivo es enseñar candidatas, no acertar sola. */
export function causasParecidas<T extends { etiqueta: string }>(
  escrito: string,
  causas: readonly T[],
): T[] {
  const q = claveDeCausa(escrito);
  if (q.length < CAUSA_MIN) return [];
  return causas.filter((c) => {
    const k = claveDeCausa(c.etiqueta);
    return k.includes(q) || q.includes(k);
  });
}
