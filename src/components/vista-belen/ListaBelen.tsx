"use client";

import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { enFrase, fechaCorta } from "@/lib/vista-belen";
import {
  columnaFecha,
  filasALaVista,
  filtrarLista,
  FILTRO_LISTA_INICIAL,
  LISTAS_BELEN,
  type ColumnaLista,
  type FilaLista,
  type FiltroLista,
  type IdLista,
  valoresFiltro,
} from "@/lib/vista-belen-listas";
import { BotonLimpiar, CabeceraOrdenable, CampoBuscar, FiltroFechas, Seleccion, siguienteOrden } from "./Filtros";
import { chip, tonoSituacion } from "./estilos-belen";

// ─── Una lista de comprobación de la pantalla de Belén ───────────────────────
// Genérica: pinta las columnas que declara su entrada en lib/vista-belen-listas
// y, al pinchar una fila con pedido, lo abre. Compacta para monitores pequeños.
//
// No pide nada: las listas las carga la pantalla al entrar, todas a la vez, y
// aquí llega lo que haya. Así cambiar de lista es instantáneo y los números de
// los botones están desde el principio (Iván, 10/11/2026).

export type CargaLista =
  | { tipo: "cargando" }
  | { tipo: "listo"; filas: FilaLista[]; calculadaAt: string; actualizando?: boolean }
  | { tipo: "error"; mensaje: string };

/** «hace 3 min»: las listas se calculan cada pocos minutos y conviene saber
 *  de cuándo es lo que se mira. */
function haceCuanto(iso: string): string {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "ahora mismo";
  if (min < 60) return `hace ${min} min`;
  return `a las ${new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}`;
}

/** El valor de la celda y, si la columna lo pide, su segunda línea en gris. */
function CeldaConDetalle({ col, fila }: { col: ColumnaLista; fila: FilaLista }) {
  const detalle = col.debajo ? fila[col.debajo] : null;
  const vacia = fila[col.clave] == null || fila[col.clave] === "";
  if (detalle == null || detalle === "") return <Celda col={col} valor={fila[col.clave]} fila={fila} />;
  // Sin valor ni sustituto, el detalle basta: nada de «—» encima.
  if (vacia && !(col.siVacia && fila[col.siVacia])) return <span className="text-text-muted">{detalle}</span>;
  return (
    <>
      <Celda col={col} valor={fila[col.clave]} fila={fila} />
      <span className="block truncate text-[12px] leading-tight text-text-muted">{detalle}</span>
    </>
  );
}

/** Lo que se lee al pasar el ratón: las fechas se ven enteras; el resto puede ir cortado. */
function tituloCelda(c: ColumnaLista, f: FilaLista): string | undefined {
  const valor = f[c.clave] != null ? (c.tipo !== "fecha" ? f[c.clave] : null) : c.siVacia ? f[c.siVacia] : null;
  return [valor, c.debajo ? f[c.debajo] : null].filter((v) => v != null && v !== "").join(" · ") || undefined;
}

function Celda({ col, valor, fila }: { col: ColumnaLista; valor: string | number | null | undefined; fila: FilaLista }) {
  if (valor === null || valor === undefined || valor === "") {
    const sustituto = col.siVacia ? fila[col.siVacia] : null;
    return <span className="text-text-muted">{sustituto ?? "—"}</span>;
  }
  switch (col.tipo) {
    case "fecha":
      return <span className="tabular-nums">{fechaCorta(String(valor))}</span>;
    case "numero":
      return <span className="tabular-nums">{valor}</span>;
    case "of":
      return <span className="font-mono font-semibold">{valor}</span>;
    case "pedido":
      return <span className="whitespace-nowrap font-semibold tabular-nums">{valor}</span>;
    case "estado":
      // El chip también encoge: con la tabla de ancho fijo, mejor «Con
      // imputac…» que salirse de la celda.
      return (
        <span className={`${chip(tonoSituacion(String(valor)))} max-w-full`}>
          <span className="min-w-0 truncate">{enFrase(String(valor))}</span>
        </span>
      );
    default:
      return <>{valor}</>;
  }
}

