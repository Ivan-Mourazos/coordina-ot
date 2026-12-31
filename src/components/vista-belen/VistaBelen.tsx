"use client";

import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import type { PedidoEncontrado } from "@/lib/buscador";
import { esRangoFecha, interpretarBusqueda, RANGOS_FECHA, type RangoFecha } from "@/lib/codigo-busqueda";
import { fechaCorta, type PedidoBelen } from "@/lib/vista-belen";
import { esIdLista, filasALaVista, FILTRO_LISTA_INICIAL, LISTAS_BELEN, type FilaLista, type FiltroLista, type IdLista } from "@/lib/vista-belen-listas";
import { crearTurnos } from "@/lib/turnos";
import { Logo } from "../Logo";
import { useVersionNueva, VersionNueva } from "../VersionNueva";
import { PedidoBelenView } from "./PedidoBelen";
import { TablaListaBelen, type CargaLista } from "./ListaBelen";
import { InicioBelen } from "./InicioBelen";
import { EntregasBelen } from "./EntregasBelen";
import { usePestanasOrdenables } from "./usePestanasOrdenables";
import { usePildoraVertical } from "./usePildoraVertical";
import { AvisosBelen } from "./AvisosBelen";
import { IconoHerramienta } from "./IconoHerramienta";
import { enGrupos, grupoDe } from "@/lib/herramientas-belen";
import { DELEGACION_SERIE, hoyISO } from "@/lib/types";
import { useFueraHoy } from "../useFueraHoy";
import { FueraHoyTira } from "../Disponibilidad";
import { PanelNovedades } from "../PanelNovedades";
import { useNovedades } from "@/lib/useNovedades";
import { ULTIMA } from "@/lib/novedades";
import { MenuProduccion } from "./MenuProduccion";

// ─── La pantalla de Belén Alamancos (Producción) ─────────────────────────────
// Hecha a su medida (09/11/2026): no es la de Producción en general, cada
// compañero tendrá la suya. Lo que más usa es buscar un pedido, así que entra
// con el cursor en el buscador; las pestañas son las hojas de sus Excels que
// pidió primero. Pensada para monitores pequeños (1280-1366 px): nada de
// anchos mínimos grandes y la letra menuda donde no se lee de lejos.
//
// NAVEGACIÓN (Iván, 10/11/2026: «necesitamos un botón de volver atrás o que
// funcione el del ratón»). Manda la dirección de la página:
//   ?pedido=AR.…[&of=…]                 un pedido abierto
//   ?q=texto[&fecha=mes|…]              la lista de pedidos que encajan
//   ?vista=comprobaciones&lista=…       una lista de comprobación
//   ?vista=entregas                     pedidos por fecha de entrega
//   (nada)                              el buscador vacío
// Cada paso que da ella se apunta en el historial del navegador, así que el
// «atrás» del ratón, el del navegador, Alt+← y el «← Volver» hacen lo mismo:
// abrir un pedido desde una lista y volver deja otra vez en esa lista.

// Accesos al inicio, las comprobaciones y los pedidos por entrega. Cada
// herramienta también se puede abrir desde su tarjeta en la portada.
type Pestana = "pedido" | "comprobaciones" | "entregas";

const PESTANAS: { id: Pestana; label: string }[] = [
  { id: "pedido", label: "Inicio" },
  { id: "comprobaciones", label: "Comprobaciones" },
  { id: "entregas", label: "Por fecha solicitada" },
];

type Estado =
  | { tipo: "vacio" }
  | { tipo: "buscando" }
  | { tipo: "elegir"; pedidos: PedidoEncontrado[] }
  | { tipo: "nada"; q: string; rango?: RangoFecha }
  | { tipo: "pedido"; pedido: PedidoBelen; ofResaltada: string | null; abrirNotas: boolean; version: number; actualizando?: boolean }
  | { tipo: "error"; mensaje: string };

/** Lo que se apunta en el historial con cada paso, para saber si «Volver»
 *  tiene adónde volver dentro de esta pantalla. */
