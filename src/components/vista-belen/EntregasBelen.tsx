"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  agruparEntregas,
  diaConNombre,
  filtrarEntregas,
  ordenarEntregas,
  type FiltrosEntregasBelen,
  type GrupoEntregas,
  type PedidoEntregaBelen,
} from "@/lib/entregas-belen";
import { hoyEnOficina } from "@/lib/consulta";
import { enFrase, fechaCorta, puntoBultos } from "@/lib/vista-belen";
import { PUNTO } from "./FilaOFBelen";
import { BotonLimpiar, CabeceraOrdenable, CampoBuscar, FiltroFechas, Seleccion } from "./Filtros";

// ─── Pedidos por fecha solicitada ────────────────────────────────────────────
// Una fila por OF, con las columnas en el orden de Belén (11/11/2026, con su
// Excel): prioridad, pedido, OF, (cliente,) artículo, forma de entrega y
// rotulación. La fecha es la solicitada de la línea.
// Ordenada por fecha, la lista va en grupos: Atrasados (plegado), Hoy, Mañana,
// Resto de la semana, Más adelante y Sin fecha. La fecha se dice una vez: en el
// título del grupo o en el separador del día, nunca también en la fila.
// Cada grupo se ordena por su cuenta pinchando una columna (30/11/2026): sale
// la fecha en su columna y el resto de grupos sigue igual.

// Por defecto, Arzúa: Belén no revisa las delegaciones salvo que lo pida.
const INICIAL: FiltrosEntregasBelen = { texto: "", delegacion: "AR", desde: "", hasta: "", orden: "fechaEntrega", descendente: false };
const DELEGACIONES = { AR: "Arzúa (AR)", SA: "Santiago (SA)", BE: "Bergondo (BE)" } as const;
const sonIniciales = (f: FiltrosEntregasBelen) => (Object.keys(INICIAL) as Array<keyof FiltrosEntregasBelen>).every((k) => f[k] === INICIAL[k]);
type Orden = FiltrosEntregasBelen["orden"];
const COLUMNAS: { clave: Orden; titulo: string; ancho: string; derecha?: boolean }[] = [
  { clave: "prioridad", titulo: "Prio.", ancho: "w-[4.5rem]" },
  { clave: "codigo", titulo: "Pedido", ancho: "w-[8.5rem]" },
  { clave: "of", titulo: "OF", ancho: "w-[6rem]" },
  { clave: "cliente", titulo: "Cliente", ancho: "" },
  { clave: "articulo", titulo: "Artículo", ancho: "w-[12rem]" },
  { clave: "formaEntrega", titulo: "Forma de entrega", ancho: "w-[11rem]" },
  { clave: "rotulacion", titulo: "Rotulación", ancho: "w-[12rem]" },
];
// +1: la columna del punto de bultos (Belén, 03/12/2026), sin ordenar.
const NCOL = COLUMNAS.length + 1;
const COLUMNA_FECHA = { clave: "fechaEntrega" as const, titulo: "Solicitada", ancho: "w-[8.5rem]" };
const BOTON =
  "rounded-full bg-[var(--hero-relleno)] px-3.5 py-2 text-sm font-semibold transition-[transform,background-color] hover:bg-[var(--hero-relleno-encima)] active:scale-[.97] motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-40";


function Cabecera({
  orden,
  conFecha,
  onOrdenar,
}: {
  orden: { clave: Orden; descendente: boolean };
  conFecha: boolean;
  onOrdenar: (clave: Orden) => void;
}) {
  const columnas = conFecha ? [COLUMNA_FECHA, ...COLUMNAS] : COLUMNAS;
  return (
    <thead>
      <tr>
        <th scope="col" className="w-8 pl-4"><span className="sr-only">Bultos</span></th>
        {columnas.map((c) => (
          <CabeceraOrdenable
            key={c.clave}
            clave={c.clave}
            titulo={c.titulo}
            orden={orden}
            onOrdenar={onOrdenar}
            derecha={"derecha" in c && !!c.derecha}
            className={c.ancho}
          />
        ))}
      </tr>
    </thead>
  );
}