/** Ancho de cada columna. La tabla es de ancho FIJO (Iván, 12/11/2026: «no
 *  podemos tener scroll»): las columnas cortas (fechas, OF, pedido, números,
 *  situación y los textos sin `largo`) tienen el suyo, y las de texto largo
 *  (las que declaran `largo`: cliente, artículo, tarea…) se reparten lo que
 *  queda. Lo que no cabe se corta con «…» y se lee entero al pasar el ratón.
 *  Clases literales para que Tailwind las genere. */
function anchoColumna(c: ColumnaLista): string | undefined {
  switch (c.tipo) {
    case "fecha":
      return "w-[7.25rem]";
    case "numero":
      return "w-[5.25rem]";
    case "of":
      return "w-[5.5rem]";
    case "pedido":
      return "w-[7.5rem]";
    case "estado":
      return "w-[10.5rem]";
    default:
      return c.largo ? undefined : "w-[7.5rem]";
  }
}

/** Filas por página. Incidencias trae un año de fichajes (miles de filas):
 *  pintarlas todas de golpe hacía la tabla lenta (Iván, 16/11/2026). Filtros,
 *  buscador y orden siguen trabajando sobre la lista entera. */
const POR_PAGINA = 100;

const miles = (n: number) => n.toLocaleString("es-ES");

function Paginacion({ pagina, paginas, total, onIr }: { pagina: number; paginas: number; total: number; onIr: (p: number) => void }) {
  const boton =
    "rounded-full bg-[var(--hero-relleno)] px-3 py-1 text-[12px] font-semibold text-text hover:bg-[var(--hero-relleno-encima)] disabled:opacity-40 disabled:hover:bg-[var(--hero-relleno)] focus:outline-none focus-visible:ring-2 focus-visible:ring-focus";
  const desde = pagina * POR_PAGINA + 1;
  const hasta = Math.min(total, (pagina + 1) * POR_PAGINA);
  return (
    <nav aria-label="Páginas de la lista" className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-2 text-[13px] text-text-muted">
      <button type="button" className={boton} onClick={() => onIr(0)} disabled={pagina === 0} aria-label="Primera página">
        «
      </button>
      <button type="button" className={boton} onClick={() => onIr(pagina - 1)} disabled={pagina === 0}>
        Anterior
      </button>
      <span className="tabular-nums" aria-live="polite">
        {miles(desde)}–{miles(hasta)} de {miles(total)}
      </span>
      <button type="button" className={boton} onClick={() => onIr(pagina + 1)} disabled={pagina >= paginas - 1}>
        Siguiente
      </button>
      <button type="button" className={boton} onClick={() => onIr(paginas - 1)} disabled={pagina >= paginas - 1} aria-label="Última página">
        »
      </button>
    </nav>
  );
}

/** Esqueleto mientras llega la primera vez: la tabla ocupa su sitio y no salta. */
function Esqueleto() {
  return (
    <div className="rounded-3xl bg-surface p-4 shadow-[var(--hero-sombra-panel)]" aria-hidden>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="mb-2.5 h-4 animate-pulse rounded bg-[var(--hero-relleno)] motion-reduce:animate-none" />
      ))}
    </div>
  );
}

