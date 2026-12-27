import type { NotaPedido } from "./nota-pedido";

// ─── Notas leídas, por cuenta y no por navegador (27/12/2026) ────────────────
// Lo leído vivía en localStorage: al entrar desde otro equipo volvían a sonar
// las ya leídas (tablero) o se callaban las no leídas (Producción). Ahora lo
// guarda el servidor (`aviso_visto`) y las dos campanas comparten este motor.
//
//   · Se guarda QUÉ AVISO se vio (nota + su `avisoAt`), no solo la nota: si al
//     editarla te vuelven a mencionar, el aviso es posterior y suena.
//   · Lo marcado se apunta antes en este navegador y se borra de aquí cuando
//     el servidor lo confirma; mientras tanto se reintenta en cada consulta.
//   · Lo que cada navegador tenía ya como leído se sube una vez. Solo lo que
//     se marcó nota a nota: la fecha «desde» de Producción no se traslada,
//     porque se ponía sola al entrar y no prueba que se leyera nada.
//
// Sin React a propósito: así se prueba con dos «equipos» contra la ruta real.

/** Un aviso de nota concreto: la nota y cuándo te llegó. */
export interface AvisoNotaVisto {
  id: number;
  avisoAt: string;
}

export type Almacen = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const CLAVE_DESCARTES = "coordina-avisos-descartados";
const CLAVE_BELEN = "coordina.belen.avisos-notas";
const CLAVE_PENDIENTES = "coordina-notas-vistas-pendientes";

/** Cuándo llegó el aviso: la mención o el público que la incluye, que puede ser
 *  después de escribirse la nota (al editarla). */
export const instanteAviso = (n: Pick<NotaPedido, "avisoAt" | "creadoAt">): string => n.avisoAt ?? n.creadoAt;

/** El id de la nota que apaga un descarte viejo de la campana del tablero
 *  (`ot:notaNueva:nota:7`, o con el pedido delante), o null si es de otro tipo. */
export function idNotaDeDescarte(clave: string): number | null {
  const m = /(?:^|:)notaNueva:nota:(\d+)$/.exec(clave);
  return m ? Number(m[1]) : null;
}

const esId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

function leerJson(almacen: Almacen | null, clave: string): unknown {
  try {
    const crudo = almacen?.getItem(clave);
    return crudo ? JSON.parse(crudo) : null;
  } catch {
    return null; // corrupto o sin permiso: como si no hubiera nada
  }
}

function escribirLista(almacen: Almacen | null, clave: string, lista: readonly unknown[]): void {
  try {
    if (lista.length) almacen?.setItem(clave, JSON.stringify(lista));
    else almacen?.removeItem(clave);
  } catch {
    /* Sin almacenamiento sigue valiendo lo de memoria. */
  }
}

const textos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Guarda los descartes del tablero SIN pisar los de notas que aún no se han
 *  subido: ya no son del tablero, los retira el motor cuando llegan. */
export function guardarDescartes(almacen: Almacen, personaId: string, claves: readonly string[]): void {
  const clave = `${CLAVE_DESCARTES}:${personaId}`;
  const notas = textos(leerJson(almacen, clave)).filter((c) => idNotaDeDescarte(c) !== null);
  almacen.setItem(clave, JSON.stringify([...notas, ...claves]));
}

/** Las notas que este navegador guardaba como leídas, de las dos campanas. */
export function leerHeredadas(almacen: Almacen | null, personaId: string): number[] {
  const ids = textos(leerJson(almacen, `${CLAVE_DESCARTES}:${personaId}`)).map(idNotaDeDescarte);
  const belen = leerJson(almacen, `${CLAVE_BELEN}:${personaId}`) as { vistas?: unknown } | null;
  const vistas: unknown[] = Array.isArray(belen?.vistas) ? belen.vistas : [];
  return [...new Set([...ids, ...vistas].filter(esId))];
}

function olvidarHeredadas(almacen: Almacen | null, personaId: string, subidas: ReadonlySet<number>): void {
  const clave = `${CLAVE_DESCARTES}:${personaId}`;
  const antes = textos(leerJson(almacen, clave));
  const quedan = antes.filter((c) => !subidas.has(idNotaDeDescarte(c) ?? -1));
  if (quedan.length !== antes.length) escribirLista(almacen, clave, quedan);
  try {
    almacen?.removeItem(`${CLAVE_BELEN}:${personaId}`);
  } catch {
    /* Ver escribirLista. */
  }
}

const esAviso = (v: unknown): v is AvisoNotaVisto =>
  typeof v === "object" && v !== null && esId((v as AvisoNotaVisto).id) && typeof (v as AvisoNotaVisto).avisoAt === "string";

const claveAviso = (a: AvisoNotaVisto) => `${a.id}|${a.avisoAt}`;

export interface EstadoNotas {
  /** Las que tienen que sonar: ya sin las leídas. */
  notas: NotaPedido[];
  destinos: string[];
  estado: "cargando" | "listo" | "error";
  /** ISO de la última consulta buena: el «hoy»/«ayer» de los avisos. */
  ahora: string;
}

export const ESTADO_INICIAL: EstadoNotas = { notas: [], destinos: [], estado: "cargando", ahora: "" };

const RUTA = "/api/notas-recientes";