function Fila({ p, conFecha, onAbrir }: { p: PedidoEntregaBelen; conFecha: boolean; onAbrir: (c: string) => void }) {
  // El mismo punto que en la ficha de la OF: verde = bultos subidos.
  const punto = PUNTO[puntoBultos(p.cantidad, p.subidas)];
  const noCuadra = p.subidas > 0 && p.subidas !== p.cantidad;
  const textoPunto = noCuadra ? `${punto.texto}: ${p.subidas} de ${p.cantidad}` : punto.texto;
  return (
    <tr
      onClick={() => onAbrir(p.codigo)}
      className="cursor-pointer border-t border-border transition-colors hover:bg-[var(--hero-relleno)] active:bg-[var(--hero-relleno-encima)] focus-within:bg-[var(--hero-relleno)] focus-within:outline focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-[var(--hero-anillo)]"
    >
      <td className="py-1.5 pl-4">
        <span role="img" aria-label={textoPunto} title={textoPunto} className={`block size-3 rounded-full ${punto.clase}`} />
      </td>
      {conFecha && <td className="whitespace-nowrap px-2.5 py-1.5 tabular-nums">{fechaCorta(p.fechaEntrega) || "—"}</td>}
      <td className="px-2.5 py-1.5 tabular-nums font-semibold">{p.prioridad ?? "—"}</td>
      <td className="px-2.5 py-1.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAbrir(p.codigo);
          }}
          aria-label={`Abrir ${p.codigo}, OF ${p.of}`}
          className="whitespace-nowrap rounded font-semibold tabular-nums focus:outline-none"
        >
          {p.codigo}
        </button>
      </td>
      <td className="px-2.5 py-1.5 font-mono text-[12.5px] font-semibold">{p.of}</td>
      <td className="max-w-0 truncate px-2.5 py-1.5" title={p.cliente ?? undefined}>{p.cliente ?? "—"}</td>
      <td className="max-w-0 truncate px-2.5 py-1.5" title={p.articuloDescripcion ?? undefined}>{p.articulo ?? "—"}</td>
      <td className="max-w-0 truncate px-2.5 py-1.5" title={p.formaEntrega ?? undefined}>{enFrase(p.formaEntrega) || "—"}</td>
      <td className="max-w-0 truncate px-2.5 py-1.5 pr-4" title={p.rotulacion ?? undefined}>{p.rotulacion ?? <span className="text-text-muted">—</span>}</td>
    </tr>
  );
}

/** Las filas de un grupo. Si el grupo abarca varios días, un separador
 *  discreto por día; Hoy y Mañana ya lo dicen en su título. Ordenado por otra
 *  columna, sin separadores: la fecha va en su columna. */
function FilasGrupo({ grupo, filas, porDia, onAbrir }: { grupo: GrupoEntregas; filas: PedidoEntregaBelen[]; porDia: boolean; onAbrir: (c: string) => void }) {
  if (!porDia) return <tbody>{filas.map((p) => <Fila key={p.of} p={p} conFecha onAbrir={onAbrir} />)}</tbody>;
  const variosDias = grupo.id === "atrasados" || grupo.id === "semana" || grupo.id === "despues";
  return (
    <tbody>
      {filas.map((p, i) => (
        <Fragment key={p.of}>
          {variosDias && p.fechaEntrega && (i === 0 || p.fechaEntrega !== filas[i - 1].fechaEntrega) && (
            <tr>
              <th colSpan={NCOL} scope="rowgroup" className="px-4 pb-1 pt-3 text-left text-[12px] font-semibold first-letter:uppercase text-text-muted">
                {diaConNombre(p.fechaEntrega)}
              </th>
            </tr>
          )}
          <Fila p={p} conFecha={false} onAbrir={onAbrir} />
        </Fragment>
      ))}
    </tbody>
  );
}

/** Cada grupo se ordena por su cuenta (Belén, 30/11/2026: ordenar Atrasados
 *  sin que se deshagan Hoy, Mañana…). Sin orden propio, por día; pinchar
 *  «Solicitada» lo devuelve ahí. */
function TarjetaGrupo({
  grupo,
  hoy,
  onAbrir,
}: {
  grupo: GrupoEntregas;
  hoy: string;
  onAbrir: (c: string) => void;
}) {
  const [orden, setOrden] = useState<{ clave: Orden; descendente: boolean } | null>(null);
  const filas = useMemo(() => (orden ? ordenarEntregas(grupo.pedidos, orden.clave, orden.descendente) : grupo.pedidos), [grupo.pedidos, orden]);
  const ordenar = useCallback(
    (clave: Orden) => setOrden((o) => (clave === "fechaEntrega" ? null : { clave, descendente: o?.clave === clave ? !o.descendente : false })),
    [],
  );
  const n = grupo.pedidos.length;
  const pedidos = new Set(grupo.pedidos.map((p) => p.codigo)).size;
  const cuantos = `${n} OF · ${pedidos} ${pedidos === 1 ? "pedido" : "pedidos"}`;
  const dia = grupo.id === "hoy" ? diaConNombre(hoy) : grupo.id === "manana" ? diaConNombre(grupo.pedidos[0].fechaEntrega!) : null;
  const tabla = (
    <table className="w-full table-fixed border-collapse text-[13px]">
      <Cabecera
        orden={orden ?? { clave: "fechaEntrega", descendente: grupo.id === "atrasados" }}
        conFecha={orden !== null}
        onOrdenar={ordenar}
      />
      <FilasGrupo grupo={grupo} filas={filas} porDia={orden === null} onAbrir={onAbrir} />
    </table>
  );
  const titulo = (
    <span className="flex items-baseline gap-2.5">
      <span className={`text-[16px] font-bold ${grupo.id === "atrasados" ? "text-red-700 dark:text-red-300" : ""}`}>{grupo.titulo}</span>
      {dia && <span className="text-[13px] text-text-muted">{dia}</span>}
      <span className="text-[13px] font-semibold tabular-nums text-text-muted">{cuantos}</span>
    </span>
  );

  if (grupo.id === "atrasados") {
    // Plegado: hay pedidos de hace años sin entregar y no deben tapar lo de hoy.
    return (
      <details className="tarjeta-of group rounded-3xl bg-surface">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-3xl px-4 py-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="text-text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none">▸</span>
          {titulo}
          {orden === null && <span className="ml-auto text-[12px] text-text-muted">Del más reciente al más antiguo</span>}
        </summary>
        <div className="pb-2">{tabla}</div>
      </details>
    );
  }
  return (
    <section aria-label={grupo.titulo} className="tarjeta-of rounded-3xl bg-surface pb-2">
      <h2 className="px-4 pb-1 pt-3">{titulo}</h2>
      {tabla}
    </section>
  );
}

