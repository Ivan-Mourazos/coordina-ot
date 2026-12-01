"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Operario } from "@/lib/types";
import type { AvisoNotas } from "@/lib/herramientas";
import {
  NOTA_MAX,
  fmtCuandoNota,
  ordenarHilo,
  validarTexto,
  type Destino,
  type NotaPedido,
} from "@/lib/nota-pedido";
import type { PersonaPublica } from "@/lib/personas";
import { OPERARIO_SISTEMA } from "@/lib/pedido-scan";
import { OpDot } from "./Select";
import { ConfirmDialog } from "./ConfirmDialog";
import { useSoloLecturaNotas } from "./SoloLectura";
import { AcentoBloque } from "./AcentoBloque";
import { CampoMencion } from "./notas/CampoMencion";
import { ChipSoloPara, SelectorPara, nombreDestino } from "./notas/SelectorPara";
import { TextoNota } from "./notas/TextoNota";

// ─── El hilo de notas de un pedido ───────────────────────────────────────────
// El post-it que pidió Ángel: lo que sabe OT y no está en ningún campo de RPS
// —"falta confirmar el color", "hablar con Juan José antes de cortar"— para que
// no se pierda al pasar el trabajo a otro.
//
// Hilo y no una nota que se reescribe: al traspasar hace falta saber QUIÉN dijo
// qué y CUÁNDO, y con un solo texto el segundo que escribe borra al primero.
//
// El hilo se pide al abrir el pedido y se recarga al guardar. NO hay sondeo: si
// otro escribe mientras lo tienes abierto, lo ves al volver a abrirlo. Para
// seis personas y notas de dos líneas, montar tiempo real no compensa.