export function crearMotorNotas(
  personaId: string | null,
  dep: {
    almacen: () => Almacen | null;
    pedir: (url: string, init?: RequestInit) => Promise<Response>;
    /** La sesión ha caducado (401). */
    sinSesion?: () => void;
    /** Cuánto se espera a una respuesta. Un envío colgado que no fallara nunca
     *  dejaría sin salir lo que se marque después, hasta recargar. */
    esperaMs?: number;
  },
) {
  const limite = () => AbortSignal.timeout(dep.esperaMs ?? 20_000);
  let estado = ESTADO_INICIAL;
  let recibidas: NotaPedido[] = [];
  // Lo visto en esta pestaña no se olvida al confirmarse: una consulta que
  // salió ANTES de guardar puede contestar después y traerlo otra vez.
  const vistas = new Map<number, string>();
  const heredadas = new Set<number>();
  // Copia en memoria de lo que falta por subir, por si no hay almacenamiento.
  const pendientes = new Map<string, AvisoNotaVisto>();
  const oyentes = new Set<() => void>();
  let cargado = false;
  let turno = 0;
  let subiendo: Promise<void> | null = null;
  const clavePendientes = `${CLAVE_PENDIENTES}:${personaId}`;

  const apuntar = (a: AvisoNotaVisto) => {
    const antes = vistas.get(a.id);
    if (antes === undefined || antes < a.avisoAt) vistas.set(a.id, a.avisoAt);
  };
  const leida = (n: NotaPedido): boolean => {
    const at = instanteAviso(n);
    const vista = vistas.get(n.id);
    // De lo heredado no se sabe qué versión se leyó: solo apaga el aviso
    // original, no una mención añadida después.
    return (vista !== undefined && vista >= at) || (heredadas.has(n.id) && at <= n.creadoAt);
  };
  const publicar = (cambio: Partial<EstadoNotas> = {}) => {
    estado = { ...estado, ...cambio, notas: recibidas.filter((n) => n.operarioId !== personaId && !leida(n)) };
    for (const f of oyentes) f();
  };
  /** Otra pestaña puede haber dejado algo: se relee lo guardado cada vez. */
  const leerGuardado = () => {
    if (!personaId) return;
    const guardado = leerJson(dep.almacen(), clavePendientes);
    for (const a of Array.isArray(guardado) ? guardado.filter(esAviso) : []) {
      pendientes.set(claveAviso(a), a);
      apuntar(a);
    }
  };

  async function subir(): Promise<void> {
    if (!personaId) return;
    leerGuardado();
    const envio = [...pendientes.values()];
    const viejas = leerHeredadas(dep.almacen(), personaId);
    for (const id of viejas) heredadas.add(id);
    if (envio.length === 0 && viejas.length === 0) return;
    try {
      const r = await dep.pedir(RUTA, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operarioId: personaId, vistas: envio, heredadas: viejas }),
        // Abrir un aviso puede cambiar de página: que el envío no se corte.
        keepalive: true,
        signal: limite(),
      });
      if (!r.ok) return; // sigue apuntado: se reintenta en la próxima consulta
    } catch {
      return;
    }
    for (const a of envio) pendientes.delete(claveAviso(a));
    const hechas = new Set(envio.map(claveAviso));
    const guardado = leerJson(dep.almacen(), clavePendientes);
    if (Array.isArray(guardado))
      escribirLista(dep.almacen(), clavePendientes, guardado.filter(esAviso).filter((a) => !hechas.has(claveAviso(a))));
    if (viejas.length) olvidarHeredadas(dep.almacen(), personaId, new Set(viejas));
    // Lo marcado mientras se enviaba.
    if (pendientes.size > 0) await subir();
  }
  const sincronizar = (): Promise<void> => {
    subiendo ??= subir().finally(() => { subiendo = null; });
    return subiendo;
  };

  async function consultar(): Promise<void> {
    if (!cargado && personaId) {
      cargado = true;
      leerGuardado();
      for (const id of leerHeredadas(dep.almacen(), personaId)) heredadas.add(id);
    }
    const mio = ++turno;
    try {
      const r = await dep.pedir(RUTA, { cache: "no-store", signal: limite() });
      if (mio !== turno) return;
      if (r.status === 401) dep.sinSesion?.();
      if (!r.ok) throw new Error("No se pudieron comprobar las notas");
      const d = (await r.json()) as { avisos: NotaPedido[]; destinos?: string[] };
      if (mio !== turno) return;
      recibidas = d.avisos;
      publicar({ destinos: d.destinos ?? [], estado: "listo", ahora: new Date().toISOString() });
    } catch {
      if (mio === turno) publicar({ estado: "error" });
      return;
    }
    // Sin destinos no hay sesión (login apagado): no hay cuenta donde guardar.
    if (estado.destinos.length > 0) await sincronizar();
  }

  return {
    leer: () => estado,
    suscribir: (f: () => void) => {
      oyentes.add(f);
      return () => { oyentes.delete(f); };
    },
    consultar,
    /** Consulta ahora y cada `cadaMs`. Devuelve cómo pararlo. */
    arrancar: (cadaMs = 30_000) => {
      void consultar();
      const id = setInterval(() => void consultar(), cadaMs);
      return () => {
        clearInterval(id);
        turno++; // lo que esté en vuelo ya no cuenta
      };
    },
    /** Da por leídos estos avisos, tal y como están ahora en la campana. */
    marcar: (ids: readonly number[]): Promise<void> => {
      const suyas = new Set(ids);
      const nuevas = estado.notas.filter((n) => suyas.has(n.id)).map((n) => ({ id: n.id, avisoAt: instanteAviso(n) }));
      if (!personaId || nuevas.length === 0) return Promise.resolve();
      leerGuardado();
      for (const a of nuevas) {
        apuntar(a);
        pendientes.set(claveAviso(a), a);
      }
      escribirLista(dep.almacen(), clavePendientes, [...pendientes.values()]);
      publicar();
      return sincronizar();
    },
  };
}