interface PasoHistorial {
  belen: true;
  /** Cuántos pasos se han dado dentro de la pantalla hasta este. */
  n: number;
}

async function pedirJson<T>(url: string, senal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal: senal, cache: "no-store" });
  if (r.status === 401) {
    // La sesión caducó: a entrar otra vez.
    window.location.href = "/entrar";
    throw new Error("Sin sesión");
  }
  const json = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(json.error ?? "No se pudo leer RPS");
  return json;
}

/** Cada cuánto se refresca sola la pantalla (listas, pedidos por fecha y el
 *  pedido abierto) mientras está a la vista. Belén, 12/11/2026: «que se
 *  actualice de vez en cuando, y a mayores el botón». Las listas se
 *  recalculan en el servidor como mucho cada 2 min, así que más a menudo no
 *  traería nada nuevo. */
const REFRESCO_MS = 5 * 60_000;
/** Las listas se piden de tres en tres: con HTTP/1.1 el navegador solo abre 6
 *  conexiones por web, y las 20 a la vez dejaban esperando al pedido. */
const peticionesDeListas = crearTurnos(3);

const pasoActual = (): number => {
  const s = history.state as Partial<PasoHistorial> | null;
  return s?.belen ? (s.n ?? 0) : 0;
};

export function VistaBelen({
  nombre,
  miId = null,
  conDisponibilidad = false,
}: {
  nombre: string;
  miId?: string | null;
  /** Bizneo conectado: arriba sale quién falta hoy. */
  conDisponibilidad?: boolean;
}) {
  const fueraHoy = useFueraHoy(conDisponibilidad);
  const [pestana, setPestana] = useState<Pestana>("pedido");
  // null = la primera de SU orden de listas (usePestanasOrdenables).
  const [listaElegida, setLista] = useState<IdLista | null>(null);
  const ordenListas = usePestanasOrdenables(`coordina.belen.pestanas-listas:${miId ?? "local"}`, LISTAS_BELEN, { grupoDe, vertical: true });
  // La primera de la columna: el primer grupo con listas, en SU orden.
  const lista: IdLista = listaElegida ?? enGrupos(ordenListas.items)[0].items[0].id;
  const listaRef = useRef(lista);
  const [listas, setListas] = useState<Partial<Record<IdLista, CargaLista>>>({});
  // La píldora de la columna se vuelve a medir al cambiar de lista, de orden o
  // al volver a la pestaña (la columna se monta de nuevo).
  const pildoraListas = usePildoraVertical<HTMLElement>(`${pestana}|${lista}|${ordenListas.items.map((x) => x.id).join(",")}`);
  // Los filtros y el orden de cada lista viven aquí y no en la tabla: la tabla
  // se desmonta al abrir un pedido y, al volver, los perdía (Belén, 12/11/2026).
  const [filtros, setFiltros] = useState<Partial<Record<IdLista, FiltroLista>>>({});
  // Sube para que «Pedidos por fecha solicitada» se vuelva a pedir.
  const [refresco, setRefresco] = useState(0);
  // Novedades de la web (Iván, 17/11/2026): las de Producción y las de todos.
  // Las de otros apartados salen plegadas y no cuentan.
  const novedades = useNovedades(miId, "produccion");
  const [q, setQ] = useState("");
  // La fecha con que se acota la lista de resultados (sale en la dirección).
  const [rango, setRango] = useState<RangoFecha>("todo");
  const [estado, setEstado] = useState<Estado>({ tipo: "vacio" });
  // Lo último pintado, para que «Actualizar» sepa qué pedido volver a pedir.
  const estadoRef = useRef(estado);
  useEffect(() => {
    estadoRef.current = estado;
  }, [estado]);
  const caja = useRef<HTMLInputElement>(null);
  const enCurso = useRef<AbortController | null>(null);

  // ── Las listas: se piden TODAS al entrar, por detrás ────────────────────────
  // Antes cada una se pedía al pinchar en ella, y los números de los botones
  // salían a medida que se visitaban (Iván: «tuve que ir pestaña por pestaña»).
  /** `forzar` = el botón «Actualizar»: el servidor recalcula aunque tenga
   *  algo reciente. Lo automático se conforma con lo guardado. */
  const cargarLista = useCallback(async (id: IdLista, forzar = false) => {
    setListas((ls) => ({ ...ls, [id]: ls[id]?.tipo === "listo" ? { ...ls[id], actualizando: true } : { tipo: "cargando" } }));
    try {
      const pedir = () => pedirJson<{ filas: FilaLista[]; calculadaAt: string }>(
        `/api/vista-belen?lista=${id}${forzar ? "&forzar=1" : ""}`,
      );
      // «Actualizar» no espera turno.
      const { filas, calculadaAt } = await (forzar ? pedir() : peticionesDeListas.pedir(id, pedir));
      setListas((ls) => ({ ...ls, [id]: { tipo: "listo", filas, calculadaAt } }));
    } catch (e) {
      setListas((ls) => ({ ...ls, [id]: { tipo: "error", mensaje: (e as Error).message } }));
    }
  }, []);

  /** Todas, empezando por la que está abierta. */
  const cargarListas = useCallback(() => {
    const abierta = listaRef.current;
    void cargarLista(abierta);
    LISTAS_BELEN.forEach((l) => l.id !== abierta && void cargarLista(l.id));
  }, [cargarLista]);

  useEffect(() => {
    // Fuera del cuerpo del efecto: cargarLista pinta «Cargando» al momento.
    void Promise.resolve().then(cargarListas);
  }, [cargarListas]);
  // Al abrir una que aún espera turno, pasa delante. También al entrar: su
  // orden guardado llega después de pedirlas y puede cambiar cuál es la primera.
  useEffect(() => {
    listaRef.current = lista;
    peticionesDeListas.adelantar(lista);
  }, [lista]);

  // ── Pedidos ────────────────────────────────────────────────────────────────
  const mostrarPedido = useCallback(async (codigo: string, ofResaltada: string | null, abrirNotas = false) => {
    enCurso.current?.abort();
    const ctl = new AbortController();
    enCurso.current = ctl;
    setEstado({ tipo: "buscando" });
    try {
      const { pedido } = await pedirJson<{ pedido: PedidoBelen | null }>(
        `/api/vista-belen?pedido=${encodeURIComponent(codigo)}`,
        ctl.signal,
      );
      if (ctl.signal.aborted) return;
      setEstado(pedido ? { tipo: "pedido", pedido, ofResaltada, abrirNotas, version: 0 } : { tipo: "nada", q: codigo });
      // En la caja queda el código entero: escribió «4716» y ve AR.26.04716.
      if (pedido) {
        setQ(pedido.codigo);
      }
    } catch (e) {
      if (!ctl.signal.aborted) setEstado({ tipo: "error", mensaje: (e as Error).message });
    }
  }, []);

  /** Vuelve a leer de RPS el pedido abierto (OF, tareas, bultos…) sin quitar
   *  la pantalla ni cambiar de pestaña. Belén, 11/11/2026: «por si hace un
   *  cambio de los bultos o lo que sea, que aparezca al actualizar». La
   *  versión nueva hace que documentos, tiempos y material se pidan otra vez. */
  const actualizarPedido = useCallback(async () => {
    const actual = estadoRef.current;
    if (actual.tipo !== "pedido") return;
    setEstado({ ...actual, actualizando: true });
    try {
      const { pedido } = await pedirJson<{ pedido: PedidoBelen | null }>(
        `/api/vista-belen?pedido=${encodeURIComponent(actual.pedido.codigo)}`,
        new AbortController().signal,
      );
      setEstado((e) =>
        e.tipo === "pedido" && e.pedido.codigo === actual.pedido.codigo
          ? { ...e, pedido: pedido ?? e.pedido, version: e.version + 1, actualizando: false }
          : e,
      );
    } catch {
      setEstado((e) => (e.tipo === "pedido" ? { ...e, actualizando: false } : e));
    }
  }, []);

  // ── Se actualiza sola cada REFRESCO_MS, solo si la pestaña está a la vista;
  // al volver a ella tras un rato, también.
  useEffect(() => {
    let ultima = Date.now();
    const refrescar = () => {
      if (document.visibilityState !== "visible" || Date.now() - ultima < REFRESCO_MS - 5_000) return;
      ultima = Date.now();
      // Primero el pedido abierto, que es lo que se está mirando.
      void actualizarPedido().finally(() => {
        cargarListas();
        setRefresco((n) => n + 1);
      });
    };
    const reloj = window.setInterval(refrescar, REFRESCO_MS);
    document.addEventListener("visibilitychange", refrescar);
    return () => {
      window.clearInterval(reloj);
      document.removeEventListener("visibilitychange", refrescar);
    };
  }, [cargarListas, actualizarPedido]);

  const setFiltroLista = useCallback(
    (accion: SetStateAction<FiltroLista>) =>
      setFiltros((fs) => {
        const actual = fs[lista] ?? FILTRO_LISTA_INICIAL;
        return { ...fs, [lista]: typeof accion === "function" ? accion(actual) : accion };
      }),
    [lista],
  );

  /** Lleva la pantalla a lo que dice la dirección. Lo usa todo: los clics
   *  (después de apuntar el paso), el «atrás» y el recargar la página. */
  const aplicarUrl = useCallback(async () => {
    const p = new URLSearchParams(window.location.search);
    if (p.get("vista") === "entregas") {
      enCurso.current?.abort();
      setPestana("entregas");
      return;
    }
    if (p.get("vista") === "comprobaciones") {
      enCurso.current?.abort();
      setPestana("comprobaciones");
      const l = p.get("lista");
      if (esIdLista(l)) setLista(l);
      return;
    }
    setPestana("pedido");
    const pedido = p.get("pedido");
    if (pedido) return mostrarPedido(pedido, p.get("of"), p.get("detalle") === "notas");
    const texto = p.get("q");
    if (!texto) {
      enCurso.current?.abort();
      setEstado({ tipo: "vacio" });
      setQ("");
      return;
    }
    setQ(texto);
    const fecha = p.get("fecha");
    const rangoUrl: RangoFecha = esRangoFecha(fecha) ? fecha : "todo";
    setRango(rangoUrl);
    enCurso.current?.abort();
    const ctl = new AbortController();
    enCurso.current = ctl;
    setEstado({ tipo: "buscando" });
    try {
      const { pedidos } = await pedirJson<{ pedidos: PedidoEncontrado[] }>(
        `/api/vista-belen?q=${encodeURIComponent(texto)}${rangoUrl === "todo" ? "" : `&fecha=${rangoUrl}`}`,
        ctl.signal,
      );
      if (ctl.signal.aborted) return;
      // Acotando por fecha no se abre solo: así se ve qué ha quedado y se
      // puede cambiar de fecha sin perder la lista.
      if (pedidos.length === 1 && rangoUrl === "todo") {
        // Uno solo: se abre, y la búsqueda no se queda como paso intermedio
        // (volver desde el pedido lleva a donde estaba antes de buscar).
        const que = interpretarBusqueda(texto, new Date().getFullYear());
        const params = new URLSearchParams({ pedido: pedidos[0].codigo });
        if (que.tipo === "of") params.set("of", que.codigo);
        history.replaceState(history.state, "", `?${params}`);
        return mostrarPedido(pedidos[0].codigo, que.tipo === "of" ? que.codigo : null);
      }
      setEstado(pedidos.length ? { tipo: "elegir", pedidos } : { tipo: "nada", q: texto, rango: rangoUrl });
    } catch (e) {
      if (!ctl.signal.aborted) setEstado({ tipo: "error", mensaje: (e as Error).message });
    }
  }, [mostrarPedido]);

  /** Un paso nuevo: se apunta en el historial y se aplica. `reemplazar` para
   *  lo que no merece un «atrás» propio (cambiar de lista). */
  const navegar = useCallback(
    (params: Record<string, string>, { reemplazar = false } = {}) => {
      const busqueda = new URLSearchParams(params).toString();
      const url = busqueda ? `?${busqueda}` : window.location.pathname;
      if (reemplazar) history.replaceState(history.state, "", url);
      else history.pushState({ belen: true, n: pasoActual() + 1 } satisfies PasoHistorial, "", url);
      void aplicarUrl();
    },
    [aplicarUrl],
  );

  useEffect(() => {
    // Al recargar, se queda donde estaba; con «atrás» y «adelante», igual.
    void Promise.resolve().then(aplicarUrl);
    const alVolver = () => void aplicarUrl();
    window.addEventListener("popstate", alVolver);
    // Al salir de la pantalla, lo que esté pidiendo ya no le importa a nadie.
    const peticiones = enCurso;
    return () => {
      window.removeEventListener("popstate", alVolver);
      peticiones.current?.abort();
    };
  }, [aplicarUrl]);

  const buscar = (escrito: string) => {
    const term = escrito.trim();
    // Buscar sin nada escrito lleva al inicio, como pinchar en el logo.
    if (!term) {
      irAlInicio();
      return;
    }
    const que = interpretarBusqueda(term, new Date().getFullYear());
    // Un código entero va directo al pedido, sin pasar por la lista: es el
    // caso de casi siempre y así se ahorra un viaje a RPS.
    if (que.tipo === "pedido" && que.exactos.length === 1 && que.prefijos.length === 0) {
      navegar({ pedido: que.exactos[0] });
    } else {
      navegar({ q: term });
    }
  };

  const grande = pestana === "pedido" && estado.tipo === "vacio";

  /** La página de inicio (buscador grande y herramientas). Si ya
   *  está ahí no apunta otro paso en el historial. */
  const irAlInicio = () => {
    if (pestana === "pedido" && estado.tipo === "vacio") return caja.current?.focus();
    navegar({});
  };

  const volver = () => {
    if (pasoActual() > 0) history.back();
    else navegar({});
  };

  const irAPestana = (p: Pestana) => {
    if (p === "pedido") { irAlInicio(); return; }
    if (p === pestana) return;
    if (p === "comprobaciones") navegar({ vista: "comprobaciones", lista });
    else if (p === "entregas") navegar({ vista: "entregas" });
  };

  const versionNueva = useVersionNueva("produccion");

  const salir = async () => {
    await fetch("/api/sesion", { method: "DELETE" }).catch(() => {});
    window.location.href = "/";
  };

  return (
    <div className="min-h-full">
      {/* La misma cabecera que el tablero de OT (Iván, 30/11/2026): `cabecera-ot`
          le da el fondo de la página, los botones con contorno fino y las
          pestañas sin carril (app/hero.css). El logo lleva «PR». */}
      <header className="glass-header cabecera-ot sticky top-0 z-30 flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2.5">
        {/* El logo lleva al inicio, como en cualquier web. */}
        <button
          type="button"
          onClick={irAlInicio}
          aria-label="Ir al inicio"
          title="Ir al inicio"
          className="-my-3 shrink-0 rounded-lg transition-transform active:scale-[.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none"
        >
          <Logo siglas="PR" />
        </button>
        <div
          role="tablist"
          aria-label="Secciones"
          className="tira-3d tira-cabecera glass-chip inline-flex flex-wrap rounded-lg p-[3px]"
          onKeyDown={(e) => {
            const i = PESTANAS.findIndex((p) => p.id === pestana);
            let destino: number | null = null;
            if (e.key === "ArrowRight") destino = (i + 1) % PESTANAS.length;
            else if (e.key === "ArrowLeft") destino = (i - 1 + PESTANAS.length) % PESTANAS.length;
            else if (e.key === "Home") destino = 0;
            else if (e.key === "End") destino = PESTANAS.length - 1;
            if (destino === null) return;
            e.preventDefault();
            irAPestana(PESTANAS[destino].id);
            document.getElementById(`pestana-${PESTANAS[destino].id}`)?.focus();
          }}
        >
          {PESTANAS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              id={`pestana-${p.id}`}
              aria-selected={p.id === pestana}
              aria-controls={`panel-${p.id}`}
              tabIndex={p.id === pestana ? 0 : -1}
              onClick={() => irAPestana(p.id)}
              className={`flex h-9 shrink-0 items-center whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus min-[1440px]:px-3.5 ${
                p.id === pestana
                  ? "pestana-activa"
                  : "text-text-muted hover:bg-[var(--glass-highlight)] hover:text-text"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <AvisosBelen miId={miId} onAbrir={(pedido) => navegar({ pedido, detalle: "notas" })} />
          <MenuProduccion
            miId={miId}
            nombre={nombre}
            novedadesSinLeer={novedades.pendientes}
            fechaUltimaNovedad={ULTIMA ? novedades.fechas[ULTIMA] : undefined}
            onVerNovedades={novedades.abrir}
            onSalir={() => void salir()}
          />
        </div>
      </header>
      {novedades.abierta && (
        <PanelNovedades fechas={novedades.fechas} perfil="produccion" nuevos={novedades.nuevos} onCerrar={novedades.cerrar} />
      )}

      {pestana === "pedido" ? (
        <main role="tabpanel" id="panel-pedido" aria-labelledby="pestana-pedido" className="mx-auto w-full max-w-[1320px] px-4 pb-8 pt-3">
          {/* Quién falta hoy (Bizneo): sin quién teletrabaja, a Producción solo
              le importa quién no está. Si no falta nadie no ocupa sitio. */}
          <FueraHoyTira fuera={fueraHoy} hoy={hoyISO()} conTeletrabajo={false} className="mb-3" />
          {/* En el inicio el buscador es lo principal (Iván, 10/11/2026): grande,
              centrado, sin tarjeta, solo sobre el fondo. Con un pedido abierto vuelve a ser una
              barra compacta, para no quitarle sitio a la ficha. */}
          <div
            className={
              grande
                ? "relative mb-6 flex flex-col items-center px-6 pt-6"
                : "mb-3 flex flex-wrap items-center gap-2"
            }
          >
            {/* En la portada no hay a dónde volver: se sale con las pestañas. */}
            {!grande && (
              <button
                type="button"
                onClick={volver}
                title="Volver a lo de antes (también con el botón «atrás» del ratón o Alt+←)"
                className={`rounded-full bg-[var(--hero-relleno)] px-3.5 text-sm font-semibold text-text transition-[transform,background-color] hover:bg-[var(--hero-relleno-encima)] active:scale-[.97] motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                  grande ? "absolute left-4 top-4 h-9" : "h-10"
                }`}
              >
                ← Volver
              </button>
            )}
            {grande && <h1 className="mb-3 text-[20px] font-bold">¿Qué pedido buscas?</h1>}
            <form
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                buscar(q);
              }}
              className={`flex items-center gap-2 ${grande ? "w-full max-w-2xl" : "min-w-72 max-w-xl flex-1"}`}
            >
              <label className="relative flex-1">
                <span className="sr-only">Buscar pedido, OF o cliente</span>
                {grande && (
                  <svg
                    aria-hidden
                    viewBox="0 0 24 24"
                    className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-text-muted"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-3.5-3.5" />
                  </svg>
                )}
                <input
                  ref={caja}
                  // Lo primero que hace al entrar es buscar: el cursor ya está ahí.
                  autoFocus
                  autoComplete="off"
                  type="text"
                  enterKeyHint="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Pedido (4716, 26.04716…), OF o cliente"
                  className={`campo-hundido w-full text-text outline-none placeholder:text-text-muted ${
                    grande ? "h-14 rounded-[14px]! pl-12 pr-4 text-[18px]" : "h-10 rounded-[14px]! px-3 text-[15px]"
                  }`}
                />
              </label>
              <button
                type="submit"
                className={`rounded-full bg-brand-400 font-semibold text-brand-950 transition-transform active:scale-[.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none ${
                  grande ? "h-14 px-7 text-[16px]" : "h-10 px-4 text-sm"
                }`}
              >
                Buscar
              </button>
            </form>
          </div>
          {(estado.tipo === "elegir" || (rango !== "todo" && (estado.tipo === "nada" || estado.tipo === "buscando"))) && (
            <FiltroFecha
              rango={rango}
              onCambiar={(r) => {
                // Lo buscado, no lo que haya en la caja ahora (puede haberlo tocado).
                const buscado = new URLSearchParams(window.location.search).get("q") ?? q;
                navegar(r === "todo" ? { q: buscado } : { q: buscado, fecha: r }, { reemplazar: true });
              }}
            />
          )}
          <ResultadoBusqueda estado={estado} miId={miId} onElegir={(codigo) => navegar({ pedido: codigo })} onActualizar={() => void actualizarPedido()} />
          {estado.tipo === "vacio" && (
            <InicioBelen
              miId={miId}
              listas={listas}
              onAbrir={(id) => navegar(id === "entregas" ? { vista: "entregas" } : { vista: "comprobaciones", lista: id })}
            />
          )}
        </main>
      ) : pestana === "comprobaciones" ? (
        <main role="tabpanel" id="panel-comprobaciones" aria-labelledby="pestana-comprobaciones" className="mx-auto w-full max-w-[1320px] px-4 pb-8 pt-3">
          {/* Las listas por temas, en una columna a la izquierda (Iván,
              12/11/2026: con catorce, tres filas de pestañas eran un lío).
              Se ordenan arrastrando dentro de su grupo. En pantallas
              estrechas la columna se pone encima. */}
          <div className="grid items-start gap-4 lg:grid-cols-[14rem_minmax(0,1fr)]">
          {/* `isolate` + píldora en z-index -1: queda bajo los botones y sobre
              el fondo de la tarjeta. La misma píldora que las pestañas de
              arriba, deslizándose de una lista a otra. */}
          <nav
            ref={pildoraListas.contenedor}
            aria-label="Listas de comprobación"
            className="tarjeta-of relative isolate self-start rounded-3xl bg-surface p-2 lg:sticky lg:top-16"
          >
            {pildoraListas.estilo && (
              <span
                aria-hidden
                className="pointer-events-none absolute left-0 top-0 -z-10 rounded-2xl bg-[var(--hero-relleno-encima)] shadow-[var(--hero-sombra-pildora)]"
                style={pildoraListas.estilo}
              />
            )}
            {enGrupos(ordenListas.items).map((g) => (
              <div key={g.id} role="group" aria-label={g.label} className="mb-1 space-y-0.5 last:mb-0">
                <p className="px-2.5 pb-0.5 pt-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-text-muted">{g.label}</p>
                {g.items.map((l) => {
                  const i = ordenListas.items.indexOf(l);
                  const c = listas[l.id];
                  const cuenta = c?.tipo === "listo" ? filasALaVista(c.filas, l).length : null;
                  const activa = l.id === lista;
                  return (
                    <button
                      key={l.id}
                      {...ordenListas.propsDe(l.id, i)}
                      type="button"
                      aria-current={activa ? "page" : undefined}
                      title={`${l.explica}\n\nArrastra para cambiar el orden dentro de «${g.label}».`}
                      onClick={() => navegar({ vista: "comprobaciones", lista: l.id }, { reemplazar: true })}
                      // Mismo grosor activa o no: en negrita los rótulos largos
                      // pasaban a otra línea y la columna daba un salto.
                      className={`flex w-full items-center gap-2.5 rounded-2xl px-2 py-1.5 text-left text-[13px] font-semibold leading-tight transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                        activa
                          ? `text-text ${pildoraListas.estilo ? "" : "bg-[var(--hero-relleno-encima)]"}`
                          : "text-text-muted hover:bg-[var(--hero-relleno)] hover:text-text"
                      } ${ordenListas.claseArrastre(l.id)}`}
                    >
                      <IconoHerramienta id={l.id} tam="sm" />
                      <span className="min-w-0 flex-1">{l.label}</span>
                      <span
                        className={`min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold tabular-nums ${
                          cuenta !== null && cuenta > 0
                            ? "bg-amber-500/20 text-amber-900 dark:text-amber-200"
                            : "bg-[var(--hero-relleno)] text-text-muted"
                        }`}
                      >
                        {cuenta !== null ? cuenta : c?.tipo === "error" ? "!" : "…"}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="min-w-0">
          <TablaListaBelen
            key={lista}
            lista={lista}
            carga={listas[lista] ?? { tipo: "cargando" }}
            filtro={filtros[lista] ?? FILTRO_LISTA_INICIAL}
            setFiltro={setFiltroLista}
            onActualizar={() => void cargarLista(lista, true)}
            onAbrir={(pedido, of) => navegar(of ? { pedido, of } : { pedido })}
          />
          </div>
          </div>
        </main>
      ) : null}
      <EntregasBelen activa={pestana === "entregas"} refresco={refresco} onAbrir={(pedido) => navegar({ pedido })} />
      {/* Se ha desplegado con la pestaña abierta: el mismo aviso que en OT. */}
      {versionNueva && versionNueva.length > 0 && <VersionNueva cambios={versionNueva} />}
    </div>
  );
}

function ResultadoBusqueda({
  estado,
  onElegir,
  onActualizar,
  miId,
}: {
  estado: Estado;
  onElegir: (codigo: string) => void;
  onActualizar: () => void;
  miId: string | null;
}) {
  switch (estado.tipo) {
    case "vacio":
      return null;
    case "buscando":
      return <p className="text-sm text-text-muted" aria-live="polite">Buscando…</p>;
    case "nada":
      return (
        <p className="text-sm text-text-muted" aria-live="polite">
          No hay ningún pedido que encaje con «{estado.q}»
          {estado.rango && estado.rango !== "todo"
            ? ` en «${RANGOS_FECHA.find((r) => r.id === estado.rango)?.rotulo.toLowerCase()}»`
            : ""}
          .
        </p>
      );
    case "error":
      return (
        <p className="text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {estado.mensaje}
        </p>
      );
    case "elegir":
      return (
        <ul className="flex max-w-3xl flex-col gap-1.5" aria-label="Pedidos encontrados">
          {estado.pedidos.map((p) => (
            <li key={p.codigo}>
              <button
                type="button"
                onClick={() => onElegir(p.codigo)}
                className="tarjeta-of flex w-full items-baseline gap-3 rounded-2xl bg-surface px-4 py-2 text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                <span className="font-bold tabular-nums">{p.codigo}</span>
                {p.codigo.startsWith("SA.") || p.codigo.startsWith("BE.") ? (
                  <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-text-muted">
                    {DELEGACION_SERIE[p.codigo.slice(0, 2) as "SA" | "BE"]}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1 truncate">{p.cliente}</span>
                {p.fecha && (
                  <span className="text-xs tabular-nums text-text-muted">{fechaCorta(p.fecha)}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      );
    case "pedido":
      return (
        <PedidoBelenView
          key={`${estado.pedido.codigo}:${estado.abrirNotas}`}
          pedido={estado.pedido}
          ofResaltada={estado.ofResaltada}
          miId={miId}
          abrirNotas={estado.abrirNotas}
          version={estado.version}
          actualizando={!!estado.actualizando}
          onActualizar={onActualizar}
        />
      );
  }
}

/** Acotar la lista de resultados por la fecha del pedido, como el filtro
 *  «Fecha pedido» de RPS (Belén, 18/11/2026). Cambiarla no apunta un paso
 *  nuevo en el historial: «atrás» sigue llevando a antes de buscar. */
function FiltroFecha({ rango, onCambiar }: { rango: RangoFecha; onCambiar: (r: RangoFecha) => void }) {
  return (
    <div role="group" aria-label="Fecha del pedido" className="tira-3d glass-chip mb-2 inline-flex flex-wrap rounded-lg p-[3px]">
      {RANGOS_FECHA.map(({ id, rotulo }) => (
        <button
          key={id}
          type="button"
          aria-pressed={rango === id}
          onClick={() => onCambiar(id)}
          className={`h-7 rounded-md px-3 text-[12.5px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hero-anillo)] ${
            rango === id ? "pestana-activa" : "text-text-muted hover:text-text"
          }`}
        >
          {rotulo}
        </button>
      ))}
    </div>
  );
}