export function EntregasBelen({
  activa,
  refresco = 0,
  onAbrir,
}: {
  activa: boolean;
  /** Sube cada vez que la pantalla se refresca sola: se vuelve a pedir. */
  refresco?: number;
  onAbrir: (codigo: string) => void;
}) {
  const [pedidos, setPedidos] = useState<PedidoEntregaBelen[] | null>(null);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);
  const [filtros, setFiltros] = useState(INICIAL);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    if (!activa) return;
    const ctl = new AbortController();
    void Promise.resolve().then(async () => {
      if (ctl.signal.aborted) return;
      setCargando(true);
      setError("");
      try {
        const r = await fetch("/api/vista-belen?entregas=1", { cache: "no-store", signal: ctl.signal });
        if (r.status === 401) { window.location.href = "/entrar"; return; }
        if (!r.ok) throw new Error("No se pudo cargar la lista de pedidos. Prueba otra vez.");
        const datos = await r.json() as { pedidos: PedidoEntregaBelen[] };
        if (!ctl.signal.aborted) setPedidos(datos.pedidos);
      } catch (e) { if (!ctl.signal.aborted) setError((e as Error).message); }
      finally { if (!ctl.signal.aborted) setCargando(false); }
    });
    return () => ctl.abort();
  }, [activa, intento, refresco]);

  const hoy = hoyEnOficina();
  const filas = useMemo(() => filtrarEntregas(pedidos ?? [], filtros), [pedidos, filtros]);
  const grupos = useMemo(
    () => agruparEntregas(filas, hoy).map((g) => (g.id === "atrasados" ? { ...g, pedidos: [...g.pedidos].reverse() } : g)),
    [filas, hoy],
  );
  const cambiar = useCallback((cambios: Partial<FiltrosEntregasBelen>) => setFiltros((f) => ({ ...f, ...cambios })), []);

  return (
    <main hidden={!activa} role="tabpanel" id="panel-entregas" aria-labelledby="pestana-entregas" className="mx-auto w-full max-w-[1320px] px-4 pb-8 pt-3">
      <div className="mb-1 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">Pedidos por fecha solicitada</h1>
        <button type="button" disabled={cargando} onClick={() => setIntento((n) => n + 1)} className={`ml-auto ${BOTON}`}>
          {cargando ? "Actualizando…" : "Actualizar"}
        </button>
      </div>
      <p className="mb-3 text-[13px] text-text-muted">
        Las OF con alguna tarea por acabar y el pedido sin entregar (ni detenidas ni finalizadas), por la fecha que pidió el cliente. Pincha una para abrir su pedido.
      </p>
      <div className="mb-3 flex flex-wrap items-end gap-2.5">
        <CampoBuscar valor={filtros.texto} onCambiar={(texto) => cambiar({ texto })} pista="Pedido, OF, cliente, artículo, rotulación…" />
        <Seleccion
          etiqueta="Delegación"
          valor={filtros.delegacion}
          opciones={[["", "Todas"], ...(Object.entries(DELEGACIONES) as Array<[FiltrosEntregasBelen["delegacion"], string]>)]}
          onCambiar={(delegacion) => cambiar({ delegacion })}
        />
        <FiltroFechas etiqueta="Fecha solicitada" desde={filtros.desde} hasta={filtros.hasta} onCambiar={(desde, hasta) => cambiar({ desde, hasta })} />
        {!sonIniciales(filtros) && <BotonLimpiar onClick={() => setFiltros(INICIAL)} />}
      </div>
      {error && <p role="alert" className="mb-3 text-sm text-error">{error} <button type="button" onClick={() => setIntento((n) => n + 1)} className="underline">Reintentar</button></p>}
      <p role="status" className="mb-2 px-1 text-[13px] text-text-muted">
        {pedidos === null ? (cargando ? "Cargando…" : "") : `${filas.length} de ${pedidos.length} OF · ${new Set(filas.map((f) => f.codigo)).size} pedidos`}
      </p>
      {pedidos !== null && filas.length === 0 && <p className="px-1 text-sm text-text-muted">No hay ninguna OF que coincida con los filtros.</p>}
      {filas.length > 0 && (
        <div className="flex flex-col gap-2.5" aria-busy={cargando}>
          {grupos.map((g) => (
            <TarjetaGrupo key={g.id} grupo={g} hoy={hoy} onAbrir={onAbrir} />
          ))}
        </div>
      )}
    </main>
  );
}