export function TablaListaBelen({
  lista,
  carga,
  filtro,
  setFiltro,
  onAbrir,
  onActualizar,
}: {
  lista: IdLista;
  carga: CargaLista;
  /** Los filtros de ESTA lista. Los guarda la pantalla, no la tabla: así
   *  siguen puestos al abrir un pedido y volver (Iván, 12/11/2026). */
  filtro: FiltroLista;
  setFiltro: Dispatch<SetStateAction<FiltroLista>>;
  onAbrir: (pedido: string, of: string | null) => void;
  onActualizar: () => void;
}) {
  const def = LISTAS_BELEN.find((l) => l.id === lista)!;
  const fecha = columnaFecha(def);
  const filas = useMemo(() => (carga.tipo === "listo" ? filtrarLista(carga.filas, def, filtro) : []), [carga, def, filtro]);
  // El total de referencia: lo que la lista enseña sin filtros (con o sin delegaciones).
  const total = carga.tipo === "listo" ? (filtro.delegaciones ? carga.filas : filasALaVista(carga.filas, def)).length : 0;
  const escondidas = carga.tipo === "listo" && !filtro.delegaciones ? carga.filas.length - total : 0;
  const valores = useMemo(() => (carga.tipo === "listo" ? valoresFiltro(carga.filas, def) : []), [carga, def]);
  const valores2 = useMemo(() => (carga.tipo === "listo" ? valoresFiltro(carga.filas, def, "filtro2") : []), [carga, def]);
  // Página: vuelve a la primera al cambiar cualquier filtro u orden. Al
  // actualizar los datos se queda donde estaba (si la página sigue existiendo).
  const [pagina, setPagina] = useState(0);
  const [filtroVisto, setFiltroVisto] = useState(filtro);
  if (filtroVisto !== filtro) {
    setFiltroVisto(filtro);
    setPagina(0);
  }
  const paginas = Math.max(1, Math.ceil(filas.length / POR_PAGINA));
  const paginaActual = Math.min(pagina, paginas - 1);
  const visibles = useMemo(() => filas.slice(paginaActual * POR_PAGINA, (paginaActual + 1) * POR_PAGINA), [filas, paginaActual]);
  const filtrando = filtro.texto !== "" || filtro.desde !== "" || filtro.hasta !== "" || filtro.valor !== "" || filtro.valor2 !== "" || filtro.delegaciones || filtro.orden !== null;

  return (
    <section aria-label={def.label} aria-busy={carga.tipo === "cargando"}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 px-1 text-[13px] text-text-muted">
        <p>
          {def.explica} {def.alcance ?? "Solo pedidos AR."}
          {def.amarillo && (
            <>
              {" "}
              <span className="rounded bg-[var(--belen-avisos-hechos)] px-1 text-text">{def.amarillo}</span>
            </>
          )}
          {carga.tipo === "listo" && carga.filas.length > 0 && " Pincha una fila para abrir su pedido."}
        </p>
        {carga.tipo === "listo" && (
          <p className="flex items-center gap-2">
            <span>{carga.actualizando ? "Actualizando…" : `Actualizada ${haceCuanto(carga.calculadaAt)}`}</span>
            <button
              type="button"
              onClick={onActualizar}
              disabled={carga.actualizando}
              className="rounded-full bg-[var(--hero-relleno)] px-2.5 py-0.5 text-[12px] font-semibold text-text hover:bg-[var(--hero-relleno-encima)] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              Actualizar
            </button>
          </p>
        )}
      </div>
      {carga.tipo === "cargando" && <Esqueleto />}
      {carga.tipo === "error" && (
        <p className="px-1 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {carga.mensaje}{" "}
          <button type="button" onClick={onActualizar} className="underline">
            Reintentar
          </button>
        </p>
      )}
      {carga.tipo === "listo" && carga.filas.length > 0 && (
        <div className="mb-3 flex flex-wrap items-end gap-2.5">
          <CampoBuscar valor={filtro.texto} onCambiar={(texto) => setFiltro((f) => ({ ...f, texto }))} pista="OF, pedido, cliente, tarea…" />
          {def.filtro && valores.length > 0 && (
            <Seleccion
              etiqueta={def.filtro.titulo}
              valor={filtro.valor}
              opciones={[["", "Todos"], ...valores.map((v) => [v, v] as const)]}
              onCambiar={(valor) => setFiltro((f) => ({ ...f, valor }))}
            />
          )}
          {def.filtro2 && valores2.length > 0 && (
            <Seleccion
              etiqueta={def.filtro2.titulo}
              valor={filtro.valor2}
              opciones={[["", "Todos"], ...valores2.map((v) => [v, v] as const)]}
              onCambiar={(valor2) => setFiltro((f) => ({ ...f, valor2 }))}
            />
          )}
          {fecha && (
            <FiltroFechas
              etiqueta={fecha.titulo}
              desde={filtro.desde}
              hasta={filtro.hasta}
              onCambiar={(desde, hasta) => setFiltro((f) => ({ ...f, desde, hasta }))}
            />
          )}
          {def.delegaciones && (
            // Apagada de entrada: Belén revisa Arzúa (Iván, 14/11/2026).
            <label
              className={`inline-flex h-10 cursor-pointer select-none items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--hero-anillo)] ${
                filtro.delegaciones ? "bg-surface text-text shadow-[var(--hero-sombra-campo)]" : "bg-[var(--hero-relleno)] text-text-muted"
              }`}
              title="Enseñar también los pedidos de Santiago (SA) y Bergondo (BE)"
            >
              <input
                type="checkbox"
                checked={filtro.delegaciones}
                onChange={(e) => setFiltro((f) => ({ ...f, delegaciones: e.target.checked }))}
                className="size-3.5 accent-[var(--color-brand-500)]"
              />
              Ver delegaciones
            </label>
          )}
          {filtrando && <BotonLimpiar onClick={() => setFiltro(FILTRO_LISTA_INICIAL)} />}
        </div>
      )}
      {carga.tipo === "listo" &&
        (carga.filas.length === 0 ? (
          <p className="px-1 text-sm text-text-muted">No hay ninguna ahora mismo.</p>
        ) : (
          <div className="tarjeta-of overflow-hidden rounded-3xl bg-surface">
            <div className="flex items-baseline gap-2.5 px-4 pb-1 pt-3">
              <span className="text-[22px] font-bold leading-none tabular-nums">{filas.length}</span>
              <span className="text-[14px] font-semibold">{def.label}</span>
              {filas.length !== total && <span className="text-[13px] text-text-muted">de {total}</span>}
            </div>
            <table className="w-full table-fixed border-collapse text-[13px]">
              <colgroup>
                {def.columnas.map((c) => (
                  <col key={c.clave} className={anchoColumna(c)} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {def.columnas.map((c) => (
                    <CabeceraOrdenable
                      key={c.clave}
                      clave={c.clave}
                      titulo={c.titulo}
                      orden={filtro.orden}
                      derecha={c.tipo === "numero"}
                      className="align-bottom"
                      envolver
                      onOrdenar={(clave) => setFiltro((f) => ({ ...f, orden: siguienteOrden(f.orden, clave) }))}
                    />
                  ))}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <tr>
                    <td colSpan={def.columnas.length} className="px-4 py-3 text-sm text-text-muted">
                      {total === 0 && escondidas > 0
                        ? "Ninguna de Arzúa. Marca «Ver delegaciones» para ver las de Santiago y Bergondo."
                        : "Ninguna fila cumple los filtros."}
                    </td>
                  </tr>
                )}
                {visibles.map((f) => {
                  // Sin pedido pero con OF: una OF de stock, que se abre por su número.
                  const abrir = f.pedido ? () => onAbrir(f.pedido!, f.of) : f.of ? () => onAbrir(f.of!, f.of) : undefined;
                  const amarilla = !!f.amarilla;
                  return (
                    <tr
                      key={f.clave}
                      className={`border-t border-border transition-colors ${amarilla ? "bg-[var(--belen-avisos-hechos)]" : ""} ${abrir ? `cursor-pointer ${amarilla ? "hover:bg-[var(--belen-avisos-hechos-encima)]" : "hover:bg-[var(--hero-relleno)]"} active:bg-[var(--hero-relleno-encima)] focus-within:bg-[var(--hero-relleno)] focus-within:outline focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-[var(--hero-anillo)]` : ""}`}
                      onClick={abrir}
                    >
                      {def.columnas.map((c, i) => (
                        <td
                          key={c.clave}
                          className={`truncate px-2.5 py-1.5 align-top first:pl-4 last:pr-4 ${c.tipo === "numero" ? "text-right" : ""}`}
                          title={tituloCelda(c, f)}
                        >
                          {/* La primera columna es la que se alcanza con el
                              teclado; la fila entera responde al ratón. */}
                          {i === 0 && abrir ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                abrir();
                              }}
                              aria-label={f.pedido ? `Abrir ${f.pedido}${f.of ? `, OF ${f.of}` : ""}` : `Abrir la OF ${f.of}`}
                              className="rounded focus:outline-none"
                            >
                              <Celda col={c} valor={f[c.clave]} fila={f} />
                            </button>
                          ) : (
                            <CeldaConDetalle col={c} fila={f} />
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {paginas > 1 && <Paginacion pagina={paginaActual} paginas={paginas} total={filas.length} onIr={setPagina} />}
          </div>
        ))}
    </section>
  );
}
