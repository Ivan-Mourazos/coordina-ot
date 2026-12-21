"use client";

import { AvisoLonaSinComprobar, AvisoStockPase, elegirCorreoStock } from "./AvisoStockPase";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { EstadoOF, OF, Operario, Pedido, Rol } from "@/lib/types";
import { puedeTraspasarAutor } from "@/lib/traspaso";
import { estaAtrasado, hoyISO } from "@/lib/types";
import { ROL } from "@/lib/estado";
import { Logo } from "./Logo";
import { ViewSwitcher, VISTAS, type Vista } from "./ViewSwitcher";
import { FilterBar, type VistaFiltrable } from "./FilterBar";
import { ZonaPersonal } from "./ZonaPersonal";
import { facetsQueReviso, type FacetRevision } from "@/lib/revision";
import { partirEquipo, type ItemCarga } from "@/lib/equipo";
import { FaseFlyout } from "./FaseFlyout";
import { Bandeja, type Agrupacion } from "./Bandeja";
import { Select } from "./Select";
import { BotonArriba } from "./BotonArriba";
import { ListaView } from "./ListaView";
import { RevisionView } from "./RevisionView";
import { VisitasCotView } from "./VisitasCotView";
import { EquipoView } from "./EquipoView";
import { useFueraHoy } from "./useFueraHoy";
import { textoFuera } from "./Disponibilidad";
import { RectificadosView } from "./RectificadosView";
import { SolicitudesView } from "./SolicitudesView";
import { seccionConSolicitudes } from "@/lib/solicitudes";
import { pendientesDe, seccionConRectificados, type Rectificado } from "@/lib/rectificados";
import { HistorialView, FILTROS_HISTORIAL_INICIALES, type FiltrosHistorial } from "./HistorialView";
import { MetricasView } from "./MetricasView";
import { MetricasEquipoView } from "./MetricasEquipoView";
import { PanelNovedades } from "./PanelNovedades";
import { PanelGuiaRevision } from "./PanelGuiaRevision";
import { PanelImpresoras } from "./PanelImpresoras";
import { useVersionNueva, VersionNueva } from "./VersionNueva";
import { ULTIMA, type PerfilNovedades } from "@/lib/novedades";
import { useNovedades } from "@/lib/useNovedades";
import { Drawer } from "./Drawer";
import type { Facet } from "./PedidoCard";
import { OPERARIOS as CATALOGO_OPERARIOS } from "@/lib/mock";
import { useColoresPersona } from "@/lib/useColoresPersona";
import { SECCIONES, SECCION_POR_DEFECTO, esSeccionId, type SeccionId } from "@/lib/secciones";
import { SeccionEnObras } from "./SeccionEnObras";
import { IdentityGate } from "./IdentityGate";
import type { Yo } from "./LoginGate";
import { SoloLecturaNotasProvider, SoloLecturaProvider } from "./SoloLectura";
import { esSoloLectura, puedeEscribirNotas, puedeVerComoDireccion, puedeVerMetricasEquipo } from "@/lib/personas";
import { ConfirmDialog } from "./ConfirmDialog";
import { CasillaFila } from "./CasillaFila";
import { MiFichaje } from "./MiFichaje";
import { TecnicoCard } from "./TecnicoCard";
import { Notificaciones } from "./Notificaciones";
import { Herramientas } from "./Herramientas";
import { BuscadorGlobal } from "./BuscadorGlobal";
import { HistorialDrawer } from "./HistorialDrawer";
import { usePersonas } from "./notas/usePersonas";
import { DireccionCasa } from "./DireccionCasa";
import {
  agruparAvisos,
  aplicarDescartes,
  avisosDeOtraSeccion,
  descartesDePedido,
  seccionesVecinas,
  esDescartable,
  identidadAviso,
  type AvisoSuelto,
  type NotifItem,
  avisaParteNuevo,
  avisaPartePasado,
  motivoAviso,
  textoLlano,
  pedidoFueraDelTablero,
  esPedidoFueraDelTablero,
} from "@/lib/notificaciones";
import type { PartePasadoTablero } from "@/lib/data";
import { useHydrated } from "@/lib/useHydrated";
import { useContenidoFluido } from "@/lib/useContenidoFluido";
import { ahoraDelServidor, desfaseDeCabecera, fijarDesfaseServidor } from "@/lib/reloj-servidor";
import { adelantarTiempos, hayTiempoVivo, type FichajePropio } from "@/lib/tiempo-vivo";
import { ACCIONES, accionesDisponibles, aplicarAccion, type AccionOF } from "@/lib/acciones";
import { accionAlFichar } from "@/lib/accion-pedido";
import { crearColaGuardados, type ColaGuardados } from "@/lib/cola-guardados";
import { prepararPaseRevision, solicitarPaseRevision } from "@/lib/pase-revision";
import { faseEnUnaPalabra, ofOcultaDeOT, ofsLlegadasSinDueno, pedidoListoParaPasar, puedePasarAProduccion } from "@/lib/fases-tablero";
import { aprobacionesDelPase, codigosOFDelPase, decidirPaseParcial, ofsDelPaseParcial, puedeDarPorTerminadas, textoRevision } from "@/lib/paso-parcial";
import { avisosTrasCerrarEnRps } from "@/lib/cerrar-of-avisos";
import { marcarComoImpreso, ofsParaImpreso } from "@/lib/impreso";
import { CambiarCorreo, CambiarImpresion } from "./CambiarPlanteamiento";
import { AJUSTES_DE_SERIE, NOTA_MAX, type AjustesImpresion, type EleccionPase } from "@/lib/planteamiento";
import { RepartoImpresion, hayReparto, urlsAMano } from "./RepartoImpresion";
import { impresosAntes, textoCaducidadSecreto, textoAntesDePasar, textoCorreo, textoCorreoAntesDePasar, textoImpresion, yaSePasoAntes, type VistaPlanteamiento } from "@/lib/planteamiento-textos";
import { abrirParaImprimir } from "@/lib/imprimir-pdf";
import {
  FICHAJE_VACIO,
  abierto,
  esFichable,
  fichar,
  pausar,
  previoSegundos,
  rolFichajeDe,
  type Fichaje,
} from "@/lib/fichaje";
import { cambiarRevisor, puedeCambiarRevisor, traspasarAutor } from "@/lib/traspaso";
import { MOTIVO_CAMBIO_REVISOR, type AvisoMovimiento } from "@/lib/avisos";
import { OPERARIO_SISTEMA } from "@/lib/pedido-scan";
import type { NotaPedido } from "@/lib/nota-pedido";
import { animarPaseAProduccion } from "@/lib/paseAnimado";
import {
  FILTROS_INICIALES,
  ORDENES,
  ORDEN_LABEL,
  aplicarFiltros,
  contarCategoriasVisibles,
  detenidosSinAsignar,
  internosSinCoger,
  CLAVES_URL_FILTROS,
  filtrosAParams,
  hayFiltrosActivos,
  internoApartado,
  opcionesDisponibles,
  paramsAFiltros,
  type Filtros,
  type OrdenLista,
} from "@/lib/filtros";

/** Una OF que otra persona cogió antes que tú (409 de /api/estado). */
interface ConflictoAutorOF {
  ofId: string;
  autorId: string;
  nombre: string;
}
type ResultadoGuardado = { ok: true } | { ok: false; conflictos?: ConflictoAutorOF[] };

/** Cada cuánto se pregunta si ha cambiado algo (GET /api/tablero/cambios). Es
 *  un número en memoria del servidor: no toca RPS ni la BD. */
const SONDEO_CAMBIOS_MS = 2_000;

const IDENTITY_KEY = "coordina-operario-id";
/** La sección que se está mirando, si se eligió a mano. */
const SECCION_KEY = "coordina-seccion";

/** Quién está fichando ahora mismo: en qué OF y con qué rol. */
export interface LiveInfo {
  operario: Operario;
  rol: Rol;
  pedido: Pedido;
  of: OF;
  /** ISO. Desde cuándo corre su reloj: el contador de la tarjeta. */
  desde: string;
  /** Ver `FichandoAhora`: lo que ya llevaba, y la parte del tramo. Sumados
   *  sobre TODAS las OF de su reloj, para que el contador sea el de todo lo
   *  que está fichando y no el de la primera OF. */
  previoSeg?: number;
  parte?: number;
  /** Todos los pedidos de su reloj. Con un compañero revisando tres a la vez,
   *  la tarjeta decía solo el primero (Iván, 16/10/2026). `pedido` es el
   *  primero de esta lista. */
  pedidos: Pedido[];
}

/** Vista que pide la URL, si pide alguna.
 *
 *  Acepta TODAS, no solo las que llevan barra de filtros: Historial y
 *  Visitas tienen sus propios filtros pero siguen siendo sitios a los que se
 *  pasa un enlace, y limitarlo a las filtrables hacía que `?v=historial`
 *  aterrizara en Asignar y encima reescribiera la URL. */
function vistaDeUrl(): Vista | null {
  if (typeof window === "undefined") return null;
  const v = new URLSearchParams(window.location.search).get("v");
  return VISTAS.includes(v as Vista) ? (v as Vista) : null;
}

/** La vista cuyos filtros toca leer de la URL. Historial y Visitas no tienen
 *  barra propia en `filtrosPorVista`, así que sus parámetros no van a ninguna
 *  parte — y es correcto: sus filtros son suyos y viven en su componente. */
function filtrableDeUrl(): VistaFiltrable {
  const v = vistaDeUrl();
  return v === "lista" || v === "revision" ? v : "asignar";
}

/** Filtros iniciales de cada vista, con los de la URL puestos en la suya.
 *
 *  Se lee al construir el estado, no en un efecto: el tablero no se pinta hasta
 *  estar hidratado (ver `mounted` más abajo), así que aquí `window` ya existe y
 *  no hay desajuste con el marcado del servidor. Es el mismo patrón que usa la
 *  identidad guardada en localStorage. */
function filtrosDeUrl(): Record<VistaFiltrable, Filtros> {
  const base: Record<VistaFiltrable, Filtros> = {
    asignar: FILTROS_INICIALES,
    lista: FILTROS_INICIALES,
    revision: FILTROS_INICIALES,
  };
  if (typeof window === "undefined") return base;
  const sp = new URLSearchParams(window.location.search);
  // Solo `v` = un enlace a una vista, sin filtros que restaurar.
  if (![...sp.keys()].some((k) => k !== "v")) return base;
  return { ...base, [filtrableDeUrl()]: paramsAFiltros(sp) };
}

// ── Recordatorio del periodo de pruebas ─────────────────────────────────────
// Mientras el fichaje de CoordinaOT se contrasta con el de siempre hay que
// fichar en los DOS sitios. Se recuerda una vez al día por técnico, la primera
// vez que ficha: en cada fichaje se convertiría en un diálogo que se cierra sin
// leer. Se guarda la FECHA y no un booleano para que caduque solo al cambiar
// de día, sin nada que limpiar.
// QUITAR esto y el cartel de MiFichaje cuando el fichaje pase a "activo".
const AVISO_ANTIGUA_KEY = "coordina-aviso-herramienta-antigua";

function avisoAntiguaPendiente(operarioId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(`${AVISO_ANTIGUA_KEY}:${operarioId}`) !== hoyISO();
  } catch {
    // Sin localStorage (modo privado, permisos) se avisa siempre: molesta menos
    // que perder horas por no haber fichado en la herramienta antigua.
    return true;
  }
}

function marcarAvisoAntiguaVisto(operarioId: string): void {
  try {
    localStorage.setItem(`${AVISO_ANTIGUA_KEY}:${operarioId}`, hoyISO());
  } catch {
    // Da igual: el aviso volverá a salir, que es el lado seguro.
  }
}

/** La sección elegida a mano en este navegador, o null si no se ha tocado.
 *
 *  Se guarda para que no se pierda al recargar —Ángel mira diseño, refresca y
 *  sigue en diseño— pero se borra al cambiar de persona (ver `setMiId`). */
function leerSeccionGuardada(): SeccionId | null {
  if (typeof window === "undefined") return null;
  try {
    const v = localStorage.getItem(SECCION_KEY);
    return esSeccionId(v) ? v : null;
  } catch {
    return null;
  }
}

function leerIdentidadGuardada(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(IDENTITY_KEY);
  } catch {
    return null;
  }
}

/** Avisos deducidos que ya se abrieron, GUARDADOS POR TÉCNICO.
 *
 *  Por técnico y no en una lista común porque "listo para pasar" le llega a
 *  todos los implicados en el pedido: con una sola lista, apagarlo uno se lo
 *  apagaría al compañero que entrara después en el mismo puesto. */