export function NotasPedido({
  pedido,
  miId,
  operarios,
  soloLectura: soloLecturaProp = false,
  onCuenta,
  avisos = [],
}: {
  /** CÓDIGO del pedido ("AR.26.03914"), no su id interno: es lo que sobrevive
   *  al paso al Historial, donde el id cambia. */
  pedido: string;
  miId: string | null;
  operarios: readonly Operario[];
  /** El Historial no escribe: el pedido ya está cerrado para OT. */
  soloLectura?: boolean;
  /** Cuántas notas vivas hay, cada vez que cambia (la pestaña de Belén la enseña). */
  onCuenta?: (vivas: number) => void;
  /** Avisos fijos que salen de los datos del pedido, no de nadie que los
   *  escriba («ENVIAR A PORTANOVA»). Van encima del hilo y no se borran. */
  avisos?: readonly AvisoNotas[];
}) {
  // La cuenta de Dirección (contexto) y el Historial (prop) cierran lo mismo,
  // salvo para Dirección, que sí escribe notas (16/11/2026).
  const soloLecturaCuenta = useSoloLecturaNotas();
  const soloLectura = soloLecturaProp || soloLecturaCuenta;
  const [notas, setNotas] = useState<NotaPedido[] | null>(null);
  // El error lleva si se arregla recargando. Un fallo de CARGA sí (de ahí el
  // botón "Reintentar"); uno de GUARDADO no, que recargar tiraría lo escrito.
  const [error, setError] = useState<{ texto: string; recargable: boolean } | null>(null);
  // Desde el 16/11/2026 una nota es para todos salvo que se elija «Para…», y
  // la consulta pública (sin sesión) solo la enseña si se marca a propósito.
  const [borrador, setBorrador] = useState<Borrador>(BORRADOR_VACIO);
  const [escribiendo, setEscribiendo] = useState(false);
  const [editando, setEditando] = useState<(Borrador & { id: number }) | null>(null);
  // Para pintar las menciones con su nombre y ofrecerlas al escribir @.
  const [personas, setPersonas] = useState<PersonaPublica[]>([]);
  // Lo que soy yo («persona:ivan», «seccion:ot»…): resalta lo que va conmigo.
  const [misDestinos, setMisDestinos] = useState<string[]>([]);
  const [borrando, setBorrando] = useState<NotaPedido | null>(null);
  // La respuesta que se está escribiendo, colgada de la nota `padreId`.
  const [respondiendo, setRespondiendo] = useState<{ padreId: number; texto: string } | null>(null);
  // Conversaciones que alguien abrió o plegó a mano. Sin entrada, manda la
  // regla: las resueltas, plegadas; el resto, abiertas.
  const [plegado, setPlegado] = useState<ReadonlyMap<number, boolean>>(new Map());
  const [guardando, setGuardando] = useState(false);
  const reqSeq = useRef(0);
  // El pedido que se ve AHORA. `cargar` está memoizado por pedido
  // (`useCallback(..., [pedido])`) y `mandar` no: `mandar` cierra sobre el
  // pedido de SU propio render, así que al volver de un await no puede
  // fiarse de esa variable capturada para saber si sigue siendo el pedido en
  // pantalla. Este ref es la única fuente que se actualiza sola.
  const pedidoVigenteRef = useRef(pedido);
  useEffect(() => {
    pedidoVigenteRef.current = pedido;
  }, [pedido]);

  const cargar = useCallback(async () => {
    const seq = ++reqSeq.current;
    try {
      const r = await fetch(`/api/notas?pedido=${encodeURIComponent(pedido)}`, {
        cache: "no-store",
      });
      if (!r.ok) throw new Error(String(r.status));
      const d = (await r.json()) as { notas: NotaPedido[]; destinos?: string[] };
      if (seq !== reqSeq.current) return; // respuesta de un pedido anterior: la ignoramos
      setNotas(d.notas);
      setMisDestinos(d.destinos ?? []);
      setError(null);
    } catch {
      if (seq !== reqSeq.current) return;
      // NO se pone `notas` a [], que pintaría "Sin notas" sobre un pedido que
      // a lo mejor tiene el recado que se venía a leer. "No lo sé" y "no hay
      // ninguna" tienen que poder distinguirse: es justo el fallo que esta
      // función existe para evitar. Si ya había notas cargadas, se quedan.
      setError({ texto: "No se pudieron cargar las notas.", recargable: true });
    }
  }, [pedido]);

  useEffect(() => {
    // Diferido con setTimeout(0), como en HistorialDrawer: un efecto no puede
    // llamar a setState de forma síncrona (react-hooks/set-state-in-effect).
    const id = setTimeout(() => {
      setNotas(null);
      setError(null);
      setEditando(null);
      setEscribiendo(false);
      setBorrador(BORRADOR_VACIO);
      setBorrando(null);
      setRespondiendo(null);
      setPlegado(new Map());
      void cargar();
    }, 0);
    return () => clearTimeout(id);
  }, [cargar]);

  // Una vez por ficha: la plantilla cambia poco. Si falla, las menciones salen
  // como «@alguien» y el @ solo ofrece secciones; la nota se puede escribir.
  useEffect(() => {
    let vivo = true;
    fetch("/api/personas", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ personas: PersonaPublica[] }>) : null))
      .then((d) => {
        if (vivo && d) setPersonas(d.personas);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);

  /** Manda el cambio y recarga el hilo. Devuelve si salió bien, para que quien
   *  llama sepa si puede cerrar su editor. */
  async function mandar(init: RequestInit): Promise<boolean> {
    setGuardando(true);
    // Se limpia al EMPEZAR el intento, no solo cuando sale bien: si no, un
    // reintento tras un fallo seguiría enseñando el error del intento anterior
    // mientras este está en marcha.
    setError(null);
    try {
      const r = await fetch("/api/notas", {
        headers: { "Content-Type": "application/json" },
        ...init,
      });
      if (!r.ok) {
        const d = (await r.json().catch(() => null)) as { error?: string } | null;
        // Guard de PEDIDO, no solo de orden de llegada: el reqSeq de `cargar`
        // solo sabe qué respuesta es la más reciente, no de qué pedido es, y
        // esta puede haber tardado tanto que la pantalla ya muestra otro
        // pedido (sin key={pedido} la instancia sobrevive al cambio). Sin
        // este guard, pintaríamos aquí el error de un pedido sobre la ficha
        // de otro.
        if (pedidoVigenteRef.current !== pedido) return false;
        setError({ texto: d?.error ?? "No se pudo guardar.", recargable: false });
        return false;
      }
      // Mismo guard antes de recargar: `cargar` cierra sobre ESTE pedido, y
      // si ya no es el que se ve, llamarlo pintaría sus notas sobre las del
      // pedido actual.
      if (pedidoVigenteRef.current !== pedido) return false;
      await cargar();
      return true;
    } catch {
      if (pedidoVigenteRef.current !== pedido) return false; // idem
      setError({ texto: "No se pudo guardar. Comprueba la conexión.", recargable: false });
      return false;
    } finally {
      setGuardando(false);
    }
  }

  const opPorId = (id: string) => operarios.find((o) => o.id === id) ?? null;
  const ahora = new Date().toISOString();
  const puedeEscribir = !soloLectura && miId !== null;
  // Con un editor abierto (nota nueva o edición) no se ofrece abrir otro: el
  // clic cambiaría de objetivo y lo escrito en el primero se perdería sin
  // avisar. Mismo candado que ya usa el botón "+ Añadir".
  const hayEditorAbierto = escribiendo || editando !== null || respondiendo !== null;
  // Vacío es lo NORMAL, y el bloque va arriba de la ficha (encima de las OF):
  // sin notas se queda en una línea, rótulo y botón, para no empujar hacia
  // abajo lo que se viene a hacer.
  const vacio = notas !== null && notas.length === 0 && !escribiendo && !error;
  const filas = ordenarHilo(notas ?? [], (id) => plegado.get(id));
  const vivas = (notas ?? []).filter((n) => !n.borrada).length;
  // Solo con el hilo cargado: mientras carga no se sabe, y no se pisa la cuenta.
  const cargadas = notas !== null;
  useEffect(() => {
    if (cargadas) onCuenta?.(vivas);
    // onCuenta se escribe en el sitio: cambiarla no cambia la cuenta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cargadas, vivas]);
  const nombreDe = (id: string) =>
    id === OPERARIO_SISTEMA ? "Coordina" : (opPorId(id)?.nombre ?? personas.find((p) => p.id === id)?.nombre ?? id);
  const plegar = (raizId: number, valor: boolean | undefined) =>
    setPlegado((m) => {
      const x = new Map(m);
      if (valor === undefined) x.delete(raizId);
      else x.set(raizId, valor);
      return x;
    });

  return (
    <div className="bloque-3d mb-4 rounded-xl p-3 bajo:mb-2 bajo:px-3 bajo:py-2">
      <div data-bloque="notas" className={`cabecera-bloque flex items-center gap-2 ${vacio ? "" : "mb-2"}`}>
        <AcentoBloque tipo="notas" />
        <p className="text-[11px] font-semibold uppercase tracking-wide text-text">
          Notas{vivas > 0 ? ` (${vivas})` : ""}
        </p>
        {vacio && (
          <span
            className="text-[11px] text-text-muted"
            title="Aquí se apunta lo que hay que saber de este pedido y no está en RPS."
          >
            · Sin notas
          </span>
        )}
        {/* El botón sale SIEMPRE que se pueda escribir, también con el hilo
            vacío: si no, nadie descubre que esto existe. */}
        {puedeEscribir && !hayEditorAbierto && (
          <button
            type="button"
            onClick={() => setEscribiendo(true)}
            // chip-3d, el botón de la casa: con solo un borde gris se leía
            // como texto, sobre todo en oscuro.
            className="chip-3d ml-auto rounded-lg px-2 py-0.5 text-[11px] font-semibold text-text"
          >
            + Añadir
          </button>
        )}
      </div>

      {avisos.length > 0 && (
        <ul className={`${vacio ? "mt-2" : ""} mb-2 space-y-1.5`}>
          {avisos.map((a) => (
            <li
              key={a.titulo}
              role="note"
              className="relative overflow-hidden rounded-lg bg-amber-100 py-2 pl-4 pr-3 dark:bg-amber-950/60"
            >
              <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-amber-600 dark:bg-amber-400" />
              <p className="text-[13px] font-bold uppercase tracking-wide text-amber-900 dark:text-amber-200">
                ⚠ {a.titulo}
              </p>
              {a.detalle && (
                <p className="mt-0.5 text-[11.5px] leading-snug text-amber-900/90 dark:text-amber-100/90">{a.detalle}</p>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Tres estados que NO se pueden confundir: aún no lo sé, falló, y no hay
          ninguna. Con el error delante no se dice ni "Cargando" ni "Sin notas":
          quien lee tiene que saber que puede haber un recado que no le llegó. */}
      {notas === null && !error && <p className="text-[11px] text-text-muted">Cargando notas…</p>}


      <ul className="space-y-2.5">
        {filas.map(({ nota: n, nivel, raizId, respuestas, plegada }) => {
          const op = opPorId(n.operarioId);
          // Las notas que escribe la propia web (p. ej. "han vuelto a escanear
          // el parte"). No son de ningún operario, así que `mia` es falso para
          // todo el mundo y nadie puede editarlas ni borrarlas: son el registro
          // permanente. Solo se les pone cara y nombre, que si no salían con el
          // id crudo, "sistema", y un círculo gris.
          const delSistema = n.operarioId === OPERARIO_SISTEMA;
          const mia = n.operarioId === miId;
          // La sangría se corta en el nivel 3: el panel es estrecho. Más hondo,
          // mismo margen y «↳ respondiendo a…» para no perder el hilo.
          const sangria = SANGRIA[Math.min(nivel, 3)];
          const esRaiz = nivel === 0;
          const resuelta = esRaiz && !!n.resueltaAt;
          // Lo que va debajo de cada nota: su cuadro de respuesta, si se está
          // contestando, y en la raíz el botón de plegar la conversación.
          const pie = (
            <>
              {respondiendo?.padreId === n.id && (
                <div className={`mt-2 ${SANGRIA[Math.min(nivel + 1, 3)]}`}>
                  <Editor
                    respuesta
                    valor={{ texto: respondiendo.texto, para: [], enConsultaPublica: false }}
                    onCambio={(b) => {
                      if (b.texto !== undefined) setRespondiendo({ ...respondiendo, texto: b.texto });
                    }}
                    personas={personas}
                    miId={miId}
                    guardando={guardando}
                    onGuardar={async () => {
                      const ok = await mandar({
                        method: "POST",
                        body: JSON.stringify({ pedido, operarioId: miId, texto: respondiendo.texto, padreId: n.id }),
                      });
                      if (ok) setRespondiendo(null);
                    }}
                    onCancelar={() => setRespondiendo(null)}
                  />
                </div>
              )}
              {esRaiz && respuestas > 0 && (
                <button
                  type="button"
                  aria-expanded={!plegada}
                  onClick={() => plegar(n.id, !plegada)}
                  className="ml-7 mt-1.5 text-[11px] font-semibold text-text-muted hover:text-text"
                >
                  {plegada
                    ? `▸ Ver ${respuestas === 1 ? "1 respuesta" : `${respuestas} respuestas`}`
                    : "▾ Ocultar respuestas"}
                </button>
              )}
            </>
          );
          if (n.borrada) {
            // Borrada con respuestas vivas: su hueco, para no dejarlas huérfanas.
            return (
              <li key={n.id} className={sangria}>
                <p className="recuadro rounded-lg px-3 py-2 text-[11px] italic text-text-muted">Nota borrada</p>
                {pie}
              </li>
            );
          }
          if (editando?.id === n.id) {
            return (
              <li key={n.id} className={sangria}>
                <Editor
                  respuesta={!esRaiz}
                  valor={editando}
                  onCambio={(b) => setEditando({ ...editando, ...b })}
                  personas={personas}
                  miId={miId}
                  guardando={guardando}
                  onGuardar={async () => {
                    const ok = await mandar({
                      method: "PATCH",
                      body: JSON.stringify({
                        id: n.id,
                        operarioId: miId,
                        texto: editando.texto,
                        // Una respuesta no tiene público propio: hereda el de la raíz.
                        ...(esRaiz && {
                          para: editando.para,
                          enConsultaPublica: editando.para.length === 0 && editando.enConsultaPublica,
                        }),
                      }),
                    });
                    if (ok) setEditando(null);
                  }}
                  onCancelar={() => setEditando(null)}
                />
                {pie}
              </li>
            );
          }
          // Las de la web, sin conversación debajo: UNA línea, sin tarjeta
          // (Iván, 18/11/2026). Con tres reescaneos el hilo era un muro gris
          // y los recados de las personas no destacaban. El texto entero y a
          // quién va, al pasar el ratón.
          if (delSistema && respuestas === 0 && respondiendo?.padreId !== n.id) {
            const reescaneo = /vuelto a escanear el parte \(([^)]+)\)/.exec(n.texto);
            const corto = reescaneo ? `Parte reescaneado el ${reescaneo[1]}` : n.texto;
            const titulo = `${n.texto}${n.para.length ? `\nSolo para: ${n.para.map((d) => nombreDestino(d, personas)).join(", ")}` : ""}`;
            return (
              <li key={n.id} className={sangria}>
                <p
                  title={titulo}
                  className={`flex items-center gap-1.5 px-1 text-[11px] text-text-muted ${resuelta ? "opacity-70" : ""}`}
                >
                  <span
                    aria-hidden
                    className="flex size-3.5 shrink-0 items-center justify-center rounded-full bg-amber-700 text-[8px] font-bold text-white dark:bg-amber-400 dark:text-brand-950"
                  >
                    !
                  </span>
                  <span className="font-semibold text-text">Coordina</span>
                  <time dateTime={n.creadoAt} className="shrink-0">· {fmtCuandoNota(n.creadoAt, ahora)}</time>
                  <span className="min-w-0 truncate">· {corto}</span>
                  <span className="sr-only">{titulo}</span>
                </p>
              </li>
            );
          }
          return (
            <li key={n.id} className={sangria}>
              <div className={`group/nota recuadro flex gap-2.5 rounded-lg p-3 ${resuelta ? "opacity-80" : ""}`}>
                {delSistema ? (
                  <span
                    aria-hidden
                    className="flex size-4.5 shrink-0 items-center justify-center rounded-full bg-amber-700 text-[9px] font-bold text-white dark:bg-amber-400 dark:text-brand-950"
                  >
                    !
                  </span>
                ) : op ? (
                  <OpDot color={op.color} iniciales={op.iniciales} />
                ) : (
                  // Quien ya no está en la plantilla no tiene color ni iniciales,
                  // pero su nota sigue valiendo: hueco del mismo tamaño para que
                  // las filas no bailen.
                  <span className="size-4.5 shrink-0 rounded-full ring-1 ring-inset ring-border" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-1.5 text-[11px]">
                    <span className="font-semibold text-text">
                      {delSistema ? "Coordina" : (op?.nombre ?? n.autor ?? n.operarioId)}
                    </span>
                    <time dateTime={n.creadoAt} title={new Date(n.creadoAt).toLocaleString("es-ES")} className="text-text-muted">· {fmtCuandoNota(n.creadoAt, ahora)}</time>
                    {nivel > 3 && n.respondeA && (
                      <span className="text-text-muted">↳ respondiendo a {nombreDe(n.respondeA)}</span>
                    )}
                    <ChipSoloPara para={n.para} personas={personas} />
                    {n.enConsultaPublica && (
                      // Que se sepa qué se lee desde fuera, sin sesión.
                      <span
                        title="La ve también quien entra sin iniciar sesión: comerciales, taller…"
                        className="rounded-full bg-[var(--hero-relleno)] px-2 py-px text-[10px] font-semibold text-text-muted"
                      >
                        En la consulta pública
                      </span>
                    )}
                    {resuelta && n.resueltaAt && (
                      <span
                        title={`Resuelta por ${nombreDe(n.resueltaPor ?? "")} · ${fmtCuandoNota(n.resueltaAt, ahora)}`}
                        className="rounded-full bg-emerald-600 px-2 py-px text-[10px] font-semibold text-white dark:bg-emerald-400 dark:text-brand-950"
                      >
                        Resuelta
                      </span>
                    )}
                    {n.editadoAt && (
                      <span
                        className="text-text-muted"
                        title={`Editada el ${fmtCuandoNota(n.editadoAt, ahora)}`}
                      >
                        · editada
                      </span>
                    )}
                    {puedeEscribir && !hayEditorAbierto && (
                      // Con ratón se descubren al pasar; en táctil y con teclado
                      // siguen disponibles sin tener que acertar un gesto de hover.
                      <span className="ml-auto flex shrink-0 gap-2 [@media(hover:hover)]:opacity-0 group-hover/nota:opacity-100 group-focus-within/nota:opacity-100">
                        <button
                          type="button"
                          onClick={() => {
                            setRespondiendo({ padreId: n.id, texto: "" });
                            // Responder dentro de una conversación plegada la abre.
                            plegar(raizId, false);
                          }}
                          className="text-[10px] font-semibold text-text-muted hover:text-text"
                        >
                          Responder
                        </button>
                        {esRaiz && (
                          // Cualquiera que la vea, no solo quien la abrió: la
                          // da por resuelta quien sabe que ya está.
                          <button
                            type="button"
                            onClick={() => {
                              // Vuelve a la regla: resuelta, plegada; reabierta, abierta.
                              plegar(n.id, undefined);
                              void mandar({
                                method: "PATCH",
                                body: JSON.stringify({ id: n.id, operarioId: miId, resuelta: !resuelta }),
                              });
                            }}
                            className="text-[10px] font-semibold text-text-muted hover:text-text"
                          >
                            {resuelta ? "Reabrir" : "Resuelta"}
                          </button>
                        )}
                        {mia && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setEditando({ id: n.id, texto: n.texto, para: n.para, enConsultaPublica: n.enConsultaPublica })
                              }
                              className="text-[10px] font-semibold text-text-muted hover:text-text"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => setBorrando(n)}
                              className="text-[10px] font-semibold text-text-muted hover:text-red-600 dark:hover:text-red-400"
                            >
                              Borrar
                            </button>
                          </>
                        )}
                      </span>
                    )}
                  </p>
                  <p className="mt-1.5 whitespace-pre-line break-words text-[13px] leading-relaxed text-text">
                    <TextoNota texto={n.texto} personas={personas} misDestinos={misDestinos} />
                  </p>
                </div>
              </div>
              {pie}
            </li>
          );
        })}
      </ul>

      {puedeEscribir && escribiendo && editando === null && (
        <div className="mt-2">
          <Editor
            valor={borrador}
            onCambio={(b) => setBorrador({ ...borrador, ...b })}
            personas={personas}
            miId={miId}
            guardando={guardando}
            onGuardar={async () => {
              const ok = await mandar({
                method: "POST",
                body: JSON.stringify({
                  pedido,
                  operarioId: miId,
                  texto: borrador.texto,
                  para: borrador.para,
                  enConsultaPublica: borrador.para.length === 0 && borrador.enConsultaPublica,
                }),
              });
              if (ok) {
                setBorrador(BORRADOR_VACIO);
                setEscribiendo(false);
              }
            }}
            onCancelar={() => {
              setBorrador(BORRADOR_VACIO);
              setEscribiendo(false);
            }}
          />
        </div>
      )}

      {error && (
        <div
          className="mt-1.5 flex flex-wrap items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/5 px-2 py-1.5 text-[11px] text-text"
          role="alert"
        >
          {error.texto}
          {/* Mismo remedio que el drawer del historial: sin este botón la única
              salida era cerrar el pedido y volver a abrirlo. */}
          {error.recargable && (
            <button
              type="button"
              onClick={() => void cargar()}
              className="chip-3d rounded-lg px-2 py-0.5 text-[10px] font-semibold"
            >
              Reintentar
            </button>
          )}
        </div>
      )}

      <ConfirmDialog
        abierto={borrando !== null}
        titulo="Borrar la nota"
        tono="peligro"
        mensaje={`Se quita del hilo:\n\n"${borrando?.texto.slice(0, 160) ?? ""}"`}
        onConfirmar={() => {
          const n = borrando;
          setBorrando(null);
          if (n) {
            void mandar({
              method: "DELETE",
              body: JSON.stringify({ id: n.id, operarioId: miId }),
            });
          }
        }}
        onCancelar={() => setBorrando(null)}
      />
    </div>
  );
}

interface Borrador {
  texto: string;
  /** Vacío = para todos. */
  para: Destino[];
  /** Solo cuenta con `para` vacío: una nota restringida nunca es pública. */
  enConsultaPublica: boolean;
}

const BORRADOR_VACIO: Borrador = { texto: "", para: [], enConsultaPublica: false };

/** Margen por nivel de respuesta; a partir del 3, el mismo. */
const SANGRIA = ["", "ml-5", "ml-10", "ml-15"] as const;

/** El cuadro de escribir, el mismo para una nota nueva y para editar una. */
function Editor({
  valor,
  onCambio,
  onGuardar,
  onCancelar,
  personas,
  miId,
  guardando,
  respuesta = false,
}: {
  /** Una respuesta no elige público: hereda el de la conversación. */
  respuesta?: boolean;
  valor: Borrador;
  onCambio: (b: Partial<Borrador>) => void;
  onGuardar: () => void;
  onCancelar: () => void;
  personas: readonly PersonaPublica[];
  miId: string | null;
  guardando: boolean;
}) {
  // La validación es la misma que en la ruta (`validarTexto`): antes se
  // recalculaba aquí a mano con `valor.trim().length` y divergía, porque
  // `validarTexto` normaliza `\r\n` a `\n` antes de medir y esta copia no.
  const validacion = validarTexto(valor.texto);
  const vacio = !validacion.ok && validacion.motivo === "vacio";
  const pasado = !validacion.ok && validacion.motivo === "largo";
  // El contador tiene que medir el mismo texto que acaba de medir
  // `validarTexto` (normalizado), no el crudo del textarea: `validarTexto` no
  // devuelve el texto cuando falla, así que se repite aquí la misma normalización.
  const largo = valor.texto.replace(/\r\n/g, "\n").trim().length;
  const restringida = valor.para.length > 0;
  return (
    <div>
      <CampoMencion
        valor={valor.texto}
        onCambio={(texto) => onCambio({ texto })}
        onGuardar={onGuardar}
        onCancelar={onCancelar}
        personas={personas}
        miId={miId}
        disabled={guardando}
        puedeGuardar={!vacio && !pasado}
      />
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onGuardar}
          disabled={vacio || pasado || guardando}
          className="rounded-full bg-brand-400 px-3 py-1 text-[11px] font-semibold text-brand-950 active:scale-[.97] disabled:opacity-50"
        >
          {guardando ? "Guardando…" : "Guardar"}
        </button>
        <button
          type="button"
          onClick={onCancelar}
          disabled={guardando}
          className="rounded-full bg-[var(--hero-relleno)] px-3 py-1 text-[11px] font-semibold text-text-muted hover:text-text active:scale-[.97] disabled:opacity-50"
        >
          Cancelar
        </button>
        {pasado && (
          <span className="text-[10px] text-error">
            {largo} de {NOTA_MAX} caracteres
          </span>
        )}
        {!respuesta && (
          <div className="ml-auto flex items-center gap-3">
            {/* Restringida nunca es pública: la casilla ni se ofrece. */}
            {!restringida && (
              <label
                className="flex cursor-pointer items-center gap-1.5 text-[11px] text-text-muted"
                title="La verá también quien entra sin iniciar sesión: comerciales, taller… Cualquiera en la red de la empresa."
              >
                <input
                  type="checkbox"
                  checked={valor.enConsultaPublica}
                  disabled={guardando}
                  onChange={(e) => onCambio({ enConsultaPublica: e.target.checked })}
                />
                Visible en la consulta pública
              </label>
            )}
            <SelectorPara
              para={valor.para}
              onPara={(para) => onCambio({ para })}
              personas={personas}
              miId={miId}
              disabled={guardando}
            />
          </div>
        )}
      </div>
      {restringida && !respuesta && (
        <p className="mt-1 text-right">
          <ChipSoloPara para={valor.para} personas={personas} />
        </p>
      )}
    </div>
  );
}