const DESCARTES_KEY = "coordina-avisos-descartados";
function leerDescartes(operarioId: string | null): string[] {
  if (typeof window === "undefined" || !operarioId) return [];
  try {
    const crudo = localStorage.getItem(`${DESCARTES_KEY}:${operarioId}`);
    const val: unknown = crudo ? JSON.parse(crudo) : null;
    // Se filtra por tipo: si lo guardado está corrupto, lo peor que puede pasar
    // es volver a ver un aviso, nunca reventar el tablero al arrancar.
    return Array.isArray(val) ? val.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Qué PDF se imprimen al pasar. Si alguno ya salió (una OF pasada suelta),
 *  de serie solo los que faltan; si no, todos o ninguno, como siempre. */
function seleccionImpresion(d: VistaPlanteamiento, elegidos: string[] | null, todos: boolean): string[] {
  const nombres = d.ficheros.map((f) => f.nombre);
  const impresos = impresosAntes(d);
  if (impresos.size === 0) return todos ? nombres : [];
  return elegidos ?? nombres.filter((n) => !impresos.has(n));
}

/** «05/11 a las 10:30», en hora de Madrid. */
function fechaHora(iso: string): string {
  const d = new Date(iso);
  const dia = d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", timeZone: "Europe/Madrid" });
  const hora = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
  return `${dia} a las ${hora}`;
}
/** Un apartado del aviso de pasar (Impresión, Correo): gris de zona sobre el
 *  blanco del cuadro, como los bloques de la ficha en el estilo Hero. */
function ApartadoPase({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl bg-[var(--recuadro)] p-3">
      <h4 className="mb-1 text-[11px] font-semibold text-text-muted">{titulo}</h4>
      {children}
    </section>
  );
}

export function Board({
  operarios: operariosIniciales,
  pedidos: initial,
  dobleFichaje = true,
  loginActivo = false,
  conCalendario = false,
}: {
  operarios: Operario[];
  pedidos: Pedido[];
  /** OT sigue fichando también en la herramienta vieja (`FICHAJE_OLANET` no es
   *  `activo`). Se decide en el servidor y no cambia durante la sesión, así que
   *  viaja como prop y no por el sondeo del tablero. Por defecto `true`: si el
   *  dato no llegara, avisar de más molesta menos que dejar de avisar. */
  dobleFichaje?: boolean;
  /** Si el login con PIN está encendido (COORDINA_LOGIN). Viaja como prop y no
   *  por el sondeo del tablero porque no cambia durante la sesión, igual que
   *  `dobleFichaje`. Por defecto FALSE: si el dato no llegara, se entra como
   *  siempre — dejar a la gente fuera de su herramienta es peor que no pedir
   *  PIN un rato. */
  loginActivo?: boolean;
  /** Bizneo conectado (o datos de ejemplo en desarrollo): pestaña
   *  «Calendario» y aviso de quién está fuera hoy en las tarjetas. */
  conCalendario?: boolean;
}) {
  // Quién está fuera hoy según Bizneo, por operario del tablero.
  const fueraHoy = useFueraHoy(conCalendario);
  const fueraPorOperario = useMemo(
    () => new Map((fueraHoy ?? []).filter((f) => f.operarioId).map((f) => [f.operarioId as string, f])),
    [fueraHoy],
  );
  // Las zonas del tablero son personas, y cada sección tiene las suyas. El
  // servidor pinta el HTML sin saber quién mira —la identidad vive en el
  // navegador—, así que arranca con las de Oficina Técnica y el primer sondeo
  // trae las que toquen. Ver el efecto del tablero más abajo.
  const [operariosCrudos, setOperarios] = useState<Operario[]>(operariosIniciales);
  // El color que eligió cada uno (17/11/2026) se pinta encima del de siempre,
  // aquí y una sola vez: todo lo de abajo recibe ya las caras con su color.
  const colores = useColoresPersona();
  const conSuColor = useCallback(
    (lista: Operario[]) => lista.map((o) => (colores.porId[o.id] ? { ...o, color: colores.porId[o.id] } : o)),
    [colores],
  );
  const operarios = useMemo(() => conSuColor(operariosCrudos), [conSuColor, operariosCrudos]);
  const TODOS_LOS_OPERARIOS = useMemo(() => conSuColor(CATALOGO_OPERARIOS), [conSuColor]);
  // QUÉ LISTA se mira, que no es lo mismo que quién eres: Ángel supervisa las
  // dos secciones y necesita ver la de diseño sin dejar de ser Ángel. `null` =
  // todavía no ha elegido nada, así que manda la suya (ver el efecto de abajo).
  const [seccionVista, setSeccionVista] = useState<SeccionId | null>(leerSeccionGuardada);
  // Los pedidos TAL CUAL llegan del servidor. Lo que se pinta es `pedidos`,
  // más abajo: estos mismos con el tiempo que sigue corriendo adelantado (ver
  // lib/tiempo-vivo.ts). Las mutaciones trabajan siempre sobre estos, para no
  // guardar como dato un adelanto que la siguiente vuelta va a recalcular.
  const [pedidosBase, setPedidos] = useState<Pedido[]>(initial);
  /** Hora del servidor a la que se calcularon los minutos de `pedidosBase`. */
  const [calculadoAt, setCalculadoAt] = useState<string | undefined>(undefined);
  // Espejo síncrono del estado: las mutaciones calculan su resultado sobre él
  // ANTES del re-render (para persistir el snapshot exacto) y el polling lo
  // usa sin meter `pedidos` en dependencias de callbacks estables.
  const pedidosRef = useRef<Pedido[]>(initial);
  const setPedidosSync = useCallback(
    (next: Pedido[] | ((prev: Pedido[]) => Pedido[])) => {
      const value = typeof next === "function" ? next(pedidosRef.current) : next;
      pedidosRef.current = value;
      setPedidos(value);
    },
    [],
  );
  /** De qué sección son los pedidos que hay ahora mismo en `pedidos`.
   *
   *  NO es lo mismo que la sección que se está mirando: al cambiar de lista,
   *  esa cambia en el acto y los pedidos tardan lo que tarde el fetch —contra
   *  RPS, entre 7 y 15 segundos—. En esa ventana el tablero sigue enseñando los
   *  de la lista anterior, o ninguno. Lo usa la poda de avisos ya vistos, que
   *  no puede juzgar la lista de una sección con los pedidos de otra. */
  const [seccionDeLosPedidos, setSeccionDeLosPedidos] = useState<SeccionId | null>(null);
  // El tablero depende de cosas que solo existen en el navegador (identidad
  // guardada, filtros de localStorage): se pinta tras montar para que la
  // hidratación case sin warnings.
  const mounted = useHydrated();
  const router = useRouter();

  // Quién eres. Con el login apagado sale del navegador, como hasta ahora; con
  // el login encendido lo dice el SERVIDOR, y entonces el navegador ya no puede
  // mentir sobre quién es (que es el punto de todo esto).
  //
  // `undefined` = todavía no se ha preguntado; `null` = no hay sesión, toca
  // entrar. Distinguirlos evita que la pantalla del PIN parpadee un instante en
  // cada recarga de quien ya está dentro. Apagado no hay nada que preguntar, así
  // que arranca ya resuelto.
  const [sesion, setSesion] = useState<Yo | null | undefined>(
    loginActivo ? undefined : null,
  );

  // «Ver como Dirección»: solo para quien tiene `tecnico` y `direccion` (hoy,
  // Iván). Se recuerda en el navegador; ver lib/personas.ts.
  const [verComoDireccion, setVerComoDireccion] = useState<boolean>(() => {
    try {
      return localStorage.getItem("coordina-ver-como-direccion") === "1";
    } catch {
      return false;
    }
  });
  const cambiarVerComoDireccion = (v: boolean) => {
    setVerComoDireccion(v);
    try {
      if (v) localStorage.setItem("coordina-ver-como-direccion", "1");
      else localStorage.removeItem("coordina-ver-como-direccion");
    } catch {
      // Sin almacenamiento funciona igual; solo no se recuerda.
    }
  };
  // Apagado no hay sesión ni roles: nadie es de solo lectura.
  const soloLectura = loginActivo && !!sesion && esSoloLectura(sesion.roles, verComoDireccion);
  // Métricas del equipo, solo Ángel e Iván (21/12/2026). Apagado el login no
  // hay sesión y no sale: compara a cada técnico con los demás. La protección
  // de verdad la pone /api/metricas-equipo.
  const esSupervisor = !!sesion && puedeVerMetricasEquipo(sesion);
  // Un ESPECTADOR no tiene sitio en el tablero (Carlos, Esteban). Iván mirando
  // como Dirección sí lo tiene, pero se le trata igual para ver lo mismo.
  const espectador = soloLectura;

  useEffect(() => {
    if (!loginActivo) return;
    let vivo = true;
    fetch("/api/sesion", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { yo: Yo | null }) => {
        if (vivo) setSesion(j.yo);
      })
      .catch(() => {
        // SE QUEDA EN `undefined`, que es "todavía no se sabe", y NO en null,
        // que es "no hay sesión". La diferencia importa desde que el servidor
        // reparte: `null` dispara el salto a la consulta, así que tratar un
        // fallo de red como falta de sesión encadenaría recargas de página
        // entera mientras la red esté mal. Sin sesión de verdad, la respuesta
        // llega y dice null; si no llega, se espera.
        if (vivo) console.warn("[sesion] no se pudo preguntar quién soy");
      });
    return () => {
      vivo = false;
    };
  }, [loginActivo]);

  // Sin sesión y con el login encendido, aquí dentro no hay pantalla de
  // entrar —vive en /entrar, fuera del tablero— así que se manda al navegador
  // a "/" para que el SERVIDOR vuelva a decidir: sin cookie, esta vez enseña
  // la consulta. Pasa al pulsar "Salir" (aquí al lado, `salir`) y también si
  // el servidor corta la sesión a mitad de faena (a alguien lo desactivan).
  // `sesion === null` y no solo "!miId": así no salta mientras todavía no se
  // ha preguntado (`undefined`, ver el estado de arriba).
  useEffect(() => {
    if (loginActivo && sesion === null) {
      router.replace("/");
      router.refresh();
    }
  }, [loginActivo, sesion, router]);

  // Identidad del técnico ("login sin login"): se recuerda por navegador,
  // igual que el tema. Se lee con inicializador perezoso para que coincida
  // desde el primer render tras la hidratación, sin parpadeo.
  //
  // `miIdLocal` es el camino de siempre (apagado). `miId` no cambia de
  // significado ni de tipo respecto a como estaba: sigue siendo "quién eres"
  // para todo lo que ya lo usaba —medio fichero—, solo que ahora, encendido,
  // sale de la sesión del servidor en vez de este estado.
  const [miIdLocal, setMiIdLocal] = useState<string | null>(leerIdentidadGuardada);
  const miId = loginActivo ? (sesion?.id ?? null) : miIdLocal;
  const setMiId = useCallback((id: string) => {
    setMiIdLocal(id);
    try {
      localStorage.setItem(IDENTITY_KEY, id);
    } catch {}
    // Cambiar de persona te devuelve a SU lista: si no, quien entrara después
    // de que Ángel mirase diseño se encontraría el tablero de otro equipo sin
    // saber por qué. La elección de sección es de la sesión, no del navegador.
    setSeccionVista(null);
    try {
      localStorage.removeItem(SECCION_KEY);
    } catch {}
  }, []);

  const cambiarSeccion = useCallback((s: SeccionId) => {
    setSeccionVista(s);
    try {
      localStorage.setItem(SECCION_KEY, s);
    } catch {}
  }, []);

  // Motor de fichaje: la única fuente de verdad son los intervalos, nunca
  // minutos sumados. El server es la única fuente de verdad (ya no hay
  // localStorage de por medio): arranca vacío y se reconcilia con lo que
  // devuelve el server (ver postFichaje y el efecto de carga por miId).
  const [fichaje, setFichaje] = useState<Fichaje>(FICHAJE_VACIO);

  // Cuánto se aparta el reloj del servidor del de este navegador. Las horas del
  // fichaje las pone él, así que sin esto el contador resta dos relojes
  // distintos y se queda parado en 0:00:00 mientras el local no lo alcance —
  // sesenta segundos en el servidor de producción, medidos el 16/08/2026. Ver
  // lib/reloj-servidor.ts.
  const [desfaseServidor, setDesfaseServidor] = useState<number | null>(null);
  const anotarDesfase = useCallback((cabecera: string | null) => {
    const d = desfaseDeCabecera(cabecera, Date.now());
    // Se guarda siempre el último: si a alguien le cambian la hora del portátil
    // a media mañana, la siguiente respuesta lo recoloca sin recargar.
    if (d !== null) {
      setDesfaseServidor(d);
      fijarDesfaseServidor(d);
    }
  }, []);

  // fichandoRol de cada OF se DERIVA del intervalo abierto (denormalizado en
  // pedidos para que LiveBadge, chips y contadores existentes sigan
  // funcionando sin tocarlos).
  //
  // El MÍO manda (es el más fresco: el del servidor llega cada 30 s); si no,
  // el de un compañero (`fichandoAhora`, del servidor). Antes solo contaba el
  // mío y el de los demás se borraba aquí: sus fichajes no se veían en
  // ninguna parte (Iván, 16/10/2026).
  useEffect(() => {
    const ab = abierto(fichaje);
    // `fichandoAhora` también lleva el MÍO, sacado de mi reloj: el servidor lo
    // trae con hasta 30 s de retraso, y así toda la página lee de un solo
    // sitio quién ficha qué. Los míos que mande el servidor se descartan
    // (pueden ser de un tramo que ya pausé).
    const vivosDe = (of: OF) => {
      const otros = (of.fichandoAhora ?? []).filter((f) => f.operarioId !== miId);
      const mio =
        ab && ab.ofIds.includes(of.id)
          ? [
              {
                operarioId: ab.operarioId,
                rol: ab.rol,
                desde: ab.inicio,
                previoSeg: previoSegundos(fichaje.intervalos, ab.operarioId, ab.rol, of.id),
                parte: 1 / ab.ofIds.length,
              },
            ]
          : [];
      const todos = [...mio, ...otros];
      return todos.length ? todos : undefined;
    };
    const igual = (of: OF) => {
      const v = vivosDe(of);
      return of.fichandoRol === (v?.[0]?.rol ?? null) && JSON.stringify(of.fichandoAhora) === JSON.stringify(v);
    };
    // Mismos objetos si nada cambia: este efecto depende de `pedidosBase` y lo
    // reescribe, así que una copia nueva sin cambios lo volvería a disparar.
    if (pedidosRef.current.every((p) => p.ofs.every(igual))) return;
    setPedidosSync((prev) =>
      prev.map((p) =>
        p.ofs.every(igual)
          ? p
          : {
              ...p,
              ofs: p.ofs.map((of) => {
                if (igual(of)) return of;
                const v = vivosDe(of);
                return { ...of, fichandoRol: v?.[0]?.rol ?? null, fichandoAhora: v };
              }),
            },
      ),
    );
  }, [fichaje, setPedidosSync, pedidosBase, miId]);

  // OFs de MI intervalo abierto. `fichandoRol` de una OF dice que alguien la
  // ficha, no que la fiche yo: sin esto la fila ofreceria pausar el fichaje de
  // otro, que en realidad cortaria el mio.
  const ofIdsFichandoYo = useMemo(() => new Set(abierto(fichaje)?.ofIds ?? []), [fichaje]);

  // ── El tiempo que se ve correr ────────────────────────────────────────────
  // El tablero llega cada 30 s y con él los minutos de cada OF; entre medias,
  // con la ficha y el parte abiertos, el "Tiempo" se quedaba quieto y saltaba.
  // Se adelanta aquí, en un solo sitio, y todo lo que pinta `pedidos` —ficha,
  // filas, zonas— lo hereda. Cada 5 s basta: se enseñan minutos.
  const propio = useMemo<FichajePropio | undefined>(
    () => (miId ? { operarioId: miId, intervalos: fichaje.intervalos } : undefined),
    [miId, fichaje],
  );
  const [ahoraVivo, setAhoraVivo] = useState(() => Date.now());
  const corriendo = hayTiempoVivo(pedidosBase, propio);
  useEffect(() => {
    if (!corriendo) return;
    // El primer tick enseguida y no a los 5 s: al fichar, el tiempo tiene que
    // empezar a moverse ya. Va en un timeout para no pintar dentro del efecto.
    const primero = setTimeout(() => setAhoraVivo(Date.now()), 0);
    const id = setInterval(() => setAhoraVivo(Date.now()), 5_000);
    return () => {
      clearTimeout(primero);
      clearInterval(id);
    };
  }, [corriendo]);
  const pedidos = useMemo(
    () =>
      corriendo
        ? adelantarTiempos(pedidosBase, calculadoAt, ahoraDelServidor(desfaseServidor, ahoraVivo), propio)
        : pedidosBase,
    [corriendo, pedidosBase, calculadoAt, desfaseServidor, ahoraVivo, propio],
  );

  // Avisos de movimiento: no se pueden deducir del tablero (una OF traspasada
  // no guarda de quién venía), así que se piden aparte. Mismo ritmo que el
  // polling del tablero, que es donde se notaría el cambio.
  const [avisosMov, setAvisosMov] = useState<AvisoMovimiento[]>([]);
  // Espejo para leerlos al abrir un pedido sin que los callbacks de apertura
  // se recreen en cada refresco de avisos.
  const avisosMovRef = useRef<AvisoMovimiento[]>([]);
  useEffect(() => {
    avisosMovRef.current = avisosMov;
  }, [avisosMov]);
  useEffect(() => {
    if (!miId || espectador) return;
    let vivo = true;
    const cargar = () => {
      fetch(`/api/avisos?operarioId=${encodeURIComponent(miId)}`, { cache: "no-store" })
        .then((r) => {
          // Con el login encendido, un 401 aquí quiere decir que el servidor
          // ya no te reconoce —te desactivaron, o cambió el secreto de
          // sesión—: seguir sondeando dejaría el tablero vivo en apariencia
          // (avisos y reloj congelados) sin que la persona se entere de que
          // ya no es ella quien manda. Volver a la pantalla de entrar es lo
          // que hace que desactivar a alguien signifique algo de verdad.
          // No hace falta cortar el `setInterval` a mano: en cuanto `sesion`
          // pase a null, `miId` se queda a null y este efecto se desmonta.
          if (loginActivo && r.status === 401) {
            if (vivo) setSesion(null);
            return null;
          }
          return r.ok ? r.json() : null;
        })
        .then((d: { avisos: AvisoMovimiento[] } | null) => {
          if (vivo && d) setAvisosMov(d.avisos);
        })
        .catch(() => {});
    };
    cargar();
    const id = setInterval(cargar, 30_000);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [miId, loginActivo, espectador]);

  // Avisos de notas: solo las que van CONMIGO (me mencionan, mencionan a una
  // sección mía o me tienen en su público). Desde el 16/11/2026 lo decide el
  // servidor con la sesión; antes llegaban todas las del equipo y la campana
  // sonaba por cualquier nota. `misDestinos` dice por qué me llega cada una.
  const [notasRecientes, setNotasRecientes] = useState<NotaPedido[]>([]);
  // Partes re-escaneados de pedidos de esta lista que ya están pasados. Llegan
  // con el tablero (ver `Tablero.partesPasados`) y solo sirven a la campana.
  const [partesPasados, setPartesPasados] = useState<PartePasadoTablero[]>([]);
  const [misDestinos, setMisDestinos] = useState<string[]>([]);
  const personas = usePersonas();
  // Si las notas han llegado del servidor ALGUNA VEZ. Sin esto la poda de
  // descartes de más abajo se lleva por delante los de las notas en el primer
  // render, cuando todavía no ha contestado el fetch. Ver allí.
  const [notasCargadas, setNotasCargadas] = useState(false);
  useEffect(() => {
    let vivo = true;
    const cargar = () => {
      fetch("/api/notas-recientes", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { avisos: NotaPedido[]; destinos?: string[] } | null) => {
          if (!vivo || !d) return;
          setNotasRecientes(d.avisos);
          setMisDestinos(d.destinos ?? []);
          setNotasCargadas(true);
        })
        .catch(() => {});
    };
    cargar();
    const id = setInterval(cargar, 30_000);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, []);

  // Fase cuyo "+N más" está desplegado en mi zona (null = ninguno).
  const [faseAbierta, setFaseAbierta] = useState<string | null>(null);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const toggleExpanded = useCallback((id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  }, []);
  const closeExpanded = useCallback(() => setExpandedId(null), []);

  const [vista, setVista] = useState<Vista>(() => vistaDeUrl() ?? "asignar");
  // Al cambiar de pestaña, lo de debajo de la cabecera entra con un fundido.
  const zonaFluida = useContenidoFluido(vista);
  // Cambiar de sección, y si la nueva no tiene revisión (Impresión Digital),
  // salir de «Revisiones», que ahí no existe: al Panel.
  const irASeccion = (sec: SeccionId) => {
    cambiarSeccion(sec);
    if (SECCIONES[sec].sinRevision) setVista((v) => (v === "revision" ? "asignar" : v));
    if (!seccionConRectificados(sec)) setVista((v) => (v === "rectificados" || v === "solicitudes" ? "asignar" : v));
  };
  // Dirección entra en PENDIENTES, no en el Panel: el Panel es para repartir
  // trabajo y ellos no reparten; Pendientes es el resumen de cómo va todo
  // (decisión de Iván, 09/10/2026). Solo si el enlace no pedía una pestaña:
  // se mira al montar porque la URL se reescribe enseguida con la vista, y
  // la sesión —que dice si es Dirección— llega un instante después.
  // «Toda la casa» es solo de Dirección: al dejar de mirar como ellos, a
  // Pendientes en vez de quedarse en una pestaña que ya no existe.
  const alternarVerComoDireccion = (v: boolean) => {
    cambiarVerComoDireccion(v);
    if (!v) setVista((actual) => (actual === "casa" ? "lista" : actual));
  };
  const vistaPedidaEnUrl = useRef(vistaDeUrl() !== null);
  const entradaDeDireccionHecha = useRef(false);
  useEffect(() => {
    if (!espectador || entradaDeDireccionHecha.current) return;
    entradaDeDireccionHecha.current = true;
    if (!vistaPedidaEnUrl.current) setVista("lista");
  }, [espectador]);
  // Un enlace `?v=equipo` en manos de quien no es supervisor: al Panel, en vez
  // de una pestaña que no existe para él. Solo cuando la sesión ya contestó.
  // Ajuste durante el render, no en un efecto: React repite con el valor bueno.
  if (vista === "equipo" && sesion !== undefined && !esSupervisor) setVista("asignar");
  // Cada sección conserva su consulta al salir de Historial y regresar.
  const [filtrosHistorial, setFiltrosHistorial] = useState<Partial<Record<SeccionId, FiltrosHistorial>>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  // Pedido del historial abierto en su propio panel (el de solo lectura). Lo
  // abre el buscador global: un resultado del historial no se puede enseñar en
  // el Drawer normal, que espera un pedido vivo del tablero.
  const [historialAbierto, setHistorialAbierto] = useState<string | null>(null);
  // Cómo se reparte la bandeja en filas. NO es un filtro y por eso no vive con
  // ellos: el desplegable se llamaba "Orden" pero lo que hace es agrupar, y
  // encima compartía valores con las otras vistas ("Fecha de entrega") que aquí
  // no significan nada y dejaban el control pintando un "—".
  const [agrupar, setAgrupar] = useState<Agrupacion>("ninguna");

  // ── Sincronización entre navegadores: polling ligero del tablero ──
  // Cada 30 s se pide el tablero completo (RPS+overlay, servido de caché) y
  // se sustituye el estado local: lo que guardaron los compañeros aparece
  // solo. Se salta con la pestaña oculta o un arrastre en marcha, y se
  // conserva el fichandoRol de MI fichaje abierto (verdad local inmediata).
  const fichajeRef = useRef(fichaje);
  useEffect(() => {
    fichajeRef.current = fichaje;
  }, [fichaje]);
  // Cuenta los POST de fichaje emitidos: la carga inicial (GET por miId) no
  // debe pisar con un snapshot viejo un POST disparado después de arrancar.
  const postSeqRef = useRef(0);
  // Pedir el tablero y mi fichaje YA, sin esperar a su vuelta de 30 s. Los
  // rellenan sus efectos; los usan el sondeo de cambios y el choque al coger.
  const refrescarTableroRef = useRef<(() => void) | null>(null);
  const refrescarFichajeRef = useRef<(() => void) | null>(null);
  const revisionGuardadaSeq = useRef(0);
  // Guardados del tablero (POST /api/estado), en fila: ver lib/cola-guardados.
  const colaGuardados = useRef<ColaGuardados | null>(null);
  colaGuardados.current ??= crearColaGuardados();
  useEffect(() => {
    // El tablero se pide A NOMBRE DE QUIEN MIRA: de ahí sale su sección, y con
    // ella su lista de trabajo (Oficina Técnica o Diseño Gráfico).
    //
    // Se trae una vez NADA MÁS SABER QUIÉN ERES y no solo cada 30 s: el HTML
    // que sirve el servidor se pinta sin conocer la identidad —vive en el
    // navegador— así que arranca con el de OT. Sin esta primera vuelta, quien
    // sea de diseño se pasaría medio minuto mirando trabajo que no es suyo.
    const traer = async () => {
      const revisionAlPedir = revisionGuardadaSeq.current;
      const guardadosAlPedir = colaGuardados.current!.seq;
      try {
        const q = new URLSearchParams();
        if (miId) q.set("operarioId", miId);
        // Solo si se ha elegido a mano: sin esto manda la sección de quien
        // mira, que es lo que hay que ver al entrar.
        if (seccionVista) q.set("seccion", seccionVista);
        // La que se está pidiendo, para poder decir luego de quién son los
        // pedidos que lleguen. Si no se eligió a mano, la del operario.
        const pedida =
          seccionVista ??
          CATALOGO_OPERARIOS.find((o) => o.id === miId)?.seccion ??
          SECCION_POR_DEFECTO;
        const url = q.size > 0 ? `/api/tablero?${q}` : "/api/tablero";
        const r = await fetch(url, { cache: "no-store" });
        if (!r.ok) return;

        // Si se ha desplegado con la pestaña abierta lo mira `useVersionNueva`.
        const t = (await r.json()) as {
          pedidos: Pedido[];
          operarios?: Operario[];
          calculadoAt?: string;
          partesPasados?: PartePasadoTablero[];
        };

        // Un sondeo arrancado antes del pase no puede reponer la foto vieja
        // después de que el servidor haya confirmado el envío.
        if (revisionAlPedir !== revisionGuardadaSeq.current) return;
        // Igual con cualquier otro guardado: fichar pasa la OF a «planteando»
        // en pantalla, y una foto pedida antes la devolvía a «sin empezar»
        // —sin «Pasar a revisión»— hasta el sondeo siguiente. La vuelta que
        // se salta la recoge la de dentro de 30 s.
        const cola = colaGuardados.current!;
        if (guardadosAlPedir !== cola.seq || cola.enVuelo > 0) return;
        setCalculadoAt(t.calculadoAt);
        const ab = abierto(fichajeRef.current);
        setPedidosSync(
          t.pedidos.map((p) => ({
            ...p,
            ofs: p.ofs.map((of) =>
              ab && ab.ofIds.includes(of.id) ? { ...of, fichandoRol: ab.rol } : of,
            ),
          })),
        );
        // Las zonas del tablero son personas, y cada sección tiene las suyas.
        if (t.operarios?.length) setOperarios(t.operarios);
        // DE QUÉ SECCIÓN son los pedidos que acaban de entrar. De esto depende
        // que se pueda podar la lista de avisos ya vistos; ver allí.
        setSeccionDeLosPedidos(pedida);
        setPartesPasados(t.partesPasados ?? []);
      } catch {
        // sin red o servidor reiniciando: el siguiente tick lo reintenta
      }
    };
    void traer();
    refrescarTableroRef.current = () => void traer();
    const id = setInterval(traer, 30_000);
    return () => {
      clearInterval(id);
      refrescarTableroRef.current = null;
    };
    // `miId` va en las dependencias a propósito: al elegir quién eres —o al
    // cambiar de persona— hay que volver a preguntar, porque la sección puede
    // ser otra y con ella toda la lista de trabajo.
  }, [setPedidosSync, miId, seccionVista]);
  // ── Lo que guarda un compañero, al momento ──
  // La vuelta de 30 s de arriba se queda como red. Esto pregunta cada 2 s un
  // número que el servidor sube con cada guardado (ver cambios-tablero.ts) y,
  // solo si ha cambiado, pide el tablero y mi fichaje. Lo que más importa: un
  // pedido que coge Jaime deja de salirte libre en un par de segundos, no en
  // medio minuto, que era el rato en que dos personas cogían el mismo.
  // Con la pestaña oculta no pregunta; al volver a ella, sí, enseguida.
  useEffect(() => {
    let ultima: string | null = null;
    let vivo = true;
    const mirar = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch("/api/tablero/cambios", { cache: "no-store" });
        if (!r.ok || !vivo) return;
        const { v } = (await r.json()) as { v: string };
        if (ultima !== null && v !== ultima) {
          refrescarTableroRef.current?.();
          refrescarFichajeRef.current?.();
        }
        ultima = v;
      } catch {
        // sin red: la siguiente vuelta lo reintenta
      }
    };
    void mirar();
    const id = setInterval(mirar, SONDEO_CAMBIOS_MS);
    const alVolver = () => void mirar();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      vivo = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, []);
  // ── Filtros: UNOS POR VISTA, no unos compartidos ──
  // Antes había un solo juego para Asignar, Lista y Revisión mientras cada
  // vista escondía controles distintos: ponías Estado="Aprobada" en la Lista,
  // volvías a Asignar —que no enseña ese desplegable— y la bandeja seguía
  // recortada por un filtro que no aparecía en ninguna parte. Con un juego por
  // vista, todo filtro activo tiene su control delante.
  const [filtrosPorVista, setFiltrosPorVista] =
    useState<Record<VistaFiltrable, Filtros>>(filtrosDeUrl);
  // Las vistas sin barra (Historial y Visitas llevan la suya) caen en "lista",
  // que nunca se llega a pintar desde ellas: así `vistaFiltrable` es total y no
  // hace falta un null que comprobar en cada uso.
  const vistaFiltrable: VistaFiltrable =
    vista === "asignar" || vista === "revision" ? vista : "lista";
  const filtros = filtrosPorVista[vistaFiltrable];
  const setFiltros = useCallback(
    (f: Partial<Filtros>) =>
      setFiltrosPorVista((prev) => ({
        ...prev,
        [vistaFiltrable]: { ...prev[vistaFiltrable], ...f },
      })),
    [vistaFiltrable],
  );

  // ── Los filtros viven también en la URL ──
  // Para poder recargar sin perderlos y para pasar un enlace ("mira los de
  // MAHOU que van tarde") en vez de dictar por dónde hay que pulsar. La lectura
  // está arriba, en `filtrosDeUrl`; aquí solo la escritura.
  //
  // Con `history.replaceState` y no con `useSearchParams`: ese hook obliga a
  // envolver el componente en un <Suspense> o la build de producción falla
  // ("Missing Suspense boundary with useSearchParams", ver
  // node_modules/next/dist/docs/.../use-search-params.md), y arrastraría el
  // árbol entero del tablero a renderizado en cliente. Aquí solo se quiere que
  // la barra de direcciones acompañe. `replace` y no `push` a propósito:
  // escribir en el buscador no debe dejar una entrada de historial por letra.
  useEffect(() => {
    // `vista` y no `vistaFiltrable`: en Historial o Visitas hay que escribir su
    // nombre, no el de la vista de la que se toman prestados los filtros.
    const enFiltrable = vista === "asignar" || vista === "lista" || vista === "revision";
    // Se parte de lo que YA hay en la barra y se quita solo lo propio, en vez de
    // construirla desde cero: hay vistas que ponen sus propios parámetros —el
    // apartado de Métricas, sin ir más lejos— y empezar en blanco se los
    // llevaba por delante en cuanto este efecto volvía a correr.
    const sp = new URLSearchParams(window.location.search);
    for (const k of CLAVES_URL_FILTROS) sp.delete(k);
    if (enFiltrable) for (const [k, v] of filtrosAParams(filtros)) sp.set(k, v);
    sp.set("v", vista);
    window.history.replaceState(null, "", `${window.location.pathname}?${sp}`);
  }, [filtros, vista]);

  const hoy = hoyISO();

  // Cómo trata esta lista el trabajo de la casa. Sale de la sección de LOS
  // PEDIDOS y no de la que se mira, por lo mismo que `laSeccion` (ver allí): al
  // cambiar de lista, los pedidos de la anterior siguen en pantalla unos
  // segundos y juzgarlos con las reglas de la nueva los movería de sitio.
  const opcionesCategoria = useMemo(
    () => ({
      internosComoTrabajo:
        SECCIONES[seccionDeLosPedidos ?? SECCION_POR_DEFECTO].internosComoTrabajo === true,
    }),
    [seccionDeLosPedidos],
  );
  // La fase en una palabra de la Lista, con los nombres de ESTA sección: en
  // Impresión «Imprimiendo» / «Impreso, sin pasar», no los de OT. Sale de la
  // sección de los pedidos por lo mismo que `opcionesCategoria`, y memorizada
  // para no estrenar función —y repintar la lista entera— en cada vuelta.
  const faseDeLaLista = useCallback(
    (p: Pedido) =>
      faseEnUnaPalabra(p, { seccion: SECCIONES[seccionDeLosPedidos ?? SECCION_POR_DEFECTO] }),
    [seccionDeLosPedidos],
  );

  // Lista de TRABAJO = solo procesados por Producción (lo que llega a OT). Sin
  // ordenar: la Lista ordena por sus propias cabeceras y la Bandeja agrupa por
  // su cuenta. El "atrasados primero" que iba cableado aquí, por delante de
  // cualquier criterio elegido, ahora es un interruptor visible en la Lista.
  const procesados = useMemo(
    () => pedidos.filter((p) => p.situacion === "procesado"),
    [pedidos],
  );

  // Lo que cada vista enseña, ya recortado por SUS filtros. `aplicarFiltros`
  // estrecha las OF del pedido en vez de aceptarlo o rechazarlo entero (ver
  // lib/filtros.ts): filtrar por TOLDO enseña el toldo del pedido, no sus
  // cuatro OF porque una fuese de toldo.
  const visiblesLista = useMemo(
    () => aplicarFiltros(pedidos, filtrosPorVista.lista, hoy, opcionesCategoria),
    [pedidos, filtrosPorVista.lista, hoy, opcionesCategoria],
  );
  // Revisión enseñaba una barra de filtros que no filtraba NADA: recibía los
  // pedidos sin pasar por ella, así que buscar o elegir familia ahí no hacía
  // nada y no había forma de saber por qué.
  const visiblesRevision = useMemo(
    () => aplicarFiltros(procesados, filtrosPorVista.revision, hoy, opcionesCategoria),
    [procesados, filtrosPorVista.revision, hoy, opcionesCategoria],
  );
  const visiblesAsignar = useMemo(
    () => aplicarFiltros(procesados, filtrosPorVista.asignar, hoy, opcionesCategoria),
    [procesados, filtrosPorVista.asignar, hoy, opcionesCategoria],
  );

  // Los conteos del desplegable "Ver": lo que saldría al elegir cada categoría
  // con el RESTO de la barra puesta. Si salieran de lo ya filtrado, elegir "OF
  // anuladas" pondría a cero todas las demás opciones.
  const conteosLista = useMemo(
    () => contarCategoriasVisibles(pedidos, filtrosPorVista.lista, hoy, opcionesCategoria),
    [pedidos, filtrosPorVista.lista, hoy, opcionesCategoria],
  );
  const sinAutor = useMemo(
    () => procesados.map((p) => ({ ...p, ofs: p.ofs.filter((o) => o.autorId === null) })),
    [procesados],
  );
  const conteosAsignar = useMemo(
    () => contarCategoriasVisibles(sinAutor, filtrosPorVista.asignar, hoy, opcionesCategoria),
    [sinAutor, filtrosPorVista.asignar, hoy, opcionesCategoria],
  );

  // Lo que ofrece cada desplegable sale de lo que HAY delante en esa vista, no
  // del catálogo entero: con "Ver: Para taller" puesto, "Familia" enseña las
  // familias de esos partes y no las siete. Cada lista se calcula con su propio
  // filtro apagado, para que elegir uno no vacíe su propio menú.
  //
  // El desplegable de cliente ya no existe: obligaba a dar con el nombre exacto
  // entre cientos para hacer lo que el buscador hace escribiendo cuatro letras.
  const opcionesAsignar = useMemo(
    () => opcionesDisponibles(sinAutor, filtrosPorVista.asignar, hoy, opcionesCategoria),
    [sinAutor, filtrosPorVista.asignar, hoy, opcionesCategoria],
  );
  const opcionesLista = useMemo(
    () => opcionesDisponibles(pedidos, filtrosPorVista.lista, hoy, opcionesCategoria),
    [pedidos, filtrosPorVista.lista, hoy, opcionesCategoria],
  );
  const opcionesRevision = useMemo(
    () => opcionesDisponibles(procesados, filtrosPorVista.revision, hoy, opcionesCategoria),
    [procesados, filtrosPorVista.revision, hoy, opcionesCategoria],
  );

  // Facets de las ZONAS del tablero (mi zona y las de los compañeros),
  // agrupadas por autor en UNA pasada en vez de recorrer todos los pedidos una
  // vez por zona.
  //
  // La barra de filtros NO las toca, a propósito: vive sobre la bandeja, que es
  // donde hay cientos de partes. Las zonas tienen cinco o seis pedidos, así que
  // filtrarlas solo servía para hacer desaparecer trabajo propio al escribir en
  // el buscador. La bandeja se calcula aparte, ya filtrada (`facetsBandeja`).
  const facetsByLoc = useMemo(() => {
    const map = new Map<string | null, Facet[]>();
    for (const p of procesados) {
      // Proyectos internos (OFs sin pedido): en OT no son trabajo de pedidos
      // MIENTRAS NADIE LOS COJA; en cuanto tienen autor o revisor salen en su
      // zona como cualquier otro (ver `internoApartado`). En Diseño Gráfico
      // siempre son trabajo, y allí se reparten como cualquier otro.
      if (internoApartado(p, opcionesCategoria)) continue;
      const atrasado = estaAtrasado(p, hoy);
      const porLoc = new Map<string | null, OF[]>();
      for (const of of p.ofs) {
        // Las OFs anuladas ("no se hace en OT") salen del tablero de
        // asignación: si el pedido se queda sin OFs activas, desaparece de
        // Sin asignar (sigue consultable en Lista/Historial).
        if (of.estado === "anulada") continue;
        // Tarea de taller y sin rescatar: no es trabajo de OT (ver
        // ofOcultaDeOT). Sigue en la Lista, que es donde se busca un pedido.
        if (ofOcultaDeOT(of)) continue;
        // Cerrada en RPS: sale del reparto igual que una anulada — ya no es
        // trabajo por hacer, y se consulta en su cajón dentro de la ficha del
        // pedido (ver Drawer.tsx `grupoOculto`).
        if (of.cerradaRps) continue;
        const loc = of.autorId;
        const arr = porLoc.get(loc);
        if (arr) arr.push(of);
        else porLoc.set(loc, [of]);
      }
      for (const [loc, ofs] of porLoc) {
        const facet: Facet = { pedido: p, locationId: loc, ofs, atrasado };
        const arr = map.get(loc);
        if (arr) arr.push(facet);
        else map.set(loc, [facet]);
      }
    }
    return map;
  }, [procesados, hoy, opcionesCategoria]);
  const facetsDe = useCallback(
    (loc: string | null) => facetsByLoc.get(loc) ?? [],
    [facetsByLoc],
  );

  // Lo que me toca revisar, para la columna "Te toca revisar" de mi zona. Sin
  // filtros, como el resto de las zonas (ver arriba).
  const misRevisiones = useMemo(() => facetsQueReviso(procesados, miId), [procesados, miId]);

  // La bandeja "Sin asignar": lo que no tiene autor, ya pasado por la barra.
  // Se calcula desde `visiblesAsignar` y no recortando `facetsByLoc`, porque
  // los filtros estrechan las OF del pedido y hay que respetar ese recorte.
  const facetsBandeja = useMemo(() => {
    const salida: Facet[] = [];
    for (const p of visiblesAsignar) {
      const ofs = p.ofs.filter((o) => o.autorId === null);
      if (ofs.length === 0) continue;
      salida.push({ pedido: p, locationId: null, ofs, atrasado: estaAtrasado(p, hoy) });
    }
    return salida;
  }, [visiblesAsignar, hoy]);

  // Lo detenido por Producción y sin asignar: su bloque debajo de la bandeja
  // (ver `detenidosSinAsignar`).
  const facetsDetenidos = useMemo(
    () =>
      detenidosSinAsignar(procesados, filtrosPorVista.asignar, hoy, opcionesCategoria).map(
        (p): Facet => ({ pedido: p, locationId: null, ofs: p.ofs, atrasado: estaAtrasado(p, hoy) }),
      ),
    [procesados, filtrosPorVista.asignar, hoy, opcionesCategoria],
  );
  // Los proyectos internos sin coger: otra tira debajo de los detenidos.
  const facetsInternos = useMemo(
    () =>
      internosSinCoger(procesados, filtrosPorVista.asignar, hoy, opcionesCategoria).map(
        (p): Facet => ({ pedido: p, locationId: null, ofs: p.ofs, atrasado: estaAtrasado(p, hoy) }),
      ),
    [procesados, filtrosPorVista.asignar, hoy, opcionesCategoria],
  );

  // Solo pedidos procesados = trabajo real de OT.
  const procesadosAll = procesados;

  // ── Quién ficha AHORA (para las tarjetas del equipo y la zona personal) ──
  // El operario es el del INTERVALO abierto (quien ficha de verdad), no el
  // autor/revisor de la OF: fichar en OFs de un compañero está permitido y
  // el tiempo debe verse a nombre de quien lo está echando.
  //
  // TODO EL EQUIPO, no solo yo: el mío sale de mi reloj (lo más fresco) y el
  // de cada compañero de `fichandoAhora`, que manda el servidor. Hasta el
  // 16/10/2026 aquí solo entraba el propio, y la tarjeta de un compañero no
  // decía nunca que estuviera fichando.
  // `fichandoAhora` ya lleva el mío y el de cada compañero (ver el efecto de
  // arriba que lo completa con mi reloj).
  const liveByOp = useMemo(() => {
    const map = new Map<string, LiveInfo>();
    for (const p of procesadosAll) {
      for (const of of p.ofs) {
        for (const f of of.fichandoAhora ?? []) {
          const ya = map.get(f.operarioId);
          if (ya) {
            // Otra OF del mismo reloj: suma a su contador y, si es de otro
            // pedido, a la lista de pedidos.
            ya.previoSeg = (ya.previoSeg ?? 0) + (f.previoSeg ?? 0);
            ya.parte = (ya.parte ?? 0) + (f.parte ?? 0);
            if (!ya.pedidos.includes(p)) ya.pedidos.push(p);
            continue;
          }
          const op = operarios.find((o) => o.id === f.operarioId);
          if (op)
            map.set(f.operarioId, {
              operario: op, rol: f.rol, pedido: p, of, desde: f.desde,
              previoSeg: f.previoSeg ?? 0, parte: f.parte ?? 1, pedidos: [p],
            });
        }
      }
    }
    return map;
  }, [procesadosAll, operarios]);

  // Los compañeros del bloque «Equipo»: con tarjeta quien lleva algo, y el
  // resto en la línea «Libres» (ver lib/equipo.ts). Llevar algo es tener OF
  // como autor en el Panel —lo que pinta su tarjeta—, revisiones pendientes o
  // el reloj en marcha: sin las dos últimas, quien está revisando o fichando
  // en el pedido de otro saldría como libre.
  const equipo = useMemo(() => {
    const revisiones = new Map<string, ItemCarga[]>();
    // Los pedidos enteros, para el bloque «Por revisar» de su panel: la
    // tarjeta decía «3 rev» y al abrirla no salía ninguno.
    const porRevisar = new Map<string, FacetRevision[]>();
    for (const o of operarios) {
      if (o.id === (espectador ? null : miId)) continue;
      const suyas = facetsQueReviso(procesados, o.id);
      porRevisar.set(o.id, suyas);
      revisiones.set(
        o.id,
        suyas.map((f) => ({ id: f.pedido.id, atrasado: estaAtrasado(f.pedido, hoy) })),
      );
    }
    const carga = (id: string) => (facetsByLoc.get(id)?.length ?? 0) + (revisiones.get(id)?.length ?? 0);
    const { conTrabajo, libres } = partirEquipo(
      operarios.filter((o) => o.id !== (espectador ? null : miId)),
      (id) => carga(id) > 0 || liveByOp.has(id),
    );
    return { conTrabajo, libres, revisiones, porRevisar };
  }, [operarios, miId, espectador, facetsByLoc, liveByOp, procesados, hoy]);

  // Qué lista se está mirando. Hace falta AQUÍ —y no solo abajo, donde se pinta
  // el conmutador— porque cada descarte se guarda sabiendo de qué lista es: la
  // poda solo puede juzgar los avisos que tiene delante, y los de la otra
  // sección no están. Sin esto, asomarse a Diseño Gráfico borraba los descartes
  // de Oficina Técnica y al volver renacían los avisos ya atendidos. Y la
  // campana la necesita para saber qué OTRAS listas mirar (ver abajo).
  //
  // No se usa `yo` porque se define bastante más abajo, tras la puerta de
  // identidad; el catálogo completo está disponible desde el principio.
  const seccionActual =
    seccionVista ??
    CATALOGO_OPERARIOS.find((o) => o.id === miId)?.seccion ??
    SECCION_POR_DEFECTO;

  // ── El contador de «Rectificados» ──
  // Se pide aparte del tablero: sale de las NC de RPS y va con su propio
  // refresco. Si falla, la pestaña sigue ahí, sin número.
  const [rectificadosPendientes, setRectificadosPendientes] = useState(0);
  useEffect(() => {
    if (!seccionConRectificados(seccionActual)) return;
    let vivo = true;
    const pedir = () => {
      fetch(`/api/rectificados?seccion=${seccionActual}`, { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<{ rectificados: Rectificado[] }>) : null))
        .then((d) => {
          if (vivo && d) setRectificadosPendientes(pendientesDe(d.rectificados));
        })
        .catch(() => {});
    };
    pedir();
    const id = setInterval(pedir, 5 * 60_000);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [seccionActual]);

  // ── El contador de «Solicitudes» ──
  const [solicitudesSinCoger, setSolicitudesSinCoger] = useState(0);
  useEffect(() => {
    if (!seccionConSolicitudes(seccionActual)) return;
    let vivo = true;
    const pedir = () => {
      fetch(`/api/solicitudes?seccion=${seccionActual}&contador=1`, { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<{ sinCoger: number }>) : null))
        .then((d) => {
          if (vivo && d) setSolicitudesSinCoger(d.sinCoger);
        })
        .catch(() => {});
    };
    pedir();
    const id = setInterval(pedir, 5 * 60_000);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [seccionActual]);

  // ── La campana de quien está en dos secciones ──
  // Manuel entra en Impresión, pero Carrón y Smith le pasan trabajo en Diseño.
  // Con la campana mirando solo la lista de delante, se enteraba al cambiar.
  // Para él (y solo para quien tenga `tambienEn`) se trae también el tablero
  // de sus otras secciones, al mismo ritmo que el de siempre. Al servidor le
  // cuesta lo mismo que cuando él está en esa sección: el tablero sale de la
  // caché del servidor (caliente si alguien de esa sección lo está pidiendo).
  // Para todos los demás `vecinas` está vacío y no sale ni una petición más.
  const vecinas = seccionesVecinas(
    espectador ? undefined : TODOS_LOS_OPERARIOS.find((o) => o.id === miId),
    seccionActual,
  );
  const vecinasClave = vecinas.join(",");
  const [pedidosVecinos, setPedidosVecinos] = useState<Partial<Record<SeccionId, Pedido[]>>>({});
  // Al cambiar de sección las vecinas son otras: lo que había de la anterior
  // (p. ej. Impresión, que ahora es la de delante) es una foto vieja que no
  // debe seguir sonando mientras llega la nueva. Se vacía al renderizar, no en
  // un efecto (react-hooks/set-state-in-effect): React admite ajustar el estado
  // propio durante el render cuando depende de otro valor.
  const [vecinosDe, setVecinosDe] = useState(seccionActual);
  if (vecinosDe !== seccionActual) {
    setVecinosDe(seccionActual);
    setPedidosVecinos({});
  }
  useEffect(() => {
    if (!miId || !vecinasClave) return;
    let vivo = true;
    const lista = vecinasClave.split(",") as SeccionId[];
    const traer = async () => {
      for (const s of lista) {
        try {
          const q = new URLSearchParams({ operarioId: miId, seccion: s });
          const r = await fetch(`/api/tablero?${q}`, { cache: "no-store" });
          if (!r.ok) continue;
          const t = (await r.json()) as { pedidos: Pedido[] };
          if (vivo) setPedidosVecinos((prev) => ({ ...prev, [s]: t.pedidos }));
        } catch {
          // sin red: el siguiente tick lo reintenta
        }
      }
    };
    void traer();
    const id = setInterval(traer, 30_000);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [miId, vecinasClave]);

  // ── Notificaciones personales (según quién eres ahora mismo) ──
  const notifItems: NotifItem[] = useMemo(() => {
    if (!miId || espectador) return [];
    // Se detectan por OF —es la unidad de trabajo— y se agrupan por pedido al
    // final: mandar a revisar un pedido de cuatro OF encendía cuatro avisos
    // idénticos que llevaban todos al mismo sitio.
    // La campana avisa de lo que te ha PASADO, no de lo que tienes. Para saber
    // qué te queda por hacer están el tablero y la vista de Revisión, que es su
    // trabajo; repetirlo aquí llenaba la campana de cosas que no son noticia:
    //
    //  · "Sin empezar" saltaba por cada OF asignada y sin tocar, incluidas las
    //    que te habías asignado tú. Autoasignarte cinco partes eran cinco
    //    avisos de tus propios actos. Fuera: que otro te dé trabajo ya lo dice
    //    "recibida", que sale del registro y sabe QUIÉN lo hizo (ver avisos.ts).
    //  · "Me toca revisar" cubría también `en_revision`, o sea lo que ya estás
    //    revisando ahora mismo — y con "Coger y empezar" te avisaba de una
    //    revisión que acababas de coger tú. Solo `por_revisar`: te lo han
    //    dejado y aún no lo has tocado.
    const out: AvisoSuelto[] = [];
    for (const p of procesadosAll) {
      for (const of of p.ofs) {
        if (of.revisorId === miId && of.estado === "por_revisar")
          out.push({ pedido: p, of, tipo: "revisar" });
        else if (of.autorId === miId && of.estado === "devuelta")
          out.push({ pedido: p, of, tipo: "devuelta" });
      }
    }

    // Pedidos míos ya completos: aviso a todos los implicados, porque un
    // pedido repartido puede quedarse listo y parado si cada uno da por hecho
    // que lo pasa el otro.
    for (const p of procesadosAll) {
      if (p.situacion !== "procesado") continue;
      if (!p.ofs.some((o) => o.autorId === miId)) continue;
      if (pedidoListoParaPasar(p)) out.push({ pedido: p, of: null, tipo: "pedidoCompleto" });
    }

    // Movimientos leídos del registro. Los ids se resuelven aquí: el servidor
    // manda ids crudos para no tener que cargar el tablero.
    // Las cuentas que no son del tablero (Producción, Dirección) salen de
    // personas: sin ellas, una nota de Belén o una mención a ella iría con su id.
    const nombre = (id: string | null) =>
      operarios.find((o) => o.id === id)?.nombre ?? personas.find((p) => p.id === id)?.nombre;
    for (const a of avisosMov) {
      const pedido = procesadosAll.find((p) => p.ofs.some((o) => o.id === a.ofId));
      const of = pedido?.ofs.find((o) => o.id === a.ofId);
      if (!pedido || !of) continue; // OF que ya no está en el tablero
      out.push({
        pedido,
        of,
        tipo: a.tipo,
        quien: nombre(a.quien),
        otro: nombre(a.otro),
        clave: a.clave,
      });
    }
    // Lo que le toca en sus OTRAS secciones (solo quien tiene `tambienEn`).
    for (const s of vecinasClave ? (vecinasClave.split(",") as SeccionId[]) : []) {
      out.push(...avisosDeOtraSeccion(pedidosVecinos[s] ?? [], s, miId, avisosMov, nombre));
    }
    // Notas que van conmigo: el servidor ya solo manda esas (ni las mías ni
    // las que no me nombran). El filtro de "no las mías" se queda por si acaso.
    //
    // La nota cuelga del CÓDIGO del pedido, no de su id: es lo que sobrevive al
    // paso al Historial. Por eso se busca por código, y si el pedido ya no
    // está en el tablero el aviso sale igual: una mención no se pierde porque
    // el pedido haya pasado a Producción. Abre el panel del Historial.
    for (const n of notasRecientes) {
      if (n.operarioId === miId) continue;
      // Las que escribe la propia web (el re-escaneo) tienen su propio aviso
      // más abajo; contarlas dos veces sería repetir la misma noticia.
      if (n.operarioId === OPERARIO_SISTEMA) continue;
      const pedido = procesadosAll.find((p) => p.codigo === n.pedido) ?? pedidoFueraDelTablero(n.pedido);
      const autor = n.autor ?? nombre(n.operarioId) ?? n.operarioId;
      out.push({
        pedido,
        of: null,
        tipo: "notaNueva",
        quien: autor,
        // La clave lleva el id de la nota: dos notas seguidas en el mismo
        // pedido son dos noticias, y con `pedido:tipo` la segunda se habría
        // agrupado con la primera y no habría sonado.
        clave: `nota:${n.id}`,
        texto: textoLlano(n.texto, nombre),
        motivo: motivoAviso(n, misDestinos, autor),
      });
    }

    // Parte re-escaneado. Sale del propio tablero (`scanCambiado`, que pone
    // getTablero leyendo lo que dejó el vigilante), así que no hace falta pedir
    // nada más. Solo le suena a quien lleva el pedido, y callado mientras está
    // parado por Producción (ver avisaParteNuevo). Cada uno lo quita de SU
    // campana; "Ya lo he visto" apaga el distintivo del pedido, que es de todos.
    for (const p of procesadosAll) {
      if (avisaParteNuevo(p, miId))
        out.push({ pedido: p, of: null, tipo: "parteNuevo", clave: `parte:${p.scanMarca ?? ""}` });
    }

    // El mismo aviso para los pedidos ya PASADOS: fuera del tablero no hay fila
    // que lleve el distintivo, y el re-escaneo se quedaba en una nota callada
    // del hilo. Abre su ficha del Historial, donde está el «Ya lo he visto».
    // A quien llevaba sus OF, o a todos si no las llevaba nadie.
    for (const parte of partesPasados) {
      if (!avisaPartePasado(parte, miId)) continue;
      // Si ya hay aviso de este pedido vivo en la lista, no se repite.
      if (procesadosAll.some((p) => p.codigo === parte.codigo)) continue;
      out.push({
        pedido: pedidoFueraDelTablero(parte.codigo),
        of: null,
        tipo: "partePasado",
        clave: `parte:${parte.marca}`,
      });
    }

    // Trabajo aparecido en un pedido que ya se había pasado a Producción. Lo
    // deduce el servidor al fusionar el overlay (ver `aplicarOverlay`): el
    // pedido vuelve al tablero y trae dentro qué OF lo han reabierto. Sin este
    // aviso el pedido reaparecería sin más, y nadie sabría por qué está ahí
    // uno que se dio por cerrado hace semanas.
    //
    // Solo mientras la OF no tenga dueño: la misma regla que el chip de la
    // tarjeta (`avisaDeOFNueva`). Coger la OF contesta la pregunta que hace el
    // aviso, y hasta que se aprobara seguía sonando.
    for (const p of procesadosAll) {
      for (const id of p.reabiertoPor ?? []) {
        const of = p.ofs.find((o) => o.id === id);
        if (of && of.autorId === null) out.push({ pedido: p, of, tipo: "ofNueva" });
      }
      // OF que llegó a un pedido tuyo después de cogerlo (AR.26.06003). Solo
      // a quien lo lleva: a los demás ya se lo dice la banda de la tarjeta.
      const llegadas = ofsLlegadasSinDueno(p);
      if (llegadas.duenos.includes(miId))
        for (const of of llegadas.ofs) out.push({ pedido: p, of, tipo: "ofLlegada" });
    }
    return agruparAvisos(out);
  }, [procesadosAll, miId, espectador, avisosMov, operarios, notasRecientes, misDestinos, personas, vecinasClave, pedidosVecinos, partesPasados]);

  // ── Avisos deducidos ya abiertos ──
  // En localStorage y no en el servidor como los de movimiento: estos se
  // vuelven a deducir del tablero en cada render, así que perder el descarte
  // solo hace que el aviso reaparezca —y sigue siendo cierto—, mientras que un
  // movimiento sin marcar no hay forma de recuperarlo. Y sobre todo, podarlos
  // exige saber qué avisos siguen vivos, o sea el tablero entero: justo lo que
  // /api/avisos está diseñado para NO cargar (7-15 s contra RPS). Aquí el
  // tablero ya está en memoria.
  // La sección de la PERSONA, no la lista que está mirando. Dirección recibe
  // todo aunque no haya encendido «Ver como Dirección».
  const esDireccion = sesion?.roles.includes("direccion") ?? false;
  const perfilNovedades = useMemo<PerfilNovedades>(() => {
    if (esDireccion) return "direccion";
    const persona = CATALOGO_OPERARIOS.find((o) => o.id === miId);
    return [persona?.seccion ?? SECCION_POR_DEFECTO, ...(persona?.tambienEn ?? [])];
  }, [miId, esDireccion]);
  const novedades = useNovedades(miId, perfilNovedades);
  // Se ha desplegado con la pestaña abierta: se pone al día sola, y solo
  // avisa si trae novedades para esta persona (ver `VersionNueva`).
  const versionNueva = useVersionNueva(perfilNovedades);
  // La guía de revisión, abierta desde el menú para leerla en frío. La de
  // trabajar está en la propia tarjeta de "Revisando"; esta es la de consulta.
  const [guiaAbierta, setGuiaAbierta] = useState(false);
  const [impresorasAbiertas, setImpresorasAbiertas] = useState(false);

  const [descartes, setDescartes] = useState<{ opId: string | null; claves: string[] }>({
    opId: null,
    claves: [],
  });
  // `seccionActual` (qué lista se está mirando) se define más arriba, antes de
  // la campana: ver allí.
  const { visibles: avisosVisibles, vigentes } = useMemo(
    () => aplicarDescartes(notifItems, descartes.claves, seccionActual, espectador),
    [notifItems, descartes.claves, seccionActual, espectador],
  );
  // Para `verAvisosDe`, que se llama al abrir un pedido y necesita los avisos
  // de AHORA sin recrearse en cada vuelta del tablero. Se escriben en un efecto
  // y no durante el render: es lo que pide react-hooks/refs, y es el mismo
  // patrón de `avisosMovRef`.
  const notifItemsRef = useRef<NotifItem[]>([]);
  const seccionRef = useRef<SeccionId>(seccionActual);
  useEffect(() => {
    notifItemsRef.current = notifItems;
    seccionRef.current = seccionActual;
  }, [notifItems, seccionActual]);

  // Los números de las pestañas y del título salen de lo que la campana enseña
  // AHORA, no de todos los avisos deducidos. Contaban sobre la lista sin
  // descartar, así que abrir un aviso lo quitaba de la campana pero dejaba el
  // número puesto: salía un "2" en Revisión sin nada detrás que abrir. Un
  // número que no lleva a ninguna parte es peor que no ponerlo.
  // Los de otra sección no: el número va en las pestañas de ESTA lista, y ahí
  // no hay nada que abrir. Esos ya salen en la campana, rotulados.
  const misPorRevisar = avisosVisibles.filter((i) => i.tipo === "revisar" && !i.seccion).length;
  const misDevueltas = avisosVisibles.filter((i) => i.tipo === "devuelta" && !i.seccion).length;

  // Aviso visible aunque la pestaña esté al fondo: "(2) CoordinaOT".
  useEffect(() => {
    const n = misPorRevisar + misDevueltas;
    document.title = n > 0 ? `(${n}) Coordina` : "Coordina";
  }, [misPorRevisar, misDevueltas]);
  // Ajuste durante el render, no en un efecto (que además el lint rechaza):
  // React descarta este render y repite con el valor bueno, sin pintar el
  // estado intermedio. Las dos ramas son excluyentes a propósito: encadenar
  // dos setState en la misma pasada haría que el segundo pisara al primero.
  if (descartes.opId !== miId) {
    // Cambio de técnico: los descartes son suyos, no se heredan.
    setDescartes({ opId: miId, claves: leerDescartes(miId) });
  } else if (
    !espectador &&
    notasCargadas &&
    // Y los pedidos que hay delante tienen que ser LOS DE ESTA SECCIÓN. Al
    // volver de Diseño Gráfico a Oficina Técnica, la sección cambia en el acto
    // pero los pedidos siguen siendo los de antes —o ninguno— hasta que
    // contesta el fetch; en esa ventana la poda creía estar mirando OT sin un
    // solo aviso vivo y se llevaba por delante todos sus descartes. Al
    // siguiente render los avisos volvían a salir sin apagar, y la campana los
    // cantaba otra vez. Es el mismo fallo que ya cubría `notasCargadas`: podar
    // contra una foto incompleta.
    seccionDeLosPedidos === seccionActual &&
    vigentes.length !== descartes.claves.length
  ) {
    // Poda: un descarte solo vale mientras exista el aviso que apaga. Al
    // desaparecer la situación se borra, y si vuelve a darse el aviso suena
    // otra vez —te devuelven la misma OF por segunda vez y te enteras—. De
    // paso, la lista guardada no puede crecer más que los avisos vivos.
    //
    // NO SE PODA HASTA QUE HAYAN LLEGADO LAS NOTAS, y esto no es una
    // precaución teórica: era un fallo que se veía. `notasRecientes` empieza
    // vacío y se llena por fetch, así que en el primer render NINGÚN aviso de
    // nota existe todavía; la poda concluía que sus descartes ya no apagaban
    // nada y los borraba de localStorage. Cuando el fetch contestaba, las
    // notas volvían a salir SIN descarte y la campana las cantaba otra vez.
    // O sea: cada recarga de la página resucitaba los avisos de notas ya
    // vistas, que es lo que el equipo describía como "vuelven a salir notas
    // más antiguas".
    //
    // Los demás avisos deducidos salen del tablero, que llega con el HTML, así
    // que a ellos no les pasa. Si el fetch de notas falla no se poda en toda la
    // sesión, y eso está bien: no podar solo deja crecer una lista de textos,
    // mientras que podar de más resucita avisos que alguien ya atendió.
    setDescartes({ opId: miId, claves: vigentes });
  }
  useEffect(() => {
    // Mirar como Dirección no debe modificar la memoria de avisos del técnico.
    if (espectador || !descartes.opId) return;
    try {
      localStorage.setItem(`${DESCARTES_KEY}:${descartes.opId}`, JSON.stringify(descartes.claves));
    } catch {}
  }, [descartes, espectador]);

  /** Abrir el pedido ES haber visto sus avisos: se apagan solos, sin un botón
   *  más que pulsar. Da igual por dónde se abra —la campana, el tablero, la
   *  Lista—: si solo lo hiciera la campana, quien ve la OF aparecer en su zona
   *  y la abre desde ahí arrastraría el aviso hasta que caducase. */
  const verAvisosDe = useCallback(
    (pedidoId: string, ofIds?: readonly string[]) => {
      if (!miId) return;

      // Los DEDUCIDOS (nota nueva, listo para pasar, OF nueva, devuelta…) no
      // tienen fila que marcar en el servidor: se apagan guardando su
      // identidad, igual que al pulsarlos en la campana. Sin esto solo los
      // apagaba la campana, así que quien abría el pedido desde el tablero y
      // leía la nota se quedaba el aviso puesto para siempre.
      //
      // Por refs y no por dependencias: esto lo llama cada apertura de pedido,
      // y meter `notifItems` en las dependencias recrearía el callback —y con
      // él los de las tarjetas— en cada vuelta del tablero.
      const vistos = descartesDePedido(notifItemsRef.current, pedidoId, seccionRef.current);
      if (vistos.length > 0) {
        setDescartes((prev) => {
          const nuevas = vistos.filter((c) => !prev.claves.includes(c));
          return nuevas.length === 0 ? prev : { ...prev, claves: [...prev.claves, ...nuevas] };
        });
      }

      // `ofIds` llega cuando el pedido NO está en la lista de delante (un aviso
      // de otra sección, ver `irANotificacion`): sus OF no se pueden buscar ahí.
      const suyas = new Set(
        ofIds ?? pedidosRef.current.find((p) => p.id === pedidoId)?.ofs.map((o) => o.id) ?? [],
      );
      const claves = avisosMovRef.current.filter((a) => suyas.has(a.ofId)).map((a) => a.clave);
      if (claves.length === 0) return;
      setAvisosMov((prev) => prev.filter((a) => !claves.includes(a.clave)));
      fetch("/api/avisos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operarioId: miId, claves }),
      }).catch(() => {});
    },
    [miId],
  );
  const abrirPedido = useCallback(
    (pedidoId: string) => {
      verAvisosDe(pedidoId);
      setOpenId(pedidoId);
    },
    [verAvisosDe],
  );
  /** Abrir un aviso de la campana lo apaga. Solo ESE: del mismo pedido puedes
   *  tener una OF por revisar y otra devuelta, y atender una no es haber visto
   *  la otra. Los de movimiento no pasan por aquí, ya los apaga `verAvisosDe`
   *  contra el servidor. */
  const [abrirTrasCambio, setAbrirTrasCambio] = useState<{
    id: string;
    seccion: SeccionId;
  } | null>(null);
  // Cuando llegan los pedidos de la sección destino se abre la ficha. Se hace
  // al renderizar y no en un efecto (react-hooks/set-state-in-effect), y va
  // antes de cualquier return temprano, como el resto de hooks.
  if (abrirTrasCambio && seccionDeLosPedidos === abrirTrasCambio.seccion) {
    setOpenId(abrirTrasCambio.id);
    setAbrirTrasCambio(null);
  }
  const irANotificacion = useCallback(
    (destino: Vista, item: NotifItem) => {
      if (esDescartable(item)) {
        const clave = identidadAviso(item, seccionActual);
        setDescartes((prev) =>
          prev.claves.includes(clave) ? prev : { ...prev, claves: [...prev.claves, clave] },
        );
      }
      // Nota de un pedido que ya no está en el tablero: su panel del
      // Historial, de solo lectura, como el buscador.
      if (esPedidoFueraDelTablero(item.pedido)) {
        setOpenId(null);
        setHistorialAbierto(item.pedido.codigo);
        return;
      }
      setVista(destino);
      // Aviso de OTRA sección (Manuel en Impresión, trabajo en Diseño): se
      // cambia a esa lista y se deja el pedido marcado para abrir. La ficha
      // sale en cuanto llega el tablero de esa lista, con el mecanismo de
      // siempre (`openId` se busca en los pedidos que haya delante).
      if (item.seccion && item.seccion !== seccionActual) {
        cambiarSeccion(item.seccion);
        verAvisosDe(
          item.pedido.id,
          item.pedido.ofs.map((o) => o.id),
        );
        // No se abre ya: mientras llega la lista nueva los pedidos de delante
        // siguen siendo los de la sección vieja, y un pedido que está en las
        // dos listas abriría la ficha equivocada. Se abre arriba, al
        // renderizar, cuando los pedidos son los de la sección destino.
        setAbrirTrasCambio({ id: item.pedido.id, seccion: item.seccion });
        return;
      }
      abrirPedido(item.pedido.id);
    },
    [abrirPedido, seccionActual, cambiarSeccion, verAvisosDe],
  );
  /** Quitar un aviso de MI campana sin abrir el pedido. A nadie más se le
   *  apaga: el descarte vive en este navegador y a nombre de quien lo pulsa. */
  const descartarAviso = useCallback(
    (item: NotifItem) => {
      if (!esDescartable(item)) return;
      const clave = identidadAviso(item, seccionActual);
      setDescartes((prev) =>
        prev.claves.includes(clave) ? prev : { ...prev, claves: [...prev.claves, clave] },
      );
    },
    [seccionActual],
  );
  const openFacet = useCallback((f: Facet) => abrirPedido(f.pedido.id), [abrirPedido]);
  // El panel de un compañero es un modal: la ficha que se abre desde él no lo
  // es y quedaría debajo, inerte. Se cierra antes, como el «+N más» de una fase.
  const abrirDesdeCompanero = useCallback(
    (f: Facet) => {
      closeExpanded();
      openFacet(f);
    },
    [closeExpanded, openFacet],
  );
  const openPedidoCb = useCallback((p: Pedido) => abrirPedido(p.id), [abrirPedido]);
  const closeDrawer = useCallback(() => setOpenId(null), []);

  // ── mutaciones: estado local + persistencia en el servidor (SQLite) ──
  // El servidor guarda el snapshot completo de flujo de cada OF tocada
  // (autor, revisor, estado, observación); getTablero() lo fusiona al servir,
  // así el tablero sobrevive recargas y se comparte entre navegadores.
  // Cuando otro coge lo que tú ibas a coger (ver `ConflictoAutor` en
  // estado-db.ts): qué pedido y quién, para el aviso de arriba.
  const [yaCogido, setYaCogido] = useState<{ codigos: string[]; nombres: string[] } | null>(null);
  const avisarYaCogido = useCallback((conflictos: ConflictoAutorOF[]) => {
    const ids = new Set(conflictos.map((c) => c.ofId));
    const codigos = [...new Set(pedidosRef.current.filter((p) => p.ofs.some((o) => ids.has(o.id))).map((p) => p.codigo))];
    setYaCogido({ codigos, nombres: [...new Set(conflictos.map((c) => c.nombre))] });
  }, []);
  const guardarEstado = useCallback(
    (payload: {
      motivo: string;
      previosOF?: Array<{
        ofId: string;
        autorId: string | null;
        revisorId: string | null;
        estado: EstadoOF;
        observacion: string | null;
      }>;
      cambiosOF?: Array<{
        ofId: string;
        autorId: string | null;
        revisorId: string | null;
        estado: EstadoOF;
        observacion: string | null;
      }>;
      completarPedidoId?: string;
      /** OFs del pedido que se pasa a Producción: son las que se marcan como
       *  finalizadas en OLANET. Van explícitas porque el servidor no sabe qué
       *  OFs tiene un pedido sin volver a la vista de RPS, que tarda 7-15 s. */
      ofIdsPedido?: string[];
      cortarFichajeDe?: string[];
      /** Ids que salen de `of_retenida` (los manda "volver_a_plantear"). */
      quitarRetenida?: string[];
      /** La sección del pedido sobre el que se actúa, si no es la que se mira.
       *  La manda «Impreso»: ver `marcarImpreso`. */
      seccion?: SeccionId;
      /** Solo con `completar` en OT: false = pasar sin imprimir el
       *  planteamiento. Ausente = se imprime. */
      imprimirPlanteamiento?: boolean;
      mandarCorreo?: boolean;
      correoStock?: boolean;
      reenviarStock?: boolean;
      /** Lo elegido a mano en el aviso de pasar; ausente = la norma. */
      planteamiento?: EleccionPase;
      /** Nota del correo sin cambiar nada más (ver `leerNotaCorreo`). */
      notaCorreo?: string;
      /** Orientación y partes a mano del reparto por tamaño (ver `AjustesImpresion`). */
      impresion?: AjustesImpresion;
      /** Qué PDF se imprimen cuando alguno ya salió antes (OF pasada suelta). */
      imprimirSolo?: string[];
    }) => {
      // Cortar el reloj por AQUI cuenta igual que un POST de fichaje, y hay que
      // decirlo: el sondeo de /api/fichaje solo descarta su respuesta si
      // `postSeqRef` ha cambiado desde que arrancó. Sin esto, una consulta ya
      // en vuelo al aprobar devolvía la foto de ANTES del corte, pasaba el
      // guardián y reponía el reloj en pantalla —"Pausar" reaparecía sobre una
      // OF ya aprobada— hasta el sondeo siguiente, o sea hasta 30 s.
      if (payload.cortarFichajeDe?.length) postSeqRef.current += 1;
      // Qué OF tenía en pantalla cada pedido al que se le pone autor: la que
      // llegue después saldrá con el aviso «OF nueva» (ver `ofsLlegadas`).
      const ofsVistas: Record<string, string[]> = {};
      for (const c of payload.cambiosOF ?? []) {
        if (c.autorId === null) continue;
        const p = pedidosRef.current.find((x) => x.ofs.some((o) => o.id === c.ofId));
        if (p && !ofsVistas[p.id]) ofsVistas[p.id] = p.ofs.map((o) => o.id);
      }
      // EN FILA, uno detrás de otro: si llegan al revés, gana la foto vieja
      // (ver lib/cola-guardados.ts).
      return colaGuardados.current!.encolar(() =>
        fetch("/api/estado", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...payload,
            operarioId: miId,
            seccion: payload.seccion ?? seccionActual,
            ...(Object.keys(ofsVistas).length > 0 ? { ofsVistas } : {}),
          }),
        })
          .then(async (r): Promise<ResultadoGuardado> => {
            if (r.status === 409) {
              const d = (await r.json().catch(() => null)) as { conflictos?: ConflictoAutorOF[] } | null;
              if (d?.conflictos?.length) {
                // Otro lo cogió antes. No se ha guardado nada: se dice quién
                // (el tablero se trae abajo, al salir de la cola).
                avisarYaCogido(d.conflictos);
                return { ok: false, conflictos: d.conflictos };
              }
            }
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return { ok: true };
          })
          .catch((e): ResultadoGuardado => {
            // La UI ya aplicó el cambio (optimista). Si el guardado falla, el
            // siguiente polling repondrá la verdad del servidor.
            console.warn("[coordina] no se pudo guardar el cambio:", e);
            return { ok: false };
          }),
      ).then((r) => {
        // Tras un choque, el tablero YA: es lo que deshace lo pintado y enseña
        // quién lo tiene. FUERA de la cola y no dentro: el sondeo descarta lo
        // que pidió mientras había un guardado en vuelo (ver `traer`), y desde
        // dentro este guardado aún contaba como en vuelo.
        if (!r.ok && r.conflictos) refrescarTableroRef.current?.();
        return r;
      });
    },
    [miId, seccionActual, avisarYaCogido],
  );
  const persistir = useCallback(
    async (payload: Parameters<typeof guardarEstado>[0]) => (await guardarEstado(payload)).ok,
    [guardarEstado],
  );

  const snapshotDe = (of: OF) => ({
    ofId: of.id,
    autorId: of.autorId,
    revisorId: of.revisorId,
    estado: of.estado,
    observacion: of.observacion ?? null,
    // Cada mutación manda el snapshot COMPLETO de la OF (ver guardarMutacion
    // en estado-db.ts). El servidor ya no se fía de este campo —copia la
    // marca guardada salvo en "volver a plantear"—, pero se manda igual para
    // que el snapshot diga la verdad de la OF.
    cerradaRps: of.cerradaRps ?? null,
  });

  const mut = useCallback(
    (
      ofIds: Set<string>,
      fn: (of: OF) => OF,
      motivo?: string,
      /** OFs cuyo fichaje abierto tiene que cerrar el servidor (ver persistir).
       *  Este navegador solo puede cerrar el suyo, y ni siquiera con la hora
       *  buena: el reloj oficial del fichaje es el del servidor. */
      cortarFichajeDe?: string[],
      /** Ids que salen de `of_retenida` (los manda "volver_a_plantear"). */
      quitarRetenida?: string[],
    ) => {
      const cambios: ReturnType<typeof snapshotDe>[] = [];
      setPedidosSync((prev) =>
        prev.map((p) => ({
          ...p,
          ofs: p.ofs.map((of) => {
            if (!ofIds.has(of.id)) return of;
            const nueva = fn(of);
            if (motivo && nueva !== of) cambios.push(snapshotDe(nueva));
            return nueva;
          }),
        })),
      );
      if (motivo && cambios.length > 0)
        persistir({ motivo, cambiosOF: cambios, cortarFichajeDe, quitarRetenida });
    },
    [setPedidosSync, persistir],
  );
  /** Saca de MI intervalo abierto las OF que acaban de dejar de ser mías.
   *
   *  El corte de verdad lo hace el servidor (`cortarFichajeDe`), que es quien
   *  tiene la hora oficial y puede cortarle el fichaje a otra persona. Pero mi
   *  navegador también tiene que enterarse: `ficharOFs` reenvía TODO lo que
   *  cree tener abierto, así que si sigue contando esta OF, el siguiente
   *  "Fichar" la reabriría en el servidor y me imputaría tiempo de un trabajo
   *  que ya no es mío. No hace falta POST: el servidor ya la cerró. */
  const soltarDeMiFichaje = useCallback((ofIds: readonly string[]) => {
    setFichaje((f) => {
      const ab = abierto(f);
      if (!ab || !ab.ofIds.some((id) => ofIds.includes(id))) return f;
      const resto = ab.ofIds.filter((id) => !ofIds.includes(id));
      return fichar(f, resto, ab.rol, ab.operarioId, new Date().toISOString());
    });
  }, []);

  const moverOFs = useCallback(
    (ofIds: Set<string>, autorId: string | null) => {
      const ids = [...ofIds];
      if (autorId === null) {
        // Volver a la bandeja sí resetea: deja de ser trabajo de nadie.
        const vueltas: ReturnType<typeof snapshotDe>[] = [];
        const previasV: ReturnType<typeof snapshotDe>[] = [];
        mut(ofIds, (of) => {
          // Fallo I-B (revisión Task 6): una OF cerrada en RPS no cambia de
          // estado por aquí. El servidor ya lo rechaza (/api/estado); esto
          // solo evita el parpadeo optimista de verla pasar a "pendiente" en
          // pantalla para que el siguiente sondeo la devuelva a su sitio.
          if (of.cerradaRps) return of;
          previasV.push(snapshotDe(of));
          const nueva: OF = {
            ...of,
            autorId: null,
            revisorId: null,
            estado: "pendiente",
            fichandoRol: null,
          };
          vueltas.push(snapshotDe(nueva));
          return nueva;
        });
        soltarDeMiFichaje(ids);
        persistir({
          motivo: "asignar",
          cambiosOF: vueltas,
          previosOF: previasV,
          cortarFichajeDe: ids,
        });
        return;
      }
      // Cambiar de autor por esta vía (el selector de pedido entero, o soltar
      // en la zona de alguien) es el mismo hecho que traspasar una OF suelta,
      // así que aplica la misma regla: `traspasarAutor` borra el revisor —se
      // nombró para el trabajo del autor anterior— y hay que cerrar el fichaje
      // que alguien tuviera abierto. Sin esto se podía acabar siendo autor y
      // revisor de la misma OF, que es la regla dura del dominio.
      const cambios: ReturnType<typeof snapshotDe>[] = [];
      const previas: ReturnType<typeof snapshotDe>[] = [];
      mut(ofIds, (of) => {
        // Fallo I-B: una OF cerrada en RPS no cambia de autor por aquí (ver
        // el comentario gemelo más arriba, en la rama "quitar autor").
        if (of.cerradaRps || of.autorId === autorId) return of;
        previas.push(snapshotDe(of));
        const nueva = traspasarAutor(of, autorId);
        cambios.push(snapshotDe(nueva));
        return nueva;
      });
      if (cambios.length === 0) return;
      soltarDeMiFichaje(ids);
      persistir({
        motivo: "asignar",
        cambiosOF: cambios,
        previosOF: previas,
        cortarFichajeDe: ids,
      });
    },
    [mut, persistir, soltarDeMiFichaje],
  );
  // Quitar el autor devuelve el pedido a la bandeja, y no solo eso: también
  // borra el revisor y deja las OF en "pendiente" (ver moverOFs). Es
  // reversible, pero le quita el trabajo de las manos a alguien —que se entera
  // por la campana, con un aviso "Ya no lo tienes tú"—, así que se pregunta.
  const [quitarAutorPendiente, setQuitarAutorPendiente] = useState<{
    pedidoId: string;
    quien: string;
  } | null>(null);
  // Quedarse con el pedido de un compañero desde su panel. Se pregunta SIEMPRE,
  // tenga trabajo fichado o no: es quitarle algo de las manos a alguien, y el
  // aviso le llega por la campana. El tiempo que ya echó no se toca — sigue
  // siendo suyo (ver `traspasarAutor`, que solo cambia el autor y borra el
  // revisor).
  // Sirve igual desde el panel de un compañero (un pedido entero) que desde la
  // ficha (una OF o varias): lo que se coge son OF.
  const [cogerPendiente, setCogerPendiente] = useState<{
    ofIds: string[];
    codigo: string;
    quien: string;
  } | null>(null);
  const nombreDe = useCallback(
    (id: string | null) => operarios.find((o) => o.id === id)?.nombre ?? "otra persona",
    [operarios],
  );
  const pedirCoger = useCallback(
    (f: Facet) =>
      setCogerPendiente({
        // Solo lo que se puede traspasar (pendiente, en curso, devuelta), igual
        // que «Coger» en la ficha: antes se llevaba también las que estaban
        // en revisión o aprobadas del grupo.
        ofIds: f.ofs.filter((o) => puedeTraspasarAutor(o)).map((o) => o.id),
        codigo: f.pedido.codigo,
        quien: nombreDe(f.locationId),
      }),
    [nombreDe],
  );
  // Desde la ficha: de quién son se mira en las propias OF. Si son de varias
  // personas, se dice "sus autores" en vez de nombrar solo a una.
  const pedirCogerOFs = useCallback(
    (ofIds: string[]) => {
      const pedido = pedidosRef.current.find((p) => p.ofs.some((o) => ofIds.includes(o.id)));
      if (!pedido) return;
      const autores = [...new Set(pedido.ofs.filter((o) => ofIds.includes(o.id)).map((o) => o.autorId))];
      setCogerPendiente({
        ofIds,
        codigo: pedido.codigo,
        quien: autores.length === 1 ? nombreDe(autores[0]) : "sus autores",
      });
    },
    [nombreDe],
  );
  const asignarPedido = useCallback(
    (autorId: string | null) => {
      const pedido = pedidosRef.current.find((p) => p.id === openId);
      if (!pedido) return;
      const ids = new Set(pedido.ofs.map((of) => of.id));
      const duenos = [...new Set(pedido.ofs.map((of) => of.autorId).filter(Boolean))] as string[];
      if (autorId === null && duenos.length > 0) {
        const quien = duenos
          .map((id) => operarios.find((o) => o.id === id)?.nombre ?? id)
          .join(" y ");
        setQuitarAutorPendiente({ pedidoId: pedido.id, quien });
        return;
      }
      moverOFs(ids, autorId);
    },
    [openId, moverOFs, operarios],
  );
  // Con el PEDIDO al que se refiere: sin él, el aviso se quedaba puesto y salía
  // en el siguiente pedido que abrías, aunque no lo hubieras ni empezado
  // (Iván, 16/10/2026, AR.26.05035). Solo se enseña en la ficha de ese pedido.
  const [mensajeRevisionDe, setMensajeRevisionDe] = useState<{ pedidoId: string | null; error: boolean; texto: string } | null>(null);
  const enviandoRevision = useRef(false);
  const pasarRevision = useCallback(async (ofIds: string[], revisorId: string) => {
    if (!miId || enviandoRevision.current) return false;
    enviandoRevision.current = true;
    const pedidoId = pedidosRef.current.find((p) => p.ofs.some((o) => o.id === ofIds[0]))?.id ?? null;
    const setMensajeRevision = (m: { error: boolean; texto: string } | null) =>
      setMensajeRevisionDe(m && { ...m, pedidoId });
    setMensajeRevision({ error: false, texto: "Mandando las OF a revisión…" });
    // Lo que había antes de pintar el pase, para devolverlo si el servidor no
    // lo guarda.
    let previos: Map<string, { estado: OF["estado"]; revisorId: string | null }> | null = null;
    try {
      // Foto síncrona, no la del último render. Si una sola ya no puede pasar,
      // se explica cuál es y no se nombra revisor en ninguna.
      const prep = prepararPaseRevision(pedidosRef.current, ofIds, revisorId, miId,
        new Set(abierto(fichajeRef.current)?.ofIds ?? []));
      // SE PINTA YA, sin esperar al servidor (Iván, 26/11/2026: «antes era
      // instantáneo y ahora pone cargando»). Elegir revisor dejaba el
      // selector en «Guardando…» lo que tardara el guardado —más con la pausa
      // del reloj recién mandada delante—. La regla de no mentir se mantiene
      // por el otro lado: si el servidor no lo guarda, las OF VUELVEN a como
      // estaban y sale el error. Nunca queda en pantalla un pase que no existe.
      previos = new Map(
        pedidosRef.current.flatMap((p) => p.ofs).filter((o) => ofIds.includes(o.id))
          .map((o) => [o.id, { estado: o.estado, revisorId: o.revisorId }]),
      );
      if (seccionRef.current === seccionActual) {
        const optimistas = new Map(prep.cambiosOF.map((c) => [c.ofId, c]));
        setPedidosSync((prev) => prev.map((p) => ({ ...p, ofs: p.ofs.map((of) => {
          const c = optimistas.get(of.id);
          return c ? { ...of, estado: c.estado, revisorId: c.revisorId, fichandoRol: null } : of;
        }) })));
        soltarDeMiFichaje(ofIds);
      }
      const resultado = await solicitarPaseRevision(ofIds, revisorId, miId, seccionActual);
      revisionGuardadaSeq.current += 1;
      postSeqRef.current += 1;
      // Solo después del guardado: un error no deja la pantalla diciendo que
      // está enviado mientras en el servidor sigue en la mesa de su autor.
      if (seccionRef.current === seccionActual) {
        const cambios = new Map(resultado.cambiosOF.map((c) => [c.ofId, c]));
        setPedidosSync((prev) => prev.map((p) => ({ ...p, ofs: p.ofs.map((of) => {
          const c = cambios.get(of.id);
          return c ? { ...of, estado: c.estado, revisorId: c.revisorId, fichandoRol: null } : of;
        }) })));
        soltarDeMiFichaje(ofIds);
      }
      setMensajeRevision({ error: false, texto: resultado.pendientes.length
        ? `Las OF seleccionadas ya están en revisión. El pedido sigue en Planteando porque quedan OF sin mandar: ${resultado.pendientes.join("; ")}.`
        : "Las OF seleccionadas ya se han mandado a revisión." });
      return true;
    } catch (e) {
      // Si ya se había pintado, se deshace: el servidor no lo tiene.
      const deshacer = previos;
      if (deshacer && seccionRef.current === seccionActual) {
        setPedidosSync((prev) => prev.map((p) => ({ ...p, ofs: p.ofs.map((of) => {
          const antes = deshacer.get(of.id);
          return antes ? { ...of, estado: antes.estado, revisorId: antes.revisorId } : of;
        }) })));
      }
      setMensajeRevision({ error: true, texto: e instanceof Error ? e.message : "No se ha podido guardar el pase a revisión. Vuelve a intentarlo." });
      return false;
    } finally {
      enviandoRevision.current = false;
    }
  }, [miId, seccionActual, setPedidosSync, soltarDeMiFichaje]);
  // Traspasar UNA OF a otro operario. `mut` no vale tal cual: hay que mandar
  // también `cortarFichajeDe` para que el servidor cierre el fichaje que el
  // anterior tuviera abierto sobre ella (no lo puede hacer este navegador).
  const traspasarAutorOF = useCallback(
    (ofId: string, autorId: string) => {
      const antes = pedidosRef.current
        .flatMap((p) => p.ofs)
        .find((o) => o.id === ofId);
      if (!antes || antes.autorId === autorId) return;
      const nueva = traspasarAutor(antes, autorId);
      mut(new Set([ofId]), () => nueva);
      soltarDeMiFichaje([ofId]);
      persistir({
        motivo: "traspaso",
        cambiosOF: [snapshotDe(nueva)],
        previosOF: [snapshotDe(antes)],
        cortarFichajeDe: [ofId],
      });
    },
    [mut, persistir, soltarDeMiFichaje],
  );
  // Cambiar quién revisa. Si la revisión ya había empezado, la OF vuelve a
  // "por revisar" y hay que cerrar el fichaje de revisión del anterior: su
  // tiempo se queda guardado a su nombre, pero deja de correr.
  const cambiarRevisorOF = useCallback(
    (ofId: string, revisorId: string) => {
      const antes = pedidosRef.current.flatMap((p) => p.ofs).find((o) => o.id === ofId);
      if (!antes || antes.revisorId === revisorId) return;
      // `cambiarRevisor` devuelve la OF en "por revisar", así que llamarlo
      // desde un estado que no lo admite (una OF ya aprobada) la desaprobaría
      // sin que nadie lo haya pedido.
      if (!puedeCambiarRevisor(antes)) return;
      let nueva: OF;
      try {
        nueva = cambiarRevisor(antes, revisorId);
      } catch {
        // cambiarRevisor() lanza si revisorId === autorId (regla dura: revisor
        // ≠ autor). Los botones de compañeros ya lo filtran y es inalcanzable,
        // pero el resto del código no confía en eso: mismo criterio que el
        // try/catch por-OF de mut(), se ignora en vez de tumbar el manejador.
        return;
      }
      mut(new Set([ofId]), () => nueva);
      if (antes.estado === "en_revision") soltarDeMiFichaje([ofId]);
      persistir({
        motivo: MOTIVO_CAMBIO_REVISOR,
        cambiosOF: [snapshotDe(nueva)],
        previosOF: [snapshotDe(antes)],
        cortarFichajeDe: antes.estado === "en_revision" ? [ofId] : undefined,
      });
    },
    [mut, persistir, soltarDeMiFichaje],
  );
  // ── API de fichaje del Board ──
  const ahora = () => new Date().toISOString();

  // Envía la intención al server (fuente de la hora) y reconcilia el estado
  // local con lo que devuelve. Fire-and-forget: si falla la red, se conserva
  // el optimista y la siguiente acción/carga lo corrige.
  const postFichaje = useCallback(
    (ofIds: string[], rol: Rol) => {
      if (!miId) return;
      postSeqRef.current += 1;
      fetch("/api/fichaje", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operarioId: miId, ofIds, rol }),
      })
        .then((r) => {
          // De aquí sale el `inicio` del intervalo, con la hora del SERVIDOR:
          // es el momento de apuntar cuánto se aparta de la de este navegador
          // (ver lib/reloj-servidor.ts). Sin esto, el contador se queda a cero
          // hasta que el reloj local alcanza al del servidor.
          anotarDesfase(r.headers.get("date"));
          return r.ok ? r.json() : null;
        })
        .then((d: { fichaje: Fichaje } | null) => {
          if (d?.fichaje) setFichaje(d.fichaje);
        })
        .catch(() => {});
    },
    [miId, anotarDesfase],
  );

  const ficharOFs = useCallback(
    (ofIds: string[], rol: Rol) => {
      if (!miId) return;
      // Regla del spec ("ligado suave"): fichar una OF pendiente la pasa a
      // en_curso (igual una devuelta, vía "retomar"). Se aplica con
      // aplicarAccion() directamente sobre mut(), NO con ejecutarAccion(),
      // para no volver a entrar aquí (ejecutarAccion → efectoFichaje
      // "arranca" → ficharOFs sería recursión). Si la OF ya está en_curso
      // (p.ej. porque ejecutarAccion ya la transicionó antes de llamarnos),
      // aplicarAccion() lanza y el catch por-OF la deja tal cual: no hay
      // doble transición ni fichaje duplicado.
      mut(
        new Set(ofIds),
        (of) => {
          try {
            if (of.estado === "pendiente") return aplicarAccion(of, "empezar_planteo");
            if (of.estado === "devuelta") return aplicarAccion(of, "retomar");
            // Mismo ligado para el revisor: fichar una OF "por revisar" (rol
            // revisar) la pasa a en_revision. Requiere revisor asignado; si no
            // lo tiene, aplicarAccion lanza y el catch la deja como está.
            if (of.estado === "por_revisar" && rol === "revisar")
              return aplicarAccion(of, "empezar_revision");
            return of;
          } catch {
            return of;
          }
        },
        "fichar",
      );
      const ab = abierto(fichajeRef.current);
      const conjunto = ab && ab.rol === rol ? [...ab.ofIds, ...ofIds] : ofIds;
      setFichaje((f) => fichar(f, conjunto, rol, miId, ahora())); // optimista
      postFichaje(conjunto, rol);
    },
    [miId, mut, postFichaje],
  );

  /** Saca varias OF del reloj de una vez.
   *
   *  No es llamar N veces a `desficharOF`: cada llamada cierra el tramo abierto
   *  y abre otro con lo que queda (ver `fichar`), así que parar un pedido de
   *  cuatro OF dejaba tres tramos de duración cero por el camino y mandaba
   *  cuatro POST seguidos, cada uno con una foto distinta. Un solo corte deja
   *  un solo tramo y una sola petición. */
  const desficharVarias = useCallback(
    (ofIds: readonly string[]) => {
      const ab = abierto(fichajeRef.current);
      if (!ab) return;
      const fuera = new Set(ofIds);
      const resto = ab.ofIds.filter((id) => !fuera.has(id));
      if (resto.length === ab.ofIds.length) return; // no corría ninguna
      setFichaje((f) => fichar(f, resto, ab.rol, ab.operarioId, ahora())); // optimista
      postFichaje(resto, ab.rol);
    },
    [postFichaje],
  );

  const desficharOF = useCallback(
    (ofId: string) => desficharVarias([ofId]),
    [desficharVarias],
  );

  // Pausa global del fichaje. Solo la usa el aviso de "llevas 3 h fichando"
  // del panel "Mi fichaje": el resto de pausas y reanudaciones son por OF o
  // por pedido, con su nombre delante (ver MiFichaje y AccionesOF).
  const pausarTodo = useCallback(() => {
    setFichaje((f) => pausar(f, ahora())); // optimista
    postFichaje([], "plantear"); // rol ignorado al pausar (ofIds vacío)
  }, [postFichaje]);

  // Si el servidor cerró un fichaje mío solo (latido perdido, ver el efecto
  // de más abajo), me entero al cargar: si no, mañana veo menos tiempo del
  // que esperaba y no sé por qué. Solo dura hasta que lo cierre (o cambie de
  // identidad): no es un historial, es un aviso de "esto pasó mientras no
  // mirabas".
  const [avisoCierreAuto, setAvisoCierreAuto] = useState<{ ofIds: string[]; fin: string } | null>(
    null,
  );

  // Al conocer quién soy, adopto MI fichaje del server (verdad compartida).
  // No se migra el localStorage previo (era contra datos mock).
  useEffect(() => {
    if (!miId || espectador) return;
    let cancelado = false;
    const traer = (conAviso: boolean) => {
      const seqAlArrancar = postSeqRef.current;
      fetch(`/api/fichaje?operarioId=${encodeURIComponent(miId)}`, { cache: "no-store" })
        .then((r) => {
          // También al cargar: con un fichaje ya abierto de antes, el contador
          // tiene que salir bien desde el primer pintado, sin esperar a que se
          // pulse nada.
          anotarDesfase(r.headers.get("date"));
          // Mismo caso que en el sondeo de avisos: un 401 con el login
          // encendido significa que el servidor ya no te reconoce, y seguir
          // preguntando solo dejaría el reloj congelado sin decir por qué.
          if (loginActivo && r.status === 401) {
            if (!cancelado) setSesion(null);
            return null;
          }
          return r.ok ? r.json() : null;
        })
        .then(
          (
            d: {
              fichaje: Fichaje;
              avisoCierre: { ofIds: string[]; fin: string } | null;
            } | null,
          ) => {
            if (cancelado) return;
            // No pisar un POST emitido tras arrancar esta carga (la carga
            // inicial trae un snapshot que puede ser anterior a una acción del
            // usuario).
            if (d?.fichaje && postSeqRef.current === seqAlArrancar) {
              setFichaje(d.fichaje);
            }
            if (conAviso && d?.avisoCierre) setAvisoCierreAuto(d.avisoCierre);
          },
        )
        .catch(() => {});
    };
    traer(true);
    // Y se repite, al mismo ritmo que el tablero. No es un lujo: si otro me
    // traspasa una OF que yo tenía fichada, el servidor cierra mi intervalo
    // pero mi navegador no se entera de nada, y al siguiente "Fichar" volvería
    // a mandar esa OF —`ficharOFs` reenvía lo que cree tener abierto— y la
    // reabriría, imputándome tiempo de un trabajo que ya no es mío.
    const id = setInterval(() => traer(false), 30_000);
    refrescarFichajeRef.current = () => traer(false);
    return () => {
      cancelado = true;
      clearInterval(id);
      refrescarFichajeRef.current = null;
    };
  }, [miId, anotarDesfase, loginActivo, espectador]);

  // ── Latido: mientras tengo un fichaje corriendo, aviso al server de que la
  // pestaña sigue viva (ver /api/fichaje/latido). Se para al pausar
  // (`hayFichajeAbierto` pasa a false) y al desmontar. Si el aviso deja de
  // llegar más de 5 min, el server cierra el intervalo con la hora del ÚLTIMO
  // latido, no con la hora en que se dio cuenta (cerrarPorInactividad).
  //
  // OJO CON LAS DEPENDENCIAS. Este efecto dependía de `fichaje` entero, y el
  // sondeo de arriba hace `setFichaje` con el objeto recién parseado CADA 30 s:
  // referencia nueva, efecto desmontado y `setInterval` arrancado otra vez
  // desde cero. Con el temporizador a 60 s eso significa que NO LLEGABA NINGÚN
  // LATIDO NUNCA — el reloj se sostenía solo con los latidos que registra
  // `guardarFichaje` en cada pulsación, así que bastaban 5 minutos sin tocar la
  // web (por ejemplo, fichando en la herramienta de siempre) para que el
  // servidor diera la pestaña por muerta y cerrara el fichaje. De ahí el
  // "se cortó solo" y que la pausa dejara de responder: el intervalo ya estaba
  // cerrado en el servidor.
  //
  // Así que la dependencia es un BOOLEANO ("¿hay algo corriendo?"), que solo
  // cambia al fichar y al pausar. Y el periodo baja a 30 s: los navegadores
  // frenan los temporizadores de las pestañas de fondo a uno por minuto, y con
  // 60 s se rozaba justo el límite de la tolerancia.
  const hayFichajeAbierto = abierto(fichaje) !== null;
  useEffect(() => {
    if (!miId || !hayFichajeAbierto) return;
    const latir = () =>
      fetch("/api/fichaje/latido", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operarioId: miId }),
      }).catch(() => {}); // sin red: el siguiente tick lo reintenta
    latir(); // uno de entrada: al recargar con un fichaje ya abierto, el último
    // latido puede ser de hace rato y no hay que esperar al primer tick.
    const id = setInterval(latir, 30_000);
    // Volver a la pestaña es la prueba de vida más fiable que hay: si el
    // navegador congeló los temporizadores mientras estaba de fondo, este
    // latido llega antes de que el servidor se plantee cerrar nada.
    const alVolver = () => {
      if (document.visibilityState === "visible") latir();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [miId, hayFichajeAbierto]);

  // Cambiar de identidad con un fichaje corriendo perdería de vista ese
  // tiempo (queda fichado a nombre del técnico anterior): se avisa y se deja
  // pausar antes de cambiar, en vez de cambiar en silencio.
  const [cambioIdentidadPendiente, setCambioIdentidadPendiente] = useState<string | null>(null);
  const solicitarCambioIdentidad = useCallback(
    (id: string) => {
      if (id === miId) return; // re-elegirse a uno mismo: ni diálogo ni pausa
      if (abierto(fichaje) !== null) setCambioIdentidadPendiente(id);
      else setMiId(id);
    },
    [fichaje, miId, setMiId],
  );

  // Salir de la sesión: solo existe con el login encendido (apagado no hay a
  // quién salir, ahí sigue estando "Cambiar"). Mismo riesgo que cambiar de
  // identidad —un fichaje corriendo se queda a medias— así que comparte el
  // aviso y el diálogo de abajo.
  const [salirPendiente, setSalirPendiente] = useState(false);
  const salir = useCallback(async () => {
    await fetch("/api/sesion", { method: "DELETE" }).catch(() => {});
    setSesion(null);
    // La sección elegida es de la SESIÓN, no del navegador: si no, el
    // siguiente que entrase en este equipo se encontraría el tablero de otro
    // equipo sin saber por qué.
    setSeccionVista(null);
    try {
      localStorage.removeItem(SECCION_KEY);
    } catch {}
  }, []);
  const solicitarSalir = useCallback(() => {
    if (abierto(fichaje) !== null) setSalirPendiente(true);
    else void salir();
  }, [fichaje, salir]);

  // Fichar en OFs asignadas a OTRO operario está permitido (en el taller se
  // hace, p.ej. para revisar o echar una mano), pero se avisa antes para que
  // no ocurra sin querer desde el panel/tarjeta de un compañero.
  // Lo que se iba a fichar cuando saltó el recordatorio de la herramienta
  // antigua: se retoma tal cual al aceptar, sin que haya que volver a pulsar.
  const [recordatorioAntigua, setRecordatorioAntigua] = useState<{
    ofIds: string[];
    rol: Rol;
  } | null>(null);
  const [fichajeAjenoPendiente, setFichajeAjenoPendiente] = useState<{
    ofIds: string[];
    rol: Rol;
    nombres: string[];
  } | null>(null);
  // Fichar desde una fila del tablero arranca el reloj en TODAS las OF
  // fichables del pedido a la vez. Es lo que se quiere casi siempre, pero no se
  // veía por ningún lado: el botón dice "Fichar" y no cuántas cosas ficha. Se
  // pregunta solo con más de una —con una no hay nada que explicar— y de paso
  // se cuenta que dentro del pedido se puede fichar OF por OF.
  //
  // Y el aviso habla del conjunto RESULTANTE, no solo de lo que se acaba de
  // pulsar. Fichar no sustituye lo que ya corre: lo SUMA (ver `ficharOFs`), y
  // el tiempo se reparte entre todo lo que hay dentro del tramo. Así que
  // ponerse a fichar un segundo pedido cambia lo que cuenta el primero, y eso
  // no se veía por ninguna parte: el diálogo enseñaba las dos OF nuevas y decía
  // "el tiempo se reparte entre ellas", cuando en realidad se repartía entre
  // las cinco. Ahora se listan las cinco, agrupadas por pedido, y se dice
  // cuántas venían de antes.
  const [fichajeVariasPendiente, setFichajeVariasPendiente] = useState<{
    /** Lo que se acaba de pulsar: es lo que se manda a fichar (el motor ya
     *  suma lo que corría). */
    ofIds: string[];
    rol: Rol;
    /** El conjunto que quedará corriendo, agrupado por pedido, para enseñarlo.
     *
     *  En piezas y no en una cadena ya pegada: el cuadro las pinta con pesos
     *  distintos —el código de pedido en mono, el cliente al lado en normal—, y
     *  con `"AAA · BBB"` hecho de antemano no hay forma de separarlos. */
    porPedido: { codigo: string; cliente: string; ofs: { codigo: string; descripcion: string }[] }[];
    total: number;
    /** Cuántas de esas ya estaban corriendo antes de pulsar. */
    yaCorrian: number;
    /** Corría otro ROL: se corta (lo fichado se guarda) y empieza este. */
    corta?: { rol: Rol; n: number };
  } | null>(null);
  /** Fichar ES empezar a trabajar.
   *
   *  Antes eran dos gestos: "Empezar planteo" (que además arrancaba el reloj) y
   *  "Fichar". Dos botones seguidos para lo mismo, y en un pedido a medias
   *  llegaban a salir "Reanudar" y "Empezar planteo" juntos. Ahora el reloj es
   *  el único camino: al ficharlas, las OF sin empezar pasan a "planteando" y
   *  las devueltas se retoman. A partir de ahí solo quedan pausar, reanudar y
   *  pasar a revisión.
   *
   *  El cambio de estado va DESPUÉS del fichaje y sin volver a arrancarlo (no
   *  se pasa por `ejecutarAccion`, que ficharía otra vez). Solo con rol
   *  "plantear": la revisión tiene su propia acción y sus propias reglas de
   *  quién puede empezarla. */
  const arrancarFichaje = useCallback(
    async (pulsadas: string[], rol: Rol) => {
      if (rol !== "plantear" || !miId) {
        ficharOFs(pulsadas, rol);
        return;
      }
      let ofIds = pulsadas;

      // Fichar en algo que no es de nadie ES cogerlo. Desde la bandeja de "Sin
      // asignar" se podía poner el reloj en marcha sin quedarse la OF, y ahí
      // pasaban dos cosas a la vez: la OF seguía en la bandeja, a la vista de
      // todos como libre, y encima no salía a la persona en "Mi fichaje" —
      // porque ese panel enseña lo tuyo y aquello no era de nadie—. Así que el
      // reloj corría en un sitio que no aparecía por ninguna parte.
      //
      // Se asignan solo las que estaban SIN autor. Fichar en la OF de un
      // compañero no te la quita: eso ya lo avisa `ficharAvisandoSiEsAjeno` y
      // sigue siendo suya, que es como se echa una mano.
      //
      // Y SE COGE ANTES DE ARRANCAR EL RELOJ, esperando al servidor (Iván,
      // 03/12/2026: dos personas cogían el mismo pedido y se enteraban al rato
      // viendo otro autor). El servidor comprueba que siga libre; si alguien se
      // ha adelantado, esas OF no se fichan y sale quién las tiene. Antes iba
      // al revés —reloj primero, autor después y sin comprobar— y ganaba el
      // último en guardar, con los dos relojes corriendo.
      const pulsadasSet = new Set(pulsadas);
      const huerfanas = pedidosRef.current
        .flatMap((p) => p.ofs)
        .filter((of) => pulsadasSet.has(of.id) && of.autorId === null);
      if (huerfanas.length > 0) {
        const libres = new Set(huerfanas.map((of) => of.id));
        mut(libres, (of) => ({ ...of, autorId: miId })); // se pinta ya
        const r = await guardarEstado({
          motivo: "asignar",
          cambiosOF: huerfanas.map((of) => snapshotDe({ ...of, autorId: miId })),
          previosOF: huerfanas.map(snapshotDe),
        });
        // Sin red u otro fallo se sigue como antes: el reloj es lo que no se
        // puede perder, y el siguiente sondeo trae la verdad. Solo un choque
        // de verdad (otro la cogió) impide fichar.
        if (!r.ok && r.conflictos?.length) {
          const perdidas = new Set(r.conflictos.map((c) => c.ofId));
          ofIds = ofIds.filter((id) => !perdidas.has(id));
          if (ofIds.length === 0) return;
        }
      }
      ficharOFs(ofIds, rol);
      const ids = new Set(ofIds);

      // El estado va después: `empezar_planteo` exige autor, así que sobre una
      // OF de la bandeja `aplicarAccion` lanzaba y la dejaba en "pendiente"
      // aunque el reloj estuviera corriendo. `mut` es síncrono sobre
      // `pedidosRef`, así que aquí las recién adoptadas ya tienen autor.
      const porAccion = new Map<AccionOF, string[]>();
      for (const p of pedidosRef.current) {
        for (const of of p.ofs) {
          if (!ids.has(of.id)) continue;
          const accion = accionAlFichar(of);
          if (!accion) continue;
          porAccion.set(accion, [...(porAccion.get(accion) ?? []), of.id]);
        }
      }
      for (const [accion, suyas] of porAccion) {
        mut(new Set(suyas), (of) => {
          try {
            return aplicarAccion(of, accion);
          } catch {
            return of;
          }
        }, accion);
      }
    },
    [ficharOFs, mut, miId, guardarEstado],
  );

  // Último tramo del embudo de avisos: fichar en OFs asignadas a OTRO está
  // permitido (se hace, para echar una mano), pero no debe pasar sin querer.
  const ficharAvisandoSiEsAjeno = useCallback(
    (ofIds: string[], rol: Rol) => {
      const ids = new Set(ofIds);
      const ajenos = new Set<string>();
      for (const p of pedidos) {
        for (const of of p.ofs) {
          if (!ids.has(of.id)) continue;
          const asignado = rol === "revisar" ? of.revisorId : of.autorId;
          if (asignado !== null && asignado !== miId) ajenos.add(asignado);
        }
      }
      if (ajenos.size === 0) {
        arrancarFichaje(ofIds, rol);
        return;
      }
      const nombres = operarios.filter((o) => ajenos.has(o.id)).map((o) => o.nombre);
      setFichajeAjenoPendiente({ ofIds, rol, nombres });
    },
    [miId, pedidos, operarios, arrancarFichaje],
  );

  /** Embudo de avisos antes de arrancar el reloj, en orden: el doble fichaje
   *  del periodo de pruebas → qué OF se van a fichar → de quién son. Cada
   *  diálogo, al aceptar, sigue por donde iba, así que se encadenan solos. */
  const ficharOFsConAviso = useCallback(
    (ofIds: string[], rol: Rol) => {
      if (!miId) return;
      // Periodo de pruebas: hay que fichar también en la herramienta antigua.
      // El recordatorio salta al PULSAR fichar, que es cuando se puede olvidar,
      // pero solo la PRIMERA vez del día: un diálogo en cada fichaje —y se
      // ficha muchas veces al día— se aprende a cerrar sin leerlo, que es peor
      // que no ponerlo. El resto del día lo recuerda el cartel fijo del panel
      // de Mi fichaje. Los dos se apagan solos al pasar el fichaje a "activo":
      // ahí el tiempo entra en RPS por la web y fichar en las dos duplicaría.
      if (dobleFichaje && avisoAntiguaPendiente(miId)) {
        setRecordatorioAntigua({ ofIds, rol });
        return;
      }
      // Lo que quedará corriendo: lo pulsado MÁS lo que ya corría con el mismo
      // rol, que es lo que hace el motor. Con otro rol no se suma —un tramo
      // tiene un solo rol—, así que ahí el conjunto es solo lo pulsado.
      const ab = abierto(fichajeRef.current);
      const yaCorriendo = ab && ab.rol === rol ? ab.ofIds : [];
      const total = [...new Set([...yaCorriendo, ...ofIds])];
      if (total.length === yaCorriendo.length) return; // ya corrían todas
      // Con OTRO rol corriendo, el motor lo corta sin más (un tramo tiene un
      // solo rol, OLANET no admite dos): pasar de plantear a revisar paraba
      // el planteo sin decir nada. Ahora se pregunta, aunque sea UNA OF.
      const corta = ab && ab.rol !== rol ? { rol: ab.rol, n: ab.ofIds.length } : undefined;
      if (total.length > 1 || corta) {
        const ids = new Set(total);
        const porPedido = pedidos
          .map((p) => ({
            codigo: p.codigo,
            cliente: p.cliente,
            ofs: p.ofs
              .filter((of) => ids.has(of.id))
              .map((of) => ({ codigo: of.codigo, descripcion: of.descripcion })),
          }))
          .filter((g) => g.ofs.length > 0);
        setFichajeVariasPendiente({
          ofIds,
          rol,
          porPedido,
          total: total.length,
          yaCorrian: yaCorriendo.length,
          corta,
        });
        return;
      }
      ficharAvisandoSiEsAjeno(ofIds, rol);
    },
    [miId, pedidos, dobleFichaje, ficharAvisandoSiEsAjeno],
  );

  // ── máquina de estados: ejecutarAccion sustituye a los switch de antes ──
  const ejecutarAccion = useCallback(
    (ofIds: string[], accion: AccionOF, obs?: string) => {
      const def = ACCIONES.find((a) => a.id === accion);
      // Acciones con nota obligatoria (p.ej. "devolver") sin nota: cortar aquí
      // ANTES de tocar nada. Si no, aplicarAccion() lanza (y mut() lo atrapa)
      // pero el bloque efectoFichaje==="corta" de abajo cortaría igual el
      // fichaje aunque la OF no haya cambiado de estado.
      if ((def?.conNota || def?.conMotivo) && !obs?.trim()) return;
      // «Dar por terminada en RPS» NO se ejecuta por este embudo: aquí se
      // aplicaría en local y se guardaría por /api/estado, sin cortar el reloj
      // en el servidor ni escribir en RPS. Va por CerrarEnRpsInline →
      // /api/fases/cerrar-of → `marcarCerradaEnRps`. (El servidor también la
      // rechaza, pero sin esto la OF quedaría apartada en pantalla.)
      if (accion === "cerrar_en_rps") return;
      // Solo disparar el efecto de fichaje sobre las OFs donde la acción
      // realmente aplica: si aplicarAccion() la hubiera rechazado para
      // todas (p.ej. "empezar_planteo" sobre una OF "devuelta"), no hay que
      // arrancar/cortar fichaje para nadie. mut() conserva su try/catch por
      // OF como segunda red de seguridad.
      // Con `miId`: es el embudo por el que pasan TODAS las acciones de la
      // interfaz, así que es donde se hace valer que la revisión de otro no la
      // empieza cualquiera (ver `soloEl` en lib/acciones.ts).
      const aplicables = ofIds.filter((id) => {
        const of = pedidos.flatMap((p) => p.ofs).find((o) => o.id === id);
        return of ? accionesDisponibles(of, miId).some((a) => a.id === accion) : false;
      });
      if (aplicables.length === 0) return;
      // El corte del fichaje va DENTRO de la misma persistencia que el cambio
      // de estado: antes solo se hacía `setFichaje` local, así que el servidor
      // —dueño del intervalo y del reloj— seguía contando, el sondeo de 30 s
      // reponía el fichaje en pantalla y el tiempo se le seguía imputando a
      // una OF ya anulada (o ya pasada a revisión, aprobada, devuelta…).
      const corta = def?.efectoFichaje === "corta";
      mut(
        new Set(aplicables),
        (of) => {
          try {
            return aplicarAccion(of, accion, obs);
          } catch {
            return of;
          }
        },
        accion,
        corta ? aplicables : undefined,
        accion === "volver_a_plantear" ? aplicables : undefined,
      );
      if (corta) {
        // Lo que ya se fichó se queda imputado (el servidor cierra el tramo con
        // su hora y lo encola hacia OLANET); lo que deja de correr es el reloj.
        soltarDeMiFichaje(aplicables);
      } else if (def?.efectoFichaje === "arranca") {
        const rol = accion === "empezar_revision" ? "revisar" : "plantear";
        ficharOFs(aplicables, rol);
      }
    },
    [mut, ficharOFs, soltarDeMiFichaje, pedidos, miId],
  );

  // Adaptador para no romper firmas aguas abajo todavía: RevisionView sigue
  // operando OF por OF con la firma antigua (ofId, accion, obs?). ZonaPersonal,
  // FaseFlyout, TecnicoCard y PedidoLinea ya llaman a ejecutarAccion
  // directamente; el adaptador accionFacet murió con ellas.
  const accionOF = (ofId: string, a: AccionOF, obs?: string) => ejecutarAccion([ofId], a, obs);

  // «Dar por terminada en RPS»: a diferencia de las demás acciones, el
  // servidor ya hizo TODO el trabajo (CerrarEnRpsInline llama a
  // /api/fases/cerrar-of directamente, y solo llega aquí si contestó bien).
  // Este handler solo refleja el resultado en el tablero y suelta la OF de mi
  // fichaje si la tenía abierta. Sin `mut`/`persistir`: no hay nada que guardar.
  const marcarCerradaEnRps = useCallback(
    (ofId: string, cerradaRps: NonNullable<OF["cerradaRps"]>) => {
      // El corte del reloj lo hizo el servidor: el sondeo de fichaje en vuelo
      // no puede reponer el tramo de antes (ver `persistir`).
      postSeqRef.current += 1;
      setPedidosSync((prev) =>
        prev.map((p) => ({
          ...p,
          ofs: p.ofs.map((of) =>
            of.id === ofId ? { ...of, estado: "aprobada" as const, cerradaRps, fichandoRol: null } : of,
          ),
        })),
      );
      soltarDeMiFichaje([ofId]);
    },
    [setPedidosSync, soltarDeMiFichaje],
  );

  // «Reintentar la N» (Confirmado con Iván, punto 4): igual que
  // `marcarCerradaEnRps`, el servidor ya hizo todo el trabajo
  // (ReintentarGemelaInline llama a /api/fases/cerrar-of/reintentar-gemela
  // directamente). Aquí solo se refleja la marca sin la gemela pendiente — la
  // OF ya no era fichable ni antes ni después, así que no hace falta tocar el
  // fichaje ni el `postSeqRef` que lo protege.
  const marcarGemelaResuelta = useCallback(
    (ofId: string, cerradaRps: NonNullable<OF["cerradaRps"]>) => {
      setPedidosSync((prev) =>
        prev.map((p) => ({
          ...p,
          ofs: p.ofs.map((of) => (of.id === ofId ? { ...of, cerradaRps } : of)),
        })),
      );
    },
    [setPedidosSync],
  );

  // Pasar a Producción cierra el trabajo de OT: el pedido sale del tablero, sus
  // fases se dan por terminadas en OLANET y a partir de ahí solo se consulta
  // desde el Historial. Y se pulsa desde tres sitios (la fila del panel, el
  // desplegable de una fase y el detalle), así que la pregunta va AQUÍ y no en
  // cada botón: uno solo la hacía y desde los otros el pedido desaparecía de
  // golpe, sin decir a dónde iba ni dar ocasión de rectificar.
  const [pasarPendiente, setPasarPendiente] = useState<string | null>(null);
  const [pasarError, setPasarError] = useState<string | null>(null);
  // El último pedido pasado: aviso abajo con «Ver en Historial», unos segundos.
  // `clave` reinicia la cuenta si se pasa otro antes de que se vaya.
  const [pedidoPasado, setPedidoPasado] = useState<{ codigo: string; seccion: SeccionId; clave: number } | null>(null);
  useEffect(() => {
    if (!pedidoPasado) return;
    const t = window.setTimeout(() => setPedidoPasado(null), 8000);
    return () => window.clearTimeout(t);
  }, [pedidoPasado]);
  /** Se pulsó "Pasar a revisión" y se dejó sin elegir revisor: la OF sigue en
   *  la mesa de quien la plantea. Se avisa en el momento, que es cuando todavía
   *  se está a tiempo; antes se enteraba minutos después (ver PedirRevisor). */
  const [sinRevisor, setSinRevisor] = useState<{ pedidoId: string; codigos: string[] } | null>(null);
  // Lo que se va a imprimir al pasar (solo OT). Se pide al abrir el diálogo;
  // mientras no llega, el diálogo sale sin la línea. Ver spec 2026-10-13.
  const [vistaPlanteamiento, setVistaPlanteamiento] = useState<{ pedidoId: string; datos: VistaPlanteamiento } | null>(null);
  // Pedido cuyo diálogo está abierto ahora. Una respuesta tardía de un pedido
  // anterior (abrir A, cancelar, abrir B) no debe pisar la vista de B.
  const pedidoDelDialogo = useRef<string | null>(null);
  // Solo se pueden desmarcar al volver a pasar un pedido que ya se pasó (ver
  // `yaSePasoAntes`). Se marcan de nuevo cada vez que se abre el diálogo.
  const [imprimirAlPasar, setImprimirAlPasar] = useState(true);
  // Cuando algún PDF ya se imprimió (una OF pasada suelta, Iván 05/11/2026):
  // cuáles se imprimen ahora. null = lo de serie: los que aún no salieron.
  const [reimprimir, setReimprimir] = useState<string[] | null>(null);
  const [correoStock, setCorreoStock] = useState<boolean | null>(null);
  const [mandarCorreoAlPasar, setMandarCorreoAlPasar] = useState(true);
  // «Cambiar lo que se imprime y se manda»: null = la norma, sin tocar nada.
  const [eleccionPase, setEleccionPase] = useState<EleccionPase | null>(null);
  // La nota del correo va aparte de la elección y siempre a la vista: estaba
  // dentro de «Cambiar lo que se imprime y se manda» y nadie la encontraba
  // (Iván, 21/10/2026). Si hay elección, viaja dentro de ella.
  const [notaCorreo, setNotaCorreo] = useState("");
  // El reparto por tamaño: orientación de cada parte y las que se imprimen a
  // mano. Vacío al abrir el diálogo: todo como viene y todo solo.
  const [ajustesImpresion, setAjustesImpresion] = useState<AjustesImpresion>(AJUSTES_DE_SERIE);
  // OF desmarcadas en el pase (ver lib/paso-parcial.ts). Vacío = todas, que es
  // lo normal; se vacía cada vez que se abre el diálogo.
  const [desmarcadasPase, setDesmarcadasPase] = useState<ReadonlySet<string>>(new Set());
  // Pase parcial en marcha: se cierran de una en una y tarda.
  const [pasandoParcial, setPasandoParcial] = useState<{ hechas: number; total: number } | null>(null);
  // «Dar por terminadas…» (el "⋯" del pedido, Iván 27/11/2026): el mismo
  // diálogo, pero con la lista de OF para desmarcar; pasan solo las marcadas y
  // el pedido se queda. «Pasar a Producción» es siempre el pedido entero.
  const [elegirOFs, setElegirOFs] = useState(false);
  const completarPedido = useCallback((pedidoId: string, elegir = false) => {
    const pedido = pedidos.find((p) => p.id === pedidoId);
    if (pedido && (elegir ? puedeDarPorTerminadas(pedido, miId) : puedePasarAProduccion(pedido, miId))) {
      pedidoDelDialogo.current = pedidoId;
      setElegirOFs(elegir);
      setPasarPendiente(pedidoId);
      setDesmarcadasPase(new Set());
      setImprimirAlPasar(true);
      setReimprimir(null);
      setMandarCorreoAlPasar(true);
      setEleccionPase(null);
      setNotaCorreo("");
      setAjustesImpresion(AJUSTES_DE_SERIE);
      setCorreoStock(null);
      setVistaPlanteamiento(null);
      if (seccionActual === "ot" && pedido.codigo) {
        const params = new URLSearchParams({ pedido: pedido.codigo });
        for (const of of codigosOFDelPase(pedido.ofs)) params.append("of", of);
        fetch(`/api/planteamiento?${params}`, { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((d: VistaPlanteamiento | null) => d && pedidoDelDialogo.current === pedidoId && setVistaPlanteamiento({ pedidoId, datos: d }))
          .catch(() => {});
      }
    }
  }, [pedidos, miId, seccionActual]);
  const completarPedidoAhora = useCallback(
    // `recienAprobado`: el pedido tal como acaba de quedar en este mismo gesto
    // (lo manda «Impreso»). `pedidos` es el del último render, de ANTES de
    // aprobar, y con él `puedePasarAProduccion` diría que aún no está listo.
    async (
      pedidoId: string,
      recienAprobado?: Pedido,
      seccion?: SeccionId,
      opciones?: { imprimirPlanteamiento?: boolean; mandarCorreo?: boolean; correoStock?: boolean; reenviarStock?: boolean; planteamiento?: EleccionPase; notaCorreo?: string; impresion?: AjustesImpresion; imprimirSolo?: string[] },
    ) => {
      // Las anuladas no son trabajo de OT: no se finalizan en OLANET.
      setPasarError(null);
      const pedido = recienAprobado ?? pedidos.find((p) => p.id === pedidoId);
      if (!pedido || !puedePasarAProduccion(pedido, miId)) {
        setPasarError("Solo un autor del pedido puede pasarlo a Producción cuando esté listo.");
        return;
      }
      const ofIdsPedido = pedido.ofs
        .filter((of) => of.estado !== "anulada")
        .map((of) => of.id);
      // Pasar a Producción CIERRA el reloj de este pedido, y lo cierra el
      // servidor (que tiene la hora oficial) en la misma escritura.
      //
      // Hace falta desde que una OF aprobada se puede seguir fichando: quedaba
      // trabajo real después de que te la aprobaran —archivos de corte,
      // imprimir— y hasta entonces no había forma de imputarlo. El efecto
      // secundario es este: puedes estar fichando cuando lo pasas. Sin cortar,
      // el pedido sale del tablero con el intervalo abierto y el tiempo se
      // seguiría imputando contra una fase que OLANET acaba de dar por
      // finalizada.
      const guardado = await persistir({
        motivo: "completar",
        completarPedidoId: pedidoId,
        ofIdsPedido,
        cortarFichajeDe: ofIdsPedido,
        seccion,
        imprimirPlanteamiento: opciones?.imprimirPlanteamiento,
        mandarCorreo: opciones?.mandarCorreo,
        correoStock: opciones?.correoStock,
        reenviarStock: opciones?.reenviarStock,
        planteamiento: opciones?.planteamiento,
        notaCorreo: opciones?.notaCorreo,
        impresion: opciones?.impresion,
        imprimirSolo: opciones?.imprimirSolo,
      });
      if (!guardado) {
        setPasarError("No se ha pasado el pedido. Comprueba que todas sus OF estén listas y vuelve a intentarlo.");
        return;
      }
      // La fila vuela hasta la pestaña «Historial» y se queda uno donde
      // estaba (lib/paseAnimado.ts); abajo, un aviso para abrirlo allí.
      animarPaseAProduccion(pedidoId, () => {
        setPedidosSync((prev) =>
          prev.map((p) => (p.id === pedidoId ? { ...p, situacion: "completado" } : p)),
        );
        setOpenId(null);
      });
      if (pedido.codigo) setPedidoPasado({ codigo: pedido.codigo, seccion: seccion ?? seccionActual, clave: Date.now() });
      // Y mi navegador también tiene que enterarse: `ficharOFs` reenvía todo lo
      // que cree tener abierto, así que si sigue contando estas OF el siguiente
      // "Fichar" las reabriría en el servidor.
      soltarDeMiFichaje(ofIdsPedido);
    },
    [pedidos, miId, setPedidosSync, persistir, soltarDeMiFichaje, seccionActual],
  );
  // «Impreso» (Impresión Digital, sin revisión): aprueba lo que queda del
  // pedido y lo pasa a Producción. Son DOS escrituras porque /api/estado no
  // acepta un `completar` con cambios de OF; si la segunda falla, el pedido
  // se queda en «Impreso, sin pasar» con su botón de pasar de siempre.
  //
  // El reloj de las aprobadas se corta ya en la primera, igual que al aprobar:
  // si la segunda fallara, no se quedaría imputando contra una OF dada por
  // hecha.
  //
  // Las dos escrituras llevan la sección DEL PEDIDO (`seccion`, que es la de
  // los pedidos en pantalla: `laSeccion`), no `seccionActual`. Al cambiar de
  // lista hay unos segundos en que se mira una y en pantalla sigue la otra; con
  // `seccionActual`, el `completar` podía irse al tablero que no es.
  const marcarImpreso = useCallback(
    async (pedidoId: string, seccion: SeccionId) => {
      const pedido = pedidosRef.current.find((p) => p.id === pedidoId);
      if (!pedido || !miId) return;
      const ofs = ofsParaImpreso(pedido, miId);
      if (ofs.length === 0) return;
      const ids = new Set(ofs.map((o) => o.id));
      const aprobado: Pedido = {
        ...pedido,
        ofs: pedido.ofs.map((o) => (ids.has(o.id) ? marcarComoImpreso(o, miId) : o)),
      };
      setPedidosSync((prev) => prev.map((p) => (p.id === pedidoId ? aprobado : p)));
      // Es exactamente la transición «aprobada, sin revisión»: con ese motivo
      // Métricas cuentan lo que sale de Impresión como cualquier aprobación
      // sin revisión (filtran por motivo; uno inventado no se vería).
      const ok = await persistir({
        motivo: "aprobar_sin_revision",
        cambiosOF: aprobado.ofs.filter((o) => ids.has(o.id)).map(snapshotDe),
        cortarFichajeDe: [...ids],
        seccion,
      });
      if (!ok) {
        // Sin guardar: se deshace lo optimista para que el botón siga ahí.
        setPedidosSync((prev) => prev.map((p) => (p.id === pedidoId ? pedido : p)));
        setPasarError(`No se ha guardado. Vuelve a pulsar «${SECCIONES[seccion].finalizar?.pedido ?? "Impreso"}».`);
        return;
      }
      // Ya aprobadas en el servidor: mi fichaje local no debe seguir
      // reenviándolas, o el próximo «Fichar» reabriría el reloj si falla
      // el paso a Producción.
      soltarDeMiFichaje([...ids]);
      await completarPedidoAhora(pedidoId, aprobado, seccion);
    },
    [miId, persistir, setPedidosSync, completarPedidoAhora, soltarDeMiFichaje],
  );
  // «Dar por terminadas…» con TODAS marcadas (Iván, 01/12/2026): aprueba las
  // que faltan, revisadas o no, y pasa el pedido entero. Dos pasos por lo mismo
  // que `marcarImpreso`; si falla el segundo queda listo, con su «Pasar a
  // Producción».
  const pasarTodas = useCallback(
    async (pedidoId: string, seccion: SeccionId, opciones: Parameters<typeof completarPedidoAhora>[3]) => {
      setPasarError(null);
      let pedido = pedidosRef.current.find((p) => p.id === pedidoId);
      if (!pedido || !miId) return;
      // Desde que se pintó el diálogo, el pedido ha podido cambiar (liberan una
      // detenida, entra una OF nueva): entonces no se aprueba nada.
      if (decidirPaseParcial(pedido.ofs, miId, new Set()).tipo !== "todas") {
        setPasarError("El pedido ha cambiado mientras lo pasabas. Vuelve a abrir «Dar por terminadas…».");
        return;
      }
      for (const { motivo, ofs } of aprobacionesDelPase(pedido.ofs, miId)) {
        const ids = ofs.map((o) => o.id);
        const ok = await persistir({ motivo, cambiosOF: ofs.map(snapshotDe), cortarFichajeDe: ids, seccion });
        if (!ok) {
          setPasarError("No se ha guardado y el pedido no ha pasado. Vuelve a probar.");
          return;
        }
        const porId = new Map(ofs.map((o) => [o.id, o]));
        pedido = { ...pedido, ofs: pedido.ofs.map((o) => porId.get(o.id) ?? o) };
        setPedidosSync((prev) =>
          prev.map((p) => (p.id === pedidoId ? { ...p, ofs: p.ofs.map((o) => porId.get(o.id) ?? o) } : p)),
        );
        soltarDeMiFichaje(ids);
      }
      await completarPedidoAhora(pedidoId, pedido, seccion, opciones);
    },
    [miId, persistir, setPedidosSync, completarPedidoAhora, soltarDeMiFichaje],
  );
  // «Pasar a Producción» con OF desmarcadas: las marcadas se dan por terminadas
  // en RPS de una en una, por la misma ruta que «Dar por terminada en RPS», y
  // el pedido se queda en el tablero con las demás. En orden y sin prisa: cada
  // cierre drena la cola de OLANET antes de escribir. Una que falla no para
  // las siguientes; al final se dice cuáles no entraron.
  //
  // El planteamiento se imprime UNA vez: va en las llamadas hasta que una sale
  // bien. Correo, ninguno (Iván, 17/11/2026); el servidor también lo impone.
  const pasarParcial = useCallback(
    async (
      ofIds: string[],
      seccion: SeccionId,
      planteamiento: Record<string, unknown> | null,
    ) => {
      setPasarError(null);
      setPasandoParcial({ hechas: 0, total: ofIds.length });
      const fallos: string[] = [];
      const avisos: string[] = [];
      let impreso = planteamiento === null;
      for (const [i, ofId] of ofIds.entries()) {
        const codigo = pedidosRef.current.flatMap((p) => p.ofs).find((o) => o.id === ofId)?.codigo ?? ofId;
        try {
          const r = await fetch("/api/fases/cerrar-of", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ofId,
              seccion,
              operarioId: miId,
              pasoParcial: true,
              mandarCorreo: false,
              ...(!impreso && planteamiento ? { conPlanteamiento: true, ...planteamiento } : {}),
            }),
          });
          const d = (await r.json().catch(() => null)) as
            | { ok: true; modo: "sombra" | "ensayo" | "activo"; at?: string; gemelasSinEscribir?: string[] }
            | { error?: string }
            | null;
          if (!r.ok || !d || !("ok" in d)) {
            fallos.push(`${codigo}: ${(d as { error?: string } | null)?.error ?? "no se ha podido cerrar en RPS"}`);
          } else {
            impreso = true;
            marcarCerradaEnRps(ofId, {
              at: d.at ?? new Date().toISOString(),
              por: miId ?? "",
              modo: d.modo,
              gemelaSinEscribir: d.gemelasSinEscribir?.[0],
            });
            // Solo lo que pide hacer algo: «ya estaba terminada» con trece OF
            // sería ruido.
            avisos.push(...avisosTrasCerrarEnRps({ gemelasSinEscribir: d.gemelasSinEscribir }).map((t) => `${codigo}: ${t}`));
          }
        } catch {
          fallos.push(`${codigo}: no se puede hablar con el servidor`);
        }
        setPasandoParcial({ hechas: i + 1, total: ofIds.length });
      }
      setPasandoParcial(null);
      if (fallos.length > 0 || avisos.length > 0) {
        const pasadas = ofIds.length - fallos.length;
        setPasarError(
          [
            fallos.length > 0
              ? `Pasadas ${pasadas} de ${ofIds.length}. No entraron: ${fallos.join(" · ")}`
              : null,
            ...avisos,
          ].filter(Boolean).join(" · "),
        );
      }
    },
    [miId, marcarCerradaEnRps],
  );
  const pedidoAPasar = pedidos.find((p) => p.id === pasarPendiente) ?? null;
  // Se abrió con «Dar por terminadas…»: lista para elegir.
  const paseAMedias = !!pedidoAPasar && elegirOFs;
  const listaPase = useMemo(() => ofsDelPaseParcial(pedidoAPasar?.ofs ?? [], miId), [pedidoAPasar, miId]);
  // Solo donde se pasa con «Pasar a Producción»: en Diseño e Impresión el
  // final es «Finalizar todo»/«Impreso», y allí no se cierran OF sueltas.
  const seccionDelPase: SeccionId = seccionDeLosPedidos ?? SECCION_POR_DEFECTO;
  const conEleccionPase = !SECCIONES[seccionDelPase].finalizar && paseAMedias;
  const decisionParcial = conEleccionPase && pedidoAPasar ? decidirPaseParcial(pedidoAPasar.ofs, miId, desmarcadasPase) : null;
  const decisionPase = decisionParcial
    ? (decisionParcial.tipo === "todas" ? ({ tipo: "todo" } as const) : decisionParcial)
    : ({ tipo: "todo" } as const);
  const pasaTodas = decisionParcial?.tipo === "todas";
  // Las que saldrían sin que nadie las haya revisado, para decirlo antes.
  const sinRevisarDelPase = pasaTodas ? listaPase.filter((x) => x.elegible && !textoRevision(x.of).revisada).length : 0;
  const sinComprobar = vistaPlanteamiento?.pedidoId === pasarPendiente ? vistaPlanteamiento?.datos.ofsLonaSinComprobar : undefined;
  const idsPaseParcial = decisionPase.tipo === "parcial" ? new Set(decisionPase.ofIds) : null;
  const ofsLonaSinComprobar = decisionPase.tipo === "todo" ? sinComprobar : listaPase
    .filter(({ of }) => idsPaseParcial?.has(of.id) && sinComprobar?.includes(of.codigo))
    .map(({ of }) => of.codigo);
  const ofsAPasar = pedidoAPasar?.ofs.filter((o) => o.estado !== "anulada").length ?? 0;
  // Las mismas OF que pone el servidor en el correo (api/estado): sin anuladas
  // ni las de taller.
  const ofsDelCorreo = useMemo(
    () => (pedidoAPasar?.ofs ?? [])
      .filter((o) => o.estado !== "anulada" && !o.ajenaOT)
      .map((o) => ({ codigo: o.codigo, descripcion: o.descripcion })),
    [pedidoAPasar],
  );


  const openPedido = pedidos.find((p) => p.id === openId) ?? null;
  const nombreDeOperario = useCallback(
    (id: string) => operarios.find((o) => o.id === id)?.nombre ?? id,
    [operarios],
  );
  // Abrir OTRO pedido desde una no conformidad (el original o el que lo
  // rectifica), en Coordina y no en su PDF (Iván, 26/10/2026). Como el
  // buscador: si está en el tablero, su ficha con todas las acciones; si no,
  // el panel de solo lectura del Historial. Cierra la ficha de la que viene.
  const abrirPedidoPorCodigo = (codigo: string) => {
    const enTablero = pedidosRef.current.find((p) => p.codigo === codigo);
    if (enTablero) {
      setHistorialAbierto(null);
      abrirPedido(enTablero.id);
    } else {
      setOpenId(null);
      setHistorialAbierto(codigo);
    }
  };
  if (!mounted) {
    return (
      <div className="mx-auto flex min-h-full w-full max-w-[1800px] flex-col">
        <header className="flex items-center gap-4 bg-bg px-5 py-3">
          <Logo siglas={SECCIONES[seccionActual].siglas} />
        </header>
        <div className="grid flex-1 place-items-center text-sm text-text-muted">
          Cargando tablero…
        </div>
      </div>
    );
  }

  // Con el login encendido no se pinta nada propio mientras no hay identidad:
  // ni preguntando todavía (`sesion === undefined`) ni sin sesión de verdad
  // (`sesion === null`, tras Salir o un 401 a mitad de faena). En los dos
  // casos el efecto de arriba manda a "/" para que decida el servidor —aquí
  // dentro no hay pantalla de entrar, vive en /entrar— así que esto es solo
  // el instante entre que se pide y que se llega.
  if (loginActivo && !miId) {
    return (
      <div className="grid min-h-full place-items-center text-sm text-text-muted">
        Cargando…
      </div>
    );
  }

  if (!miId) {
    // Login apagado: el camino de SIEMPRE, elegirse en la rejilla de caras,
    // sin PIN.
    //
    // TODOS, no los de la sección que se esté sirviendo: con la lista filtrada
    // nadie de Diseño Gráfico podría elegirse a sí mismo, porque el tablero
    // arranca con el de Oficina Técnica.
    return <IdentityGate operarios={TODOS_LOS_OPERARIOS} onSelect={setMiId} />;
  }

  // Sección anunciada pero todavía sin abrir: se dice y no se enseña nada. Va
  // DESPUÉS de saber quién eres —para poder salir a la sección que sí está— y
  // antes de todo lo demás, que es lo que no se debe pintar. El servidor
  // tampoco consulta nada para ella (ver `Seccion.enObras`).
  if (SECCIONES[seccionActual].enObras) {
    return <SeccionEnObras seccion={SECCIONES[seccionActual]} onVolver={cambiarSeccion} />;
  }
  // QUIÉN ERES se busca en el catálogo completo, no en los de la sección que
  // se esté sirviendo. Al cambiarte a alguien de otra sección, su tablero
  // tarda una vuelta en llegar; mientras tanto `operarios` sigue siendo el de
  // la sección anterior y aquí salía `undefined`, que reventaba el render
  // entero con "Cannot read properties of undefined". Tu identidad no depende
  // de qué lista de trabajo se haya cargado ya.
  // Dirección no está en la lista de operarios: no planta toldos. Se le hace
  // un Operario de paso, sin sección (cae en la de siempre) y en gris, para
  // que lo que solo necesita nombre e id no tenga que preguntar quién es.
  const yo = (TODOS_LOS_OPERARIOS.find((o) => o.id === miId) ??
    operarios.find((o) => o.id === miId) ?? {
      id: miId,
      nombre: sesion?.nombre ?? miId,
      iniciales: (sesion?.nombre ?? miId).slice(0, 2).toUpperCase(),
      color: colores.porId[miId] ?? "#5a6472",
    }) as Operario;

  // Lo que hace falta para contar el cierre automático y poder deshacerlo: qué
  // OF eran y cuáles se pueden volver a fichar AHORA (una que entretanto se
  // aprobó, o que Producción detuvo, ya no). El rol sale de las propias OF, y
  // se reanudan solo las de un rol —el del reloj, que es uno solo.
  const ofsDelAviso = avisoCierreAuto
    ? pedidos.flatMap((p) => p.ofs).filter((of) => avisoCierreAuto.ofIds.includes(of.id))
    : [];
  const rolDelAviso = ofsDelAviso.find(esFichable) ?? null;
  const reanudables = rolDelAviso
    ? ofsDelAviso.filter((of) => esFichable(of) && rolFichajeDe(of) === rolFichajeDe(rolDelAviso))
    : [];

  // El objeto de la sección, no su id: es lo que consumen agruparPorFase y el
  // Drawer, y resolverlo aquí evita que cada componente tenga que importar
  // SECCIONES para hacer el mismo lookup.
  //
  // OJO: sale de `seccionDeLosPedidos`, NO de `seccionActual`. `seccionActual`
  // cambia en el acto al tocar el conmutador, pero los pedidos que hay en
  // pantalla siguen siendo los de la sección anterior hasta que contesta el
  // fetch —contra RPS, entre 7 y 15 segundos—. `laSeccion` no pinta un marco:
  // la usan agruparPorFase y el Drawer para REINTERPRETAR esos pedidos (orden
  // de columnas, revisar por pedido en vez de por OF...). Si aquí fuera
  // `seccionActual`, en esa ventana un pedido de OT que sigue en pantalla se
  // trataría como de Diseño: perdería los botones por OF y, sobre todo, se le
  // aplicaría la revisión por pedido saltándose `autoresParaRevisar.length
  // === 1` — la condición que impide mandar una OF con dos autores a un solo
  // revisor. `seccionDeLosPedidos` es precisamente el campo que ya existe
  // para esto (ver su declaración más arriba); no lo dupliques ni lo
  // "simplifiques" de vuelta a `seccionActual`.
  //
  // `null` solo antes del primer fetch, que es el HTML que pinta el servidor:
  // arranca con los pedidos de Oficina Técnica, así que caer en
  // SECCION_POR_DEFECTO ("ot") es lo correcto y no un caso especial.
  const laSeccion = SECCIONES[seccionDeLosPedidos ?? SECCION_POR_DEFECTO];

  return (
    <SoloLecturaProvider value={soloLectura}>
    {/* Las notas son lo único que Dirección escribe (16/11/2026). */}
    <SoloLecturaNotasProvider value={soloLectura && !(sesion && puedeEscribirNotas(sesion.roles))}>
      {/* TODA la web del equipo en un ancho máximo centrado (1.800 px): cabecera
          y pestañas. En un monitor de 2.500 px las listas se estiraban hasta que
          la línea de tiempo medía 1.300 px para cuatro fechas, y Métricas, que no
          gana nada con más ancho, se quedaba pegada a la izquierda con media
          pantalla vacía. Centrando el conjunto y no cada pestaña por su cuenta,
          nada salta de sitio al pasar de una a otra. Hasta 1.800 px no cambia. */}
      <div ref={zonaFluida} data-fluido className="mx-auto flex min-h-full w-full max-w-[1800px] flex-col">
        {/* topbar */}
        {/* Tres zonas y no una fila que se reparte como puede: identidad y
            navegación a la izquierda, el buscador CENTRADO, y a la derecha los
            botones. Sin `flex-wrap`: al meter el buscador, la cabecera saltaba
            a dos alturas en cuanto la ventana se estrechaba.
            AQUÍ HABÍA tres contadores (sin asignar, por revisar, en revisión) y
            un "en directo" con los avatares de quien ficha. Los tres números ya
            los da el sitio al que llevan —la bandeja cuenta lo suyo, las
            pestañas llevan su badge, la vista de Revisiones enseña las columnas
            con su total—, así que eran el mismo dato dicho dos veces y en el
            único sitio donde no se puede pulsar. Y el "en directo" era el tercer
            sitio que decía quién ficha, después del punto verde de cada fila y
            de la zona de cada compañero. Sin ellos la cabecera es lo que tiene
            que ser: dónde estoy, qué busco y quién soy. */}
        {/* En pantallas estrechas: identidad, pestañas y búsqueda en filas
            separadas. En escritorio comparten una sola línea. */}
        <header className="glass-header cabecera-ot sticky top-0 z-30 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-5 py-2.5 lg:flex lg:gap-3">
          <div className="contents lg:flex lg:min-w-0 lg:items-center lg:gap-3">
            {/* el PNG del logo trae aire vertical: se deja desbordar sin engordar la cabecera */}
            {/* «OP» en la vista de Dirección (Carlos, Esteban, e Iván mirando como
                Dirección); en el resto, las siglas de la sección (Iván, 14/10/2026). */}
            <Logo className="-my-3 shrink-0" siglas={soloLectura ? "OP" : SECCIONES[seccionActual].siglas} />
            <ViewSwitcher
              className="order-3 col-span-2 min-w-0 lg:order-none"
              vista={vista}
              onChange={setVista}
              badge={{ revision: misPorRevisar, asignar: misDevueltas, rectificados: seccionConRectificados(seccionActual) ? rectificadosPendientes : 0, solicitudes: seccionConSolicitudes(seccionActual) ? solicitudesSinCoger : 0 }}
              conCasa={espectador}
              conCalendario={conCalendario}
              // Pestaña solo para el supervisor del día a día (Ángel). Quien
              // además es Dirección (Iván) la abre desde Administración, sin
              // pestaña fija (21/12/2026).
              conEquipo={esSupervisor && !sesion?.roles.includes("direccion")}
              sinRevision={SECCIONES[seccionActual].sinRevision === true}
              conRectificados={seccionConRectificados(seccionActual)}
            />
          </div>
          {/* Busca en TODO: `pedidos` sin filtrar (con lo de taller, lo
              detenido, lo anulado y lo ya pasado) más el historial de RPS. Cada
              vista enseña un recorte distinto y sin esto encontrar un pedido
              concreto era adivinar en cuál cayó. */}
          {/* En portátil se abre desde la lupa. El campo en línea conserva
              un ancho mínimo para que se lean la búsqueda y su atajo. */}
          <BuscadorGlobal
            // A la derecha, junto a la campana y tu nombre (30/11/2026): pegado
            // a «Calendario» dejaba 300 px vacíos hasta la campana.
            className="order-4 col-span-2 w-full lg:order-none lg:ml-auto lg:w-auto lg:shrink-0 min-[1440px]:min-w-[24rem] min-[1440px]:max-w-xl min-[1440px]:flex-1"
            pedidos={pedidos}
            nombre={nombreDeOperario}
            onAbrirPedido={abrirPedido}
            onAbrirHistorial={setHistorialAbierto}
          />
          {/* Mismo trato que la zona de la izquierda, y por lo mismo.
              `ml-auto` la clava en la esquina: como aquí ya no crece nadie, en
              una pantalla ancha el sitio que sobra —687 px en una de 1920— se
              quedaba DETRÁS de estos botones y los dejaba flotando a media
              cabecera. Con el margen automático, lo que sobra se pone delante y
              la campana y el menú van siempre al borde. */}
          <div className="order-2 ml-auto flex shrink-0 items-center justify-end gap-2 text-xs lg:order-none lg:ml-0">
            {/* TODO lo que no es trabajo vive aquí dentro: quién eres, qué
                lista miras, claro u oscuro y las otras páginas. Estaban los
                cuatro sueltos y sumaban 331 px de cabecera, que es lo que la
                amontonaba en cuanto la ventana se estrechaba. Son cosas que se
                tocan una vez al día, no a cada rato. */}
            <Notificaciones
              items={avisosVisibles}
              novedadesPendientes={novedades.pendientes}
              onVerNovedades={novedades.abrir}
              onNavigate={irANotificacion}
              onDescartar={descartarAviso}
            />
            {soloLectura && (
              <span
                className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-text-muted ring-1 ring-border"
                title="Esta cuenta ve toda la web, pero no puede cambiar nada."
              >
                Solo lectura
              </span>
            )}
            {/* EL ÚLTIMO de la cabecera, pegado al borde: es el menú de la
                aplicación y ahí es donde se busca. */}
            <Herramientas
              fechaUltimaNovedad={ULTIMA ? novedades.fechas[ULTIMA] : undefined}
              onVerNovedades={novedades.abrir}
              onVerGuiaRevision={() => setGuiaAbierta(true)}
              onVerImpresoras={() => setImpresorasAbiertas(true)}
              seccion={seccionVista ?? (yo.seccion ?? SECCION_POR_DEFECTO)}
              onCambiarSeccion={irASeccion}
              yo={yo}
              operarios={TODOS_LOS_OPERARIOS}
              onCambiarIdentidad={solicitarCambioIdentidad}
              loginActivo={loginActivo}
              onSalir={solicitarSalir}
              // De la SESIÓN, no del `Operario` del tablero (`yo`): ese no
              // sabe nada de accesos. Apagado `sesion` es `null` y el bloque
              // de resetear ni se pinta, así que el valor da igual.
              roles={sesion?.roles ?? []}
              onVerEquipo={esSupervisor ? () => setVista("equipo") : undefined}
              verComoDireccion={
                sesion && puedeVerComoDireccion(sesion.roles)
                  ? { activo: verComoDireccion, onCambiar: alternarVerComoDireccion }
                  : undefined
              }
              // Lo que estás fichando, dentro de la píldora del avatar, que
              // crece para hacerle sitio. Antes era una píldora abajo a la
              // derecha que nadie abría (17/11/2026). Solo con el reloj en marcha.
              fichando={(() => {
                const ab = espectador ? null : abierto(fichaje);
                return ab
                  ? {
                      rol: ab.rol,
                      contenido: (
                        <MiFichaje
                          pedidos={procesadosAll}
                          fichaje={fichaje}
                          desfaseServidor={desfaseServidor}
                          onPausarTodo={pausarTodo}
                        />
                      ),
                    }
                  : null;
              })()}
            />
          </div>
        </header>

      {/* Aviso de "tu fichaje se cerró solo" (latido perdido). NO es un
          diálogo modal: no pide respuesta, solo informa; se descarta con un
          clic y si se ignora no bloquea nada.
          Va EN EL FLUJO, no flotando: como tarjeta fija arriba a la derecha se
          plantaba encima de la cabecera de la tabla en la vista Lista y tapaba
          dos columnas. Aquí empuja el contenido hacia abajo, que para un aviso
          que sale una vez al día es mejor que esconder datos. */}
      {sinRevisor && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-500/30 bg-amber-500/10 px-5 py-2">
          <p className="text-xs font-bold text-text">No se ha mandado a revisión</p>
          <p className="min-w-0 flex-1 text-[11px] text-text-muted">
            {sinRevisor.codigos.length === 1 ? `La OF ${sinRevisor.codigos[0]} sigue` : `Las OF ${sinRevisor.codigos.join(", ")} siguen`}{" "}
            en tu mesa: falta elegir el revisor.
          </p>
          <button
            onClick={() => {
              setOpenId(sinRevisor.pedidoId);
              setSinRevisor(null);
            }}
            className="shrink-0 rounded-lg bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800"
          >
            Abrir el pedido
          </button>
          <button className="text-xs underline" onClick={() => setSinRevisor(null)}>Cerrar</button>
        </div>
      )}
      {yaCogido && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-500/30 bg-amber-500/10 px-5 py-2">
          <p className="text-xs font-bold text-text">
            {yaCogido.codigos.length > 0 ? yaCogido.codigos.join(", ") : "Ese pedido"} lo acaba de coger {yaCogido.nombres.join(" y ")}
          </p>
          <p className="min-w-0 flex-1 text-[11px] text-text-muted">
            Se te ha adelantado: sigue siendo suyo y tu reloj no corre en ello.
          </p>
          <button className="text-xs underline" onClick={() => setYaCogido(null)}>Cerrar</button>
        </div>
      )}
      {pasandoParcial && (
        <div role="status" className="border-b border-cyan-500/30 bg-cyan-500/10 px-5 py-2 text-sm text-text">
          Pasando las OF marcadas a Producción… {pasandoParcial.hechas} de {pasandoParcial.total}
        </div>
      )}
      {/* Aviso de «pasado»: abajo y flotando, no en la franja de arriba, que
          es de lo que pide hacer algo. role=status y no alert: no es un
          problema. */}
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-4">
        {pedidoPasado && (
          <div key={pedidoPasado.clave} className="aviso-pase glass-panel-strong pointer-events-auto flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm text-text shadow-lg">
            <span aria-hidden className="grid size-5 place-items-center rounded-full bg-teal-600 text-[11px] font-bold text-white">✓</span>
            <span>
              <strong className="font-semibold tabular-nums">{pedidoPasado.codigo}</strong>{" "}
              {SECCIONES[pedidoPasado.seccion].finalizar ? "terminado" : "pasado a Producción"}
            </span>
            <button
              type="button"
              onClick={() => {
                setHistorialAbierto(pedidoPasado.codigo);
                setPedidoPasado(null);
              }}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-brand-600 hover:bg-[var(--glass-highlight)] dark:text-brand-300"
            >
              Ver en Historial
            </button>
            <button type="button" aria-label="Cerrar el aviso" onClick={() => setPedidoPasado(null)} className="grid size-6 place-items-center rounded-md text-text-muted hover:text-text">×</button>
          </div>
        )}
      </div>
      {pasarError && (
        <div role="alert" className="flex items-center gap-3 border-b border-red-500/30 bg-red-500/10 px-5 py-2 text-sm text-text">
          <span>{pasarError}</span>
          <button className="ml-auto text-xs underline" onClick={() => setPasarError(null)}>Cerrar</button>
        </div>
      )}
      {/* No en solo lectura: su «Reanudar» arranca el reloj, y el reloj no se
          ve ahí para pararlo (Iván mirando como Dirección). */}
      {!espectador && avisoCierreAuto && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-500/30 bg-amber-500/10 px-5 py-2"
        >
          <p className="text-xs font-bold text-text">⏱ Tu fichaje se cerró solo</p>
          <p className="min-w-0 flex-1 text-[11px] text-text-muted">
            {(() => {
              const codigos = ofsDelAviso.map((of) => of.codigo);
              const quien = codigos.length > 0 ? codigos.join(", ") : "Un fichaje";
              const hora = new Date(avisoCierreAuto.fin).toLocaleTimeString("es-ES", {
                hour: "2-digit",
                minute: "2-digit",
              });
              // El MOTIVO, y no solo el hecho: lo único que sabe el servidor es
              // que la pestaña dejó de dar señales, y las causas posibles son
              // pocas y concretas. Decirlas evita la pregunta de siempre ("¿y
              // por qué se cerró?") y, sobre todo, apunta a la que se puede
              // arreglar: que el navegador duerma la pestaña.
              return `${quien} se cerró a las ${hora}, la hora del último aviso. Pasa cuando la pestaña deja de dar señales: se cerró el navegador, se suspendió el equipo, o el navegador durmió la pestaña por llevar mucho rato de fondo.`;
            })()}
          </p>
          {/* Volver a ponerlo en marcha sin ir a buscar el pedido: es lo que se
              quiere hacer el 90% de las veces, porque el trabajo seguía. NO
              recupera el tiempo perdido —ese no lo tiene nadie— sino que abre
              un tramo nuevo desde ahora. */}
          {reanudables.length > 0 && (
            <button
              onClick={() => {
                ficharOFs(
                  reanudables.map((of) => of.id),
                  rolFichajeDe(reanudables[0]),
                );
                setAvisoCierreAuto(null);
                if (miId) {
                  fetch("/api/fichaje/aviso-visto", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ operarioId: miId }),
                  }).catch(() => {});
                }
              }}
              title={`Vuelve a poner el reloj en marcha en ${reanudables
                .map((of) => of.codigo)
                .join(", ")}. El tiempo que pasó con el reloj parado no se recupera: el tramo empieza ahora.`}
              className={`boton-3d shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                ROL[rolFichajeDe(reanudables[0])].solido
              }`}
            >
              Reanudar
            </button>
          )}
          <button
            onClick={() => {
              setAvisoCierreAuto(null);
              // Hasta este acuse el servidor lo sigue devolviendo. Si el POST
              // falla, el aviso reaparece en la próxima carga: preferible a
              // perderlo, que es lo que pasaba cuando se borraba al leerlo.
              if (miId) {
                fetch("/api/fichaje/aviso-visto", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ operarioId: miId }),
                }).catch(() => {});
              }
            }}
            className="chip-3d shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-text-muted hover:text-text"
          >
            Vale
          </button>
        </div>
      )}

        {/* ── VISTA ASIGNAR ── */}
        {vista === "asignar" && (
          <>
            {/* Zona personal: mide lo que necesita. Sin altura fija ni scroll
                interno — las fases vacías ya no reservan sitio, así que el alto
                sale del contenido y lo que sobra se lo queda la bandeja. */}
            {!espectador && (
            <main className="flex shrink-0 flex-col px-5 pt-5 pb-2">
              <ZonaPersonal
                operario={yo}
                facets={facetsDe(yo.id)}
                seccion={laSeccion}
                live={liveByOp.get(yo.id) ?? null}
                onOpen={openFacet}
                onVerTodos={setFaseAbierta}
                ofIdsFichandoYo={ofIdsFichandoYo}
                onFichar={ficharOFsConAviso}
                onDesficharVarias={desficharVarias}
                completarPedido={completarPedido}
                operarios={operarios}
                revisiones={misRevisiones}
                onOpenPedido={openPedidoCb}
                // Por la misma confirmación que fichar: «Empezar revisión» se
                // la saltaba y arrancaba el reloj sin decir qué OF entraban.
                // Fichar en rol revisar ya pasa la OF a «en revisión» (ver
                // el ligado en `ficharOFs`).
                onEmpezarRevision={(ofIds) => ficharOFsConAviso(ofIds, "revisar")}
                miId={miId}
                onPasarRevision={pasarRevision}
                onVerRevisiones={() => setVista("revision")}
              />
            </main>
            )}

            {!espectador && faseAbierta && (
              <FaseFlyout
                facets={facetsDe(yo.id)}
                seccion={laSeccion}
                faseId={faseAbierta}
                onOpen={(f) => {
                  setFaseAbierta(null);
                  openFacet(f);
                }}
                onClose={() => setFaseAbierta(null)}
                miId={miId}
                onPasarRevision={pasarRevision}
    ofIdsFichandoYo={ofIdsFichandoYo}
                onFichar={ficharOFsConAviso}
                onDesficharVarias={desficharVarias}
                completarPedido={completarPedido}
                operarios={operarios}
              />
            )}

            {/* equipo: siempre pegado a la división, altura propia */}
            <div className="shrink-0 px-5 pb-3">
              {/* Solo el rótulo. Al lado iba la leyenda de las seis fases con
                  su color, y era la tercera vez que se nombraban en la misma
                  pantalla: las columnas de tu zona ya las titulan, y el panel
                  de cada compañero también. El color de las barras se aprende
                  de esas columnas, no de una lista de nombres a 10 px.
                  «Libres» va en la MISMA línea que el rótulo y no en una
                  propia: el alto que ahorra se lo quedan las tarjetas de
                  quien sí lleva trabajo. */}
              <div className="mb-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <h2 className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                  Equipo
                </h2>
                {equipo.libres.length > 0 && (
                  <p className="text-[11px] text-text-muted">
                    <span className="font-semibold">Libres:</span>{" "}
                    {equipo.libres.map((o, i) => {
                      // Libre de trabajo no es libre para cogerlo si está de vacaciones.
                      const f = fueraPorOperario.get(o.id);
                      return (
                        <span key={o.id}>
                          {i > 0 && ", "}
                          {o.nombre}
                          {f && f.estado !== "teletrabajo" && <span className="text-text-muted"> ({textoFuera(f, hoy).toLowerCase()})</span>}
                        </span>
                      );
                    })}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {equipo.conTrabajo.map((op) => (
                  <TecnicoCard
                    key={op.id}
                    operario={op}
                    facets={facetsDe(op.id)}
                    // Donde no se revisa, ni el «N rev»: las OF que quedaron
                    // con revisor de antes se cierran con «Finalizar todo».
                    revisiones={laSeccion.sinRevision ? [] : (equipo.revisiones.get(op.id) ?? [])}
                    porRevisar={laSeccion.sinRevision ? [] : (equipo.porRevisar.get(op.id) ?? [])}
                    operarios={operarios}
                    seccion={laSeccion}
                    live={liveByOp.get(op.id) ?? null}
                    expanded={expandedId === op.id}
                    onToggle={() => toggleExpanded(op.id)}
                    onClose={closeExpanded}
                    onOpen={abrirDesdeCompanero}
                    onFichar={ficharOFsConAviso}
                    onDesficharVarias={desficharVarias}
                    completarPedido={completarPedido}
                    onCoger={pedirCoger}
                    fuera={fueraPorOperario.get(op.id) ?? null}
                    hoy={hoy}
                  />
                ))}
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col">
              <div
                className="flex items-center gap-3 px-5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <FilterBar
                    vista="asignar"
                    seccion={laSeccion}
                    // Sin `titulo`: la bandeja de debajo ya se anuncia con su
                    // "📥 Sin asignar" y el recuento, y el rótulo de la barra
                    // repetía lo mismo dos líneas más arriba.
                    filtros={filtros}
                    setFiltros={setFiltros}
                    opciones={opcionesAsignar}
                    operarios={operarios}
                    conteos={conteosAsignar}
                    rotuloAjustes="Agrupar"
                    ajustes={
                      <Select
                        value={agrupar}
                        onChange={(v) => setAgrupar((v as Agrupacion) ?? "ninguna")}
                        placeholder={null}
                        options={[
                          { value: "ninguna", label: "Sin agrupar" },
                          { value: "familia", label: "Por familia" },
                          { value: "prioridad", label: "Por prioridad" },
                        ]}
                      />
                    }
                  />
                </div>
              </div>
              {/* pb-24: la píldora del reloj flota abajo a la derecha y tapaba el
                  último parte. Con este hueco, al bajar del todo queda libre. */}
              <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-3 pb-24 scroll-thin">
                <Bandeja
                  facets={facetsBandeja}
                  detenidos={facetsDetenidos}
                  internos={facetsInternos}
                  operarios={operarios}
                  onOpen={openFacet}
                  onAsignar={(f, op) => moverOFs(new Set(f.ofs.map((o) => o.id)), op)}
                  miId={miId}
                  agrupar={agrupar}
                  hayFiltrosActivos={hayFiltrosActivos(filtrosPorVista.asignar)}
                />
              </div>
            </div>
          </>
        )}

        {/* ── VISTA LISTA ── */}
        {vista === "lista" && (
          <>
            <div className="px-5 py-2.5">
              <FilterBar
                vista="lista"
                seccion={laSeccion}
                filtros={filtros}
                setFiltros={setFiltros}
                opciones={opcionesLista}
                operarios={operarios}
                conteos={conteosLista}
                rotuloAjustes="Orden"
                ajustes={
                  <>
                    <Select
                      value={filtros.orden}
                      onChange={(v) => setFiltros({ orden: (v as OrdenLista) ?? "planificacion" })}
                      placeholder={null}
                      options={ORDENES.map((o) => ({ value: o, label: ORDEN_LABEL[o] }))}
                    />
                    {/* La dirección, en un botón aparte: el criterio y el
                        sentido son dos preguntas, y meterlas en el mismo
                        desplegable obligaba a listar cada criterio dos veces. */}
                    <button
                      type="button"
                      onClick={() => setFiltros({ ordenDesc: !filtros.ordenDesc })}
                      aria-pressed={filtros.ordenDesc}
                      title={
                        filtros.ordenDesc
                          ? "De mayor a menor. Pulsa para invertir."
                          : "De menor a mayor. Pulsa para invertir."
                      }
                      className="glass-chip grid size-7 place-items-center rounded-lg text-[10px] text-text-muted hover:text-text"
                    >
                      {filtros.ordenDesc ? "▼" : "▲"}
                    </button>
                  </>
                }
              />
            </div>
            <div className="p-5 pb-24">
              <ListaView
                pedidos={visiblesLista}
                operarios={operarios}
                onOpen={openPedidoCb}
                orden={filtrosPorVista.lista.orden}
                ordenDesc={filtrosPorVista.lista.ordenDesc}
                hayFiltrosActivos={hayFiltrosActivos(filtrosPorVista.lista)}
                fase={faseDeLaLista}
              />
            </div>
          </>
        )}

        {/* ── VISTA REVISIÓN ── */}
        {vista === "revision" && (
          <>
            <div className="px-5 py-2.5">
              <FilterBar
                vista="revision"
                seccion={laSeccion}
                filtros={filtros}
                setFiltros={setFiltros}
                opciones={opcionesRevision}
                operarios={operarios}
                conteos={conteosLista}
              />
            </div>
            <div className="p-5 pb-24">
              <RevisionView
                pedidos={visiblesRevision}
                operarios={operarios}
                miId={miId}
                onOpen={openPedidoCb}
                onCambiarRevisor={cambiarRevisorOF}
                onAccion={accionOF}
                onEmpezarRevision={(ofIds) => ficharOFsConAviso(ofIds, "revisar")}
              />
            </div>
          </>
        )}

        {guiaAbierta && <PanelGuiaRevision onCerrar={() => setGuiaAbierta(false)} />}
        {impresorasAbiertas && <PanelImpresoras miId={miId} onCerrar={() => setImpresorasAbiertas(false)} />}

        {/* Versión nueva con novedades para quien mira (ver `VersionNueva`). */}
        {versionNueva && versionNueva.length > 0 && <VersionNueva cambios={versionNueva} />}

        {/* ── VISTA HISTORIAL ── */}
        {novedades.abierta && (
          <PanelNovedades
            fechas={novedades.fechas}
            perfil={perfilNovedades}
            nuevos={novedades.nuevos}
            onCerrar={novedades.cerrar}
          />
        )}

        {vista === "metricas" && (
          <div className="min-h-0 flex-1 p-4 bajo:p-3">
            <MetricasView seccion={seccionVista ?? (yo.seccion ?? SECCION_POR_DEFECTO)} operarios={operarios} miId={miId} onAbrirPedido={abrirPedidoPorCodigo} />
          </div>
        )}

        {vista === "equipo" && esSupervisor && (
          <div className="min-h-0 flex-1 p-4 bajo:p-3">
            <MetricasEquipoView operarios={TODOS_LOS_OPERARIOS} />
          </div>
        )}

        {/* ── TODA LA CASA (solo Dirección) ── */}
        {vista === "casa" && espectador && (
          <div className="pb-24">
            <DireccionCasa onAbrirPedido={setHistorialAbierto} />
          </div>
        )}

        {vista === "historial" && (
          <div className="p-5 pb-24">
            <HistorialView
              filtros={filtrosHistorial[seccionActual] ?? FILTROS_HISTORIAL_INICIALES}
              onFiltros={(cambio) => setFiltrosHistorial((prev) => ({ ...prev, [seccionActual]: { ...(prev[seccionActual] ?? FILTROS_HISTORIAL_INICIALES), ...cambio } }))}
              seccion={seccionActual}
              operarios={operarios}
              miId={miId}
            />
          </div>
        )}

        {/* ── CALENDARIO DEL EQUIPO (Bizneo) ── */}
        {vista === "calendario" && conCalendario && (
          <div className="p-5 pb-24">
            <EquipoView />
          </div>
        )}

        {/* ── VISTA VISITAS COT ── */}
        {vista === "visitas" && (
          <div className="p-5 pb-24">
            <VisitasCotView ausencias={{ miId }} />
          </div>
        )}

        {vista === "rectificados" && seccionConRectificados(seccionActual) && (
          <div className="p-5 pb-24">
            <RectificadosView seccion={seccionActual} miId={miId} onAbrirPedido={abrirPedidoPorCodigo} onPendientes={setRectificadosPendientes} />
          </div>
        )}

        {vista === "solicitudes" && seccionConSolicitudes(seccionActual) && (
          <div className="p-5 pb-24">
            <SolicitudesView seccion={seccionActual} onSinCoger={setSolicitudesSinCoger} />
          </div>
        )}
      </div>

      <BotonArriba />

      <Drawer
        pedido={openPedido}
        avisoRevision={mensajeRevisionDe && mensajeRevisionDe.pedidoId === openId && (
          <div role={mensajeRevisionDe.error ? "alert" : "status"} className="panel-solido sticky top-0 z-10 mb-3 flex items-start gap-3 rounded-lg p-3 text-sm text-text">
            <p className="flex-1">{mensajeRevisionDe.texto}</p>
            <button type="button" aria-label="Cerrar aviso de revisión" onClick={() => setMensajeRevisionDe(null)} className="rounded px-2 py-1 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2">Cerrar</button>
          </div>
        )}
        onSinRevisor={(codigos) => {
          if (openPedido) setSinRevisor({ pedidoId: openPedido.id, codigos });
        }}
        operarios={operarios}
        miId={miId}
        seccion={laSeccion}
        onClose={closeDrawer}
        onAssignPedido={asignarPedido}
        onCompletar={completarPedido}
        onDarPorTerminadas={laSeccion.finalizar ? undefined : (id) => completarPedido(id, true)}
        // «Impreso» solo existe donde no revisa nadie. Va por `laSeccion` (la
        // de los pedidos en pantalla) y no por `seccionActual`, por lo dicho
        // allí: en el cambio de lista, un pedido de Diseño no puede ganar un
        // botón que cierra fases en OLANET.
        onImpreso={laSeccion.sinRevision ? (id) => marcarImpreso(id, laSeccion.id) : undefined}
        onAbrirPedidoPorCodigo={abrirPedidoPorCodigo}
        onPasarRevision={pasarRevision}
        onTraspasarAutor={traspasarAutorOF}
        onCoger={pedirCogerOFs}
        onAccion={ejecutarAccion}
        onFichar={ficharOFsConAviso}
        onDesfichar={desficharOF}
        onDesficharVarias={desficharVarias}
        onCerradoEnRps={marcarCerradaEnRps}
        onGemelaReintentada={marcarGemelaResuelta}
        ofIdsFichandoYo={ofIdsFichandoYo}
        // Mi reloj, al pie de la ficha: con el parte abierto la píldora del
        // avatar queda tapada (Iván, 18/11/2026). Mismo guardián que allí.
        miFichaje={(pedidoId) =>
          !espectador && abierto(fichaje) ? (
            <MiFichaje
              pedidos={procesadosAll}
              fichaje={fichaje}
              desfaseServidor={desfaseServidor}
              onPausarTodo={pausarTodo}
              franja={{ pedidoId, onIr: abrirPedidoPorCodigo }}
            />
          ) : null
        }
      />

      <HistorialDrawer
        seccion={seccionActual}
        pedido={historialAbierto}
        operarios={operarios}
        miId={miId}
        onClose={() => setHistorialAbierto(null)}
        onAbrirPedidoPorCodigo={abrirPedidoPorCodigo}
      />

      <ConfirmDialog
        abierto={pedidoAPasar !== null}
        // Desde «Dar por terminadas…» (pedido a medias) se habla de terminar
        // OF, no de pasar el pedido: el pedido se queda en el tablero.
        titulo={paseAMedias && !pasaTodas ? `Dar por terminadas OF de ${pedidoAPasar?.codigo ?? ""}` : `Pasar ${pedidoAPasar?.codigo ?? ""} a Producción`}
        ancho
        textoConfirmar={
          decisionPase.tipo === "parcial"
            ? paseAMedias
              ? `Dar por terminada${decisionPase.ofIds.length === 1 ? "" : `s las ${decisionPase.ofIds.length}`}`
              : `Pasar ${decisionPase.ofIds.length === 1 ? "la marcada" : `las ${decisionPase.ofIds.length} marcadas`}`
            : paseAMedias && !pasaTodas ? "Dar por terminadas" : "Pasar a Producción"
        }
        confirmarDesactivado={decisionPase.tipo === "nada"}
        mensaje={
          <>
            <p className="text-sm text-text">
              {decisionPase.tipo === "parcial"
                ? `Se dan por terminadas en RPS ${decisionPase.ofIds.length === 1 ? "la OF marcada" : `las ${decisionPase.ofIds.length} OF marcadas`}. Las demás se quedan en tu tablero para pasarlas más tarde.`
                : decisionPase.tipo === "nada"
                  ? "Marca al menos una OF para pasar."
                  : `Se dan por terminadas ${ofsAPasar === 1 ? "su OF" : `sus ${ofsAPasar} OF`} y el pedido pasa al Historial.`}
            </p>
            {sinRevisarDelPase > 0 && (
              <p className="mt-1 text-sm font-semibold text-amber-800 dark:text-amber-300">
                {sinRevisarDelPase === 1 ? "1 OF pasa sin revisar." : `${sinRevisarDelPase} OF pasan sin revisar.`}
              </p>
            )}
            <p className="mt-1 text-xs text-text-muted">
              Es el final del trabajo de Oficina Técnica: si después hubiera que retocar algo, habría que hablarlo con Producción.
            </p>
            {conEleccionPase && (
              <div className="mt-4">
              <ApartadoPase titulo={paseAMedias ? "Qué OF se dan por terminadas" : "Qué OF se pasan"}>
                {(() => {
                  // Casillas en fila con «Marcar todas / Ninguna» (Iván,
                  // 27/11/2026). «Ninguna» desmarca todas las mías: el botón de
                  // pasar se apaga hasta que se marque alguna.
                  const mias = listaPase.filter((x) => x.elegible).map((x) => x.of.id);
                  const marcadas = mias.filter((id) => !desmarcadasPase.has(id)).length;
                  return (
                    <div className="mb-2 flex items-center gap-3 text-[11px]">
                      <span className="text-text-muted">
                        Desmarca las que quieras dejar para más tarde · {marcadas} de {mias.length}
                      </span>
                      <span className="ml-auto flex gap-1">
                        <button type="button" className="chip-3d rounded-full px-2.5 py-0.5 font-semibold text-text disabled:opacity-40" disabled={marcadas === mias.length} onClick={() => setDesmarcadasPase(new Set())}>
                          Marcar todas
                        </button>
                        <button type="button" className="chip-3d rounded-full px-2.5 py-0.5 font-semibold text-text disabled:opacity-40" disabled={marcadas === 0} onClick={() => setDesmarcadasPase(new Set(mias))}>
                          Ninguna
                        </button>
                      </span>
                    </div>
                  );
                })()}
                <div className="-mx-1 flex max-h-[55vh] flex-col gap-2 overflow-y-auto p-1">
                  {listaPase.map(({ of, elegible, motivo }) => {
                    // Las de otro autor van si se pasa todo y se quedan si no:
                    // sueltas solo las cierra quien las lleva.
                    const marcada = elegible ? !desmarcadasPase.has(of.id) : motivo === "de_otro" && decisionPase.tipo === "todo";
                    return (
                      <CasillaFila
                        key={of.id}
                        marcada={marcada}
                        desactivada={!elegible}
                        onCambiar={(marcar) =>
                          setDesmarcadasPase((prev) => {
                            const s = new Set(prev);
                            if (marcar) s.delete(of.id);
                            else s.add(of.id);
                            return s;
                          })
                        }
                      >
                        <span className="flex min-w-0 items-baseline gap-1.5">
                          <b className="shrink-0 font-semibold">{of.codigo}</b>
                          {of.descripcion && <span className="truncate text-text-muted">{of.descripcion}</span>}
                        </span>
                        {motivo === "detenida" && <span className="mt-0.5 block text-amber-800 dark:text-amber-300">Detenida: no se pasa</span>}
                        {motivo === "en_revision" && <span className="mt-0.5 block">En revisión: pasa cuando la aprueben</span>}
                        {elegible && (
                          <span className={`mt-0.5 block ${textoRevision(of).revisada ? "text-text-muted" : "text-amber-800 dark:text-amber-300"}`}>
                            {textoRevision(of).texto}
                          </span>
                        )}
                        {motivo === "de_otro" && (
                          <span className="mt-0.5 block">
                            De {operarios.find((o) => o.id === of.autorId)?.nombre ?? of.autorId ?? "sin asignar"}: si no se pasa todo, la pasa quien la lleva
                          </span>
                        )}
                      </CasillaFila>
                    );
                  })}
                </div>
              </ApartadoPase>
              </div>
            )}
            <AvisoLonaSinComprobar ofs={ofsLonaSinComprobar} />
            {decisionPase.tipo === "todo" && vistaPlanteamiento?.pedidoId === pasarPendiente && vistaPlanteamiento && (
              <AvisoStockPase stock={vistaPlanteamiento.datos.stockLona} modo={vistaPlanteamiento.datos.correo?.modo}
                marcado={correoStock ?? elegirCorreoStock(vistaPlanteamiento.datos.stockLona)} onCambiar={setCorreoStock} />
            )}
            {vistaPlanteamiento?.pedidoId === pasarPendiente &&
              (textoAntesDePasar(vistaPlanteamiento.datos) || textoCorreoAntesDePasar(vistaPlanteamiento.datos)) && (() => {
              const datos = vistaPlanteamiento.datos;
              const avisoPdf = datos.aviso && datos.ficheros.length > 0 && (
                <p className="text-text-muted">{datos.aviso}</p>
              );
              // Pasando solo unas OF no hay correo (Iván, 17/11/2026).
              const conCorreo = !!datos.correo && datos.correo.modo !== "off" && decisionPase.tipo !== "parcial";
              // Solo los PDF que se van a imprimir: con «No se imprimirá otra
              // vez» o quitados en «Cambiar…» no hay nada que repartir.
              const impresos = impresosAntes(datos);
              const seleccion = seleccionImpresion(datos, reimprimir, imprimirAlPasar);
              const seImprimen = datos.ficheros.filter((f) =>
                eleccionPase ? eleccionPase.imprimir.includes(f.nombre) : seleccion.includes(f.nombre),
              );
              const reparto = datos.modo !== "off" && pedidoAPasar?.codigo && hayReparto(seImprimen) ? (
                <RepartoImpresion
                  pedido={pedidoAPasar.codigo}
                  ficheros={seImprimen}
                  modo={datos.modo}
                  puedeOt={datos.puedeOt ?? false}
                  ajustes={ajustesImpresion}
                  onCambiar={setAjustesImpresion}
                />
              ) : null;
              const yaImpreso = datos.impresiones.find((f) => f.fichero && impresos.get(f.fichero) === f);
              const yaMandado = datos.correo?.envios.find((f) => f.estado === "enviado");
              const nota = mandarCorreoAlPasar && conCorreo && (
                <label className="mt-2.5 block">
                  <span className="mb-1 block text-text-muted">Nota para el correo (opcional, sale arriba)</span>
                  <textarea
                    rows={2}
                    maxLength={NOTA_MAX}
                    value={notaCorreo}
                    onChange={(e) => setNotaCorreo(e.target.value)}
                    placeholder="Alguna indicación para Producción"
                    className="w-full resize-y rounded-md border border-borde-campo bg-surface px-2.5 py-1.5 text-xs text-text"
                  />
                </label>
              );
              const caducidad = mandarCorreoAlPasar && decisionPase.tipo !== "parcial" && textoCaducidadSecreto(datos) && (
                <p role="alert" className="mt-2 font-semibold text-amber-800 dark:text-amber-300">
                  {textoCaducidadSecreto(datos)}
                </p>
              );
              // La primera vez solo informa: la norma es imprimir siempre y
              // mandar siempre el correo (Iván, 14/10/2026). Si el pedido ya
              // se pasó antes (se recuperó para volver a plantearlo), se
              // PREGUNTA, con las dos casillas marcadas: lo normal es que el
              // planteamiento haya cambiado y haya que mandarlo de nuevo.
              if (eleccionPase) {
                return (
                  <div className="mt-4 flex flex-col gap-2.5 text-xs">
                    {avisoPdf}
                    {/* Impresión y correo, cada uno en su apartado (Iván, 24/11/2026). */}
                    {datos.modo !== "off" && (
                      <ApartadoPase titulo="Impresión">
                        {yaImpreso && <p className="mb-2 text-text-muted">Ya se imprimió antes: {textoImpresion(yaImpreso)}</p>}
                        <CambiarImpresion ficheros={datos.ficheros} eleccion={eleccionPase} onCambiar={setEleccionPase} />
                        {reparto}
                      </ApartadoPase>
                    )}
                    {textoCorreoAntesDePasar(datos) && decisionPase.tipo === "parcial" && (
                      <ApartadoPase titulo="Correo">
                        <p className="text-text">Pasando solo unas OF no se manda correo.</p>
                      </ApartadoPase>
                    )}
                    {conCorreo && (
                      <ApartadoPase titulo="Correo">
                        {yaMandado && <p className="mb-2 text-text-muted">Ya se mandó antes: {textoCorreo(yaMandado)}</p>}
                        <CambiarCorreo
                          ficheros={datos.ficheros}
                          ofs={ofsDelCorreo}
                          eleccion={eleccionPase}
                          onCambiar={setEleccionPase}
                          mandarCorreo={mandarCorreoAlPasar}
                          onMandarCorreo={setMandarCorreoAlPasar}
                        />
                        {nota}
                        {caducidad}
                      </ApartadoPase>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEleccionPase(null);
                        setImprimirAlPasar(true);
                        setMandarCorreoAlPasar(true);
                      }}
                      className="chip-3d self-start px-3 py-1 text-[11px] font-semibold text-text"
                    >
                      Dejarlo como estaba
                    </button>
                  </div>
                );
              }
              return (
                <div className="mt-4 flex flex-col gap-2.5 text-xs">
                  {avisoPdf}
                  {textoAntesDePasar(datos) && (
                    <ApartadoPase titulo="Impresión">
                      {impresos.size > 0 ? (
                        // Una línea por PDF: lo que ya salió, cuándo y quién, y su
                        // casilla para volver a imprimirlo (de serie, desmarcada).
                        <div className="flex flex-col gap-1">
                          {datos.ficheros.map((f) => {
                            const antes = impresos.get(f.nombre);
                            return (
                              <label key={f.nombre} className="flex items-start gap-2 text-text">
                                <input
                                  type="checkbox"
                                  className="mt-0.5 size-4 shrink-0 accent-brand-500"
                                  checked={seleccion.includes(f.nombre)}
                                  onChange={(e) => setReimprimir(e.target.checked ? [...seleccion, f.nombre] : seleccion.filter((n) => n !== f.nombre))}
                                />
                                <span>
                                  <b className="font-semibold">{f.nombre}</b>
                                  {antes ? (
                                    <span className="block text-amber-800 dark:text-amber-300">
                                      Ya impreso el {fechaHora(antes.enviadoAt ?? antes.creadoAt)}
                                      {antes.pasadoPor && ` por ${operarios.find((o) => o.id === antes.pasadoPor)?.nombre ?? antes.pasadoPor}`}
                                      {" · márcalo para imprimirlo otra vez"}
                                    </span>
                                  ) : (
                                    <span className="block text-text-muted">Sin imprimir todavía</span>
                                  )}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      ) : (
                      <>
                      <p className="text-text">
                        {yaSePasoAntes(datos) && !imprimirAlPasar && datos.ficheros.length > 0
                          ? "No se imprimirá otra vez."
                          : textoAntesDePasar(datos)}
                      </p>
                      {yaImpreso && <p className="mt-1 text-text-muted">Ya se imprimió antes: {textoImpresion(yaImpreso)}</p>}
                      </>
                      )}
                      {impresos.size === 0 && yaSePasoAntes(datos) && datos.ficheros.length > 0 && (
                        <label className="mt-2 flex items-center gap-2 text-text">
                          <input type="checkbox" className="size-4 accent-brand-500" checked={imprimirAlPasar} onChange={(e) => setImprimirAlPasar(e.target.checked)} />
                          Imprimir otra vez en Producción
                        </label>
                      )}
                      {reparto}
                    </ApartadoPase>
                  )}
                  {textoCorreoAntesDePasar(datos) && decisionPase.tipo === "parcial" && (
                    <ApartadoPase titulo="Correo">
                      <p className="text-text">Pasando solo unas OF no se manda correo.</p>
                    </ApartadoPase>
                  )}
                  {textoCorreoAntesDePasar(datos) && decisionPase.tipo !== "parcial" && (
                    <ApartadoPase titulo="Correo">
                      <p className="text-text">
                        {yaSePasoAntes(datos) && !mandarCorreoAlPasar
                          ? "No se mandará el correo otra vez."
                          : textoCorreoAntesDePasar(datos)}
                      </p>
                      {yaMandado && <p className="mt-1 text-text-muted">Ya se mandó antes: {textoCorreo(yaMandado)}</p>}
                      {yaSePasoAntes(datos) && (
                        <label className="mt-2 flex items-center gap-2 text-text">
                          <input type="checkbox" className="size-4 accent-brand-500" checked={mandarCorreoAlPasar} onChange={(e) => setMandarCorreoAlPasar(e.target.checked)} />
                          Mandar el correo otra vez
                        </label>
                      )}
                      {nota}
                      {caducidad}
                    </ApartadoPase>
                  )}
                  {datos.ficheros.length > 0 && (
                    <button
                      type="button"
                      className="chip-3d self-start px-3 py-1 text-[11px] font-semibold text-text"
                      onClick={() => {
                        const f = datos.ficheros;
                        setEleccionPase({
                          imprimir: seleccion,
                          adjuntar: f.filter((x) => x.adjunto).map((x) => x.nombre),
                          ofs: ofsDelCorreo.map((o) => o.codigo),
                          nota: "",
                        });
                      }}
                    >
                      Cambiar lo que se imprime y se manda
                    </button>
                  )}
                </div>
              );
            })()}
          </>
        }
        onConfirmar={() => {
          const id = pasarPendiente;
          setPasarPendiente(null);
          if (!id) return;
          const vista = vistaPlanteamiento?.pedidoId === id ? vistaPlanteamiento.datos : null;
          const pedido = pedidos.find((p) => p.id === id);
          // Los que no son todo A4 se imprimen a mano: el cuadro se abre AQUÍ,
          // dentro del clic, porque fuera de él el navegador lo bloquea.
          // Las casillas solo existen si el pedido ya se pasó antes; la primera
          // vez valen siempre «sí» (marcadas al abrir el diálogo).
          const eleccion = eleccionPase;
          const conImpresos = !!vista && impresosAntes(vista).size > 0;
          const seleccion = vista ? seleccionImpresion(vista, reimprimir, imprimirAlPasar) : [];
          const seImprime = (nombre: string) => (eleccion ? eleccion.imprimir.includes(nombre) : seleccion.includes(nombre));
          if (vista && vista.modo !== "off" && pedido?.codigo) {
            const seImprimen = vista.ficheros.filter((x) => seImprime(x.nombre));
            // Con las medidas de cada página, solo lo que no sale solo: lo de la
            // de OT sin código de departamento y los tamaños que no tiene ninguna.
            for (const url of urlsAMano(pedido.codigo, seImprimen, vista.puedeOt ?? false, ajustesImpresion)) abrirParaImprimir(url);
            // Un servidor de antes (sin partes): el PDF entero, como siempre.
            for (const f of seImprimen.filter((x) => !x.todoA4 && !x.tamanos)) {
              abrirParaImprimir(`/api/planteamiento/fichero?pedido=${encodeURIComponent(pedido.codigo)}&nombre=${encodeURIComponent(f.nombre)}`);
            }
          }
          if (decisionPase.tipo === "nada") return;
          if (decisionPase.tipo === "parcial") {
            // Lo que se imprime, igual que en el pase entero; sin correo. Sin
            // vista del planteamiento (o con la impresión apagada) no se pide
            // nada: el cierre va igual.
            const imprimir = vista && vista.modo !== "off" && pedido?.codigo
              ? {
                  imprimirPlanteamiento: eleccion ? eleccion.imprimir.length > 0 : seleccion.length > 0,
                  ...(conImpresos && !eleccion ? { imprimirSolo: seleccion } : {}),
                  impresion: ajustesImpresion,
                  ...(eleccion ? { planteamiento: { ...eleccion, nota: "" } } : {}),
                }
              : null;
            void pasarParcial(decisionPase.ofIds, seccionDelPase, imprimir);
            return;
          }
          const opciones = {
            imprimirPlanteamiento: eleccion ? eleccion.imprimir.length > 0 : seleccion.length > 0,
            ...(conImpresos && !eleccion ? { imprimirSolo: seleccion } : {}),
            mandarCorreo: mandarCorreoAlPasar,
            correoStock: correoStock ?? elegirCorreoStock(vista?.stockLona),
            reenviarStock: correoStock === true && !elegirCorreoStock(vista?.stockLona),
            impresion: ajustesImpresion,
            ...(eleccion ? { planteamiento: { ...eleccion, nota: notaCorreo } } : { notaCorreo }),
          };
          if (pasaTodas) void pasarTodas(id, seccionDelPase, opciones);
          else void completarPedidoAhora(id, undefined, undefined, opciones);
        }}
        onCancelar={() => setPasarPendiente(null)}
      />

      {/* Cambiar de técnico (login apagado) y salir (login encendido) comparten
          el mismo diálogo: los dos avisan de lo mismo —un fichaje corriendo
          se queda a medias— y solo uno de los dos estados puede estar activo,
          porque el botón que los dispara depende de `loginActivo`. */}
      <ConfirmDialog
        abierto={cambioIdentidadPendiente !== null || salirPendiente}
        titulo={loginActivo ? "Salir" : "Cambiar de técnico"}
        mensaje={
          loginActivo
            ? `Tienes un fichaje corriendo a nombre de ${yo.nombre}. ¿Pausarlo antes de salir?`
            : `Tienes un fichaje corriendo a nombre de ${yo.nombre}. ¿Pausarlo antes de cambiar?`
        }
        onConfirmar={() => {
          pausarTodo();
          if (loginActivo) {
            setSalirPendiente(false);
            void salir();
          } else {
            if (cambioIdentidadPendiente) setMiId(cambioIdentidadPendiente);
            setCambioIdentidadPendiente(null);
          }
        }}
        onCancelar={() => {
          setCambioIdentidadPendiente(null);
          setSalirPendiente(false);
        }}
      />

      <ConfirmDialog
        abierto={cogerPendiente !== null}
        titulo="Coger este pedido"
        mensaje={
          cogerPendiente
            ? `${cogerPendiente.codigo}${cogerPendiente.ofIds.length > 1 ? ` (${cogerPendiente.ofIds.length} OF)` : ""} pasa de ${cogerPendiente.quien} a tu panel.

` +
              `El trabajo va tal como está —mismo estado y mismos tiempos— y se queda sin revisor: lo eliges tú al mandarlo a revisar. El tiempo que ya echó ${cogerPendiente.quien} sigue siendo suyo.

Le llegará el aviso de que ya no lo lleva.`
            : ""
        }
        onConfirmar={() => {
          const pendiente = cogerPendiente;
          setCogerPendiente(null);
          if (pendiente && miId) moverOFs(new Set(pendiente.ofIds), miId);
        }}
        onCancelar={() => setCogerPendiente(null)}
      />

      <ConfirmDialog
        abierto={quitarAutorPendiente !== null}
        titulo="Quitar el autor del pedido"
        tono="peligro"
        mensaje={
          `El pedido sale de las manos de ${quitarAutorPendiente?.quien ?? ""} y vuelve a "Sin asignar", ` +
          `para que lo pueda coger cualquiera.\n\n` +
          `Sus OF vuelven a "sin empezar" y se queda sin revisor. El tiempo ya fichado NO se borra.` +
          (quitarAutorPendiente && quitarAutorPendiente.quien
            ? `\n\nA ${quitarAutorPendiente.quien} le llegará el aviso de que ya no lo lleva.`
            : "")
        }
        onConfirmar={() => {
          const pendiente = quitarAutorPendiente;
          setQuitarAutorPendiente(null);
          const pedido = pendiente && pedidosRef.current.find((p) => p.id === pendiente.pedidoId);
          if (pedido) moverOFs(new Set(pedido.ofs.map((of) => of.id)), null);
        }}
        onCancelar={() => setQuitarAutorPendiente(null)}
      />

      {/* Periodo de pruebas: recordatorio del doble fichaje, una vez al día. */}
      <ConfirmDialog
        abierto={recordatorioAntigua !== null}
        titulo="Recuerda: ficha también en la herramienta antigua"
        mensaje="Mientras dure el periodo de pruebas, el tiempo tiene que quedar apuntado en los dos sitios. Este aviso sale una vez al día."
        onConfirmar={() => {
          if (miId) marcarAvisoAntiguaVisto(miId);
          const pendiente = recordatorioAntigua;
          setRecordatorioAntigua(null);
          // Se retoma el fichaje que lo disparó: ya está marcado como visto,
          // así que esta vez pasa de largo y sigue su curso normal (incluido el
          // aviso de OF ajena, si lo hubiera).
          if (pendiente) ficharOFsConAviso(pendiente.ofIds, pendiente.rol);
        }}
        onCancelar={() => setRecordatorioAntigua(null)}
      />

      {/* Qué se va a fichar. El botón de la fila dice "Fichar" y arranca el
          reloj en todas las OF fichables del pedido: enseñarlas por su nombre
          es la única forma de que eso no sea una sorpresa, y de paso se aprende
          que dentro del pedido se puede fichar una sola.
          Y se enseña el conjunto ENTERO, con lo que ya venía corriendo: el
          reparto es sobre todo lo que hay dentro del tramo, así que ponerse con
          un segundo pedido baja lo que cuenta el primero. */}
      <ConfirmDialog
        abierto={fichajeVariasPendiente !== null}
        titulo={
          fichajeVariasPendiente?.corta
            ? fichajeVariasPendiente.rol === "revisar"
              ? "Parar el planteo y empezar a revisar"
              : "Parar la revisión y volver a plantear"
            : (fichajeVariasPendiente?.yaCorrian ?? 0) > 0
              ? `El reloj pasa a repartirse entre ${fichajeVariasPendiente?.total} OF`
              : `Fichar ${fichajeVariasPendiente?.total ?? 0} OF a la vez`
        }
        mensaje={
          // Tres cosas distintas, y antes iban en una sola cadena con saltos de
          // línea: la frase de entrada, la lista y la advertencia del reparto
          // salían del mismo gris y del mismo tamaño, con los códigos de OF
          // sangrados a base de espacios. Se leía como un bloque, que es justo
          // lo que no puede pasar en el cuadro que dice QUÉ vas a fichar.
          //
          // Ahora cada una hace su trabajo: la entrada es una frase, la lista
          // es una lista —el pedido en mono, como en todas partes— y el reparto
          // va detrás de una raya, más pequeño. Lo ÚNICO en negrita es la
          // fracción: es el dato que sorprende, y el que hace volver atrás a
          // quien creía estar fichando una sola OF.
          <>
            <p>
              {fichajeVariasPendiente?.corta
                ? `Ahora estás ${fichajeVariasPendiente.corta.rol === "revisar" ? "revisando" : "planteando"} ${
                    fichajeVariasPendiente.corta.n === 1 ? "1 OF" : `${fichajeVariasPendiente.corta.n} OF`
                  }. Ese reloj se para —lo fichado queda guardado— y empieza a contar en:`
                : (fichajeVariasPendiente?.yaCorrian ?? 0) > 0
                  ? `Ya tienes ${fichajeVariasPendiente?.yaCorrian} OF corriendo. Al añadir estas, el reloj queda repartido entre todas:`
                  : "Se va a poner el reloj en marcha en:"}
            </p>
            <ul className="mt-2 flex flex-col gap-2.5">
              {(fichajeVariasPendiente?.porPedido ?? []).map((g) => (
                <li key={g.codigo}>
                  <p className="flex items-baseline gap-1.5">
                    {/* Mono solo el código, que es lo que se busca con el ojo.
                        El nombre del cliente en mono se leía como si fuera otro
                        código más. */}
                    <span className="font-mono text-xs font-semibold text-text">{g.codigo}</span>
                    <span className="truncate text-[11px]">{g.cliente}</span>
                  </p>
                  {/* Sangrada y sin viñeta: la sangría ya dice que cuelgan del
                      pedido, y el punto sobraba —el código y su descripción ya
                      van separados por uno—. */}
                  <ul className="mt-1 flex flex-col gap-0.5 pl-3">
                    {g.ofs.map((of) => (
                      <li key={of.codigo} className="flex items-baseline gap-1.5 text-xs">
                        <span className="font-mono text-text-muted">{of.codigo}</span>
                        <span className="truncate">{of.descripcion}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            {(fichajeVariasPendiente?.total ?? 0) > 1 && (
            <p className="mt-3 border-t border-border pt-2 text-[11px]">
              El tiempo se reparte a partes iguales: cada OF cuenta{" "}
              <strong className="font-semibold text-text">
                1/{fichajeVariasPendiente?.total}
              </strong>{" "}
              de lo que marque el reloj. Si solo quieres fichar una, abre el pedido y ficha esa
              OF.
            </p>
            )}
          </>
        }
        onConfirmar={() => {
          const pendiente = fichajeVariasPendiente;
          setFichajeVariasPendiente(null);
          if (pendiente) ficharAvisandoSiEsAjeno(pendiente.ofIds, pendiente.rol);
        }}
        onCancelar={() => setFichajeVariasPendiente(null)}
      />

      <ConfirmDialog
        abierto={fichajeAjenoPendiente !== null}
        titulo="Fichar en OF de un compañero"
        mensaje={`Vas a fichar en OFs asignadas a ${fichajeAjenoPendiente?.nombres.join(", ") ?? ""}. El tiempo contará igual (va a Oficina Técnica), pero la OF sigue asignada a esa persona. ¿Continuar?`}
        onConfirmar={() => {
          if (fichajeAjenoPendiente) {
            arrancarFichaje(fichajeAjenoPendiente.ofIds, fichajeAjenoPendiente.rol);
          }
          setFichajeAjenoPendiente(null);
        }}
        onCancelar={() => setFichajeAjenoPendiente(null)}
      />
    </SoloLecturaNotasProvider>
    </SoloLecturaProvider>
  );
}

