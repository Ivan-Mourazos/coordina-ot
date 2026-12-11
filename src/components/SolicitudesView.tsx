"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ESTADOS_SOLICITUD,
  encaja,
  sinCoger,
  type EstadoSolicitud,
  type Solicitud,
} from "@/lib/solicitudes";
import type { SeccionId } from "@/lib/secciones";
import { VisorDocumento, type DocumentoAbrible } from "./VisorDocumento";
import { FilaDesplegable } from "./FilaDesplegable";
import { useAcordeon } from "./Acordeon";
import { BloqueLista } from "./BloqueLista";
import { CargandoFilas } from "./Cargando";
import { Select } from "./Select";

// ─── Solicitudes de comerciales ──────────────────────────────────────────────
// Una fila por solicitud, aunque en RPS sean varias tareas seguidas (ver
// lib/solicitudes.ts). Solo lectura: se coge en RPS y aquí se ve al refrescar.
//
// Fila de una línea que se despliega, como Pendientes e Historial (comité,
// 11/12/2026): eran tarjetas con todo abierto y en pantalla cabían una o dos.
// La fila enseña el COMENTARIO del comercial y no la «descripción de la
// oportunidad»: en RPS esa descripción es genérica («TOLDOS», «PTO VARIOS») y lo
// que distingue un trabajo de otro va en el comentario. Sin columna de estado:
// la pestaña elegida ya lo dice, y el color queda para el aviso sin leer.

const REFRESCO_MS = 60_000;
/** Las que se pintan de golpe: el histórico son cientos, y el resto llega con «Ver más». */
const POR_TANDA = 50;
const APARTADOS = Object.entries(ESTADOS_SOLICITUD) as [EstadoSolicitud, string][];

/** Las mismas columnas en la cabecera y en cada fila, literal para Tailwind:
 *  chevron, referencia, qué pide, tipo, comercial, técnico y fecha. */
const COLUMNAS =
  "grid grid-cols-[28px_112px_minmax(0,1fr)_minmax(120px,13rem)_112px_minmax(120px,10rem)_64px] items-center gap-x-3";

/** Los adjuntos de una solicitud, en la forma que entiende el visor de la web. */
function documentosDe(s: Solicitud): DocumentoAbrible[] {
  const delComercial = s.adjuntos.map((a) => ({
    descripcion: a.archivo,
    archivo: a.archivo,
    clase: "Adjunto del comercial",
    url: `/api/solicitudes/adjunto/${a.tarea}/${a.numero}`,
  }));
  // Lo que subió el técnico, el primero: es el resultado de la solicitud.
  const delTecnico = s.documentoTecnico
    ? [{
        descripcion: s.documentoTecnico.archivo,
        archivo: s.documentoTecnico.archivo,
        clase: "Resultado del técnico",
        url: `/api/solicitudes/documento/${s.id}`,
      }]
    : [];
  return [...delTecnico, ...delComercial];
}

const fmt = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;

/** El tipo llega en mayúsculas de RPS y en una columna estrecha grita más que
 *  lo que se pide: solo la primera letra en mayúscula. */
function comoFrase(texto: string): string {
  const bajo = texto.toLocaleLowerCase("es-ES");
  return bajo.charAt(0).toLocaleUpperCase("es-ES") + bajo.slice(1);
}

/** El comentario en una línea: sus saltos pasan a separadores. */
const enUnaLinea = (texto: string) => texto.replace(/\s*\n+\s*/g, " · ").trim();

function etiquetaEstado(s: { estado: EstadoSolicitud; tecnico: string | null }): string {
  if (s.estado === "sin_coger") return "Sin coger";
  if (s.estado === "cogida") return s.tecnico ? `La tiene ${s.tecnico}` : "Cogida";
  return s.tecnico ? `Hecha por ${s.tecnico}` : "Terminada";
}

/** Un bloque de texto del detalle: rótulo y párrafo a menos de 80 letras. */
function Texto({ rotulo, children }: { rotulo: string; children: string }) {
  return (
    <div className="min-w-0 border-l-[3px] border-border pl-3">
      <p className="text-[11px] font-semibold text-text-muted">{rotulo}</p>
      <p className="mt-0.5 max-w-[75ch] whitespace-pre-line break-words text-sm text-text">{children}</p>
    </div>
  );
}

function Detalle({ s, onAbrir }: { s: Solicitud; onAbrir: (documentos: DocumentoAbrible[], indice: number) => void }) {
  const documentos = documentosDe(s);
  const datos = [
    s.descripcion && `Oportunidad: ${s.descripcion}`,
    s.oportunidad && `Nº ${s.oportunidad}`,
    s.presupuesto && `Presupuesto ${s.presupuesto}`,
    s.actividad && `Actividad ${s.actividad}`,
    `Pedida el ${fmt(s.fecha)}`,
    s.fechaRealizacion && `hecha el ${fmt(s.fechaRealizacion)}`,
  ].filter(Boolean);
  return (
    <div className="space-y-3 py-1">
      <p className="text-xs tabular-nums text-text-muted">{datos.join(" · ")}</p>

      {(s.comentario || s.respuesta) && (
        <div className="grid gap-3 lg:grid-cols-2">
          {s.comentario && <Texto rotulo={`Qué pide ${s.comercial}`}>{s.comentario}</Texto>}
          {s.respuesta && <Texto rotulo={s.tecnico ? `Respuesta de ${s.tecnico}` : "Respuesta del técnico"}>{s.respuesta}</Texto>}
        </div>
      )}

      {s.avisoPendiente && (
        <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">El comercial aún no ha leído el aviso.</p>
      )}

      {documentos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {documentos.map((d, i) => (
            <button
              key={d.url}
              type="button"
              onClick={() => onAbrir(documentos, i)}
              title={`${d.clase}: ${d.archivo}`}
              className={`max-w-full truncate px-3.5 py-1.5 text-xs font-semibold ${
                d.clase === "Resultado del técnico" ? "boton-3d bg-teal-600 text-white hover:bg-teal-700" : "chip-3d text-text"
              }`}
            >
              {d.clase === "Resultado del técnico" ? `Resultado · ${d.archivo}` : d.archivo}
            </button>
          ))}
        </div>
      )}

      {s.relacionadas.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold text-text-muted">Misma oportunidad</p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {s.relacionadas.map((r) => (
              <li key={r.id} className="text-xs text-text">
                <span className="tabular-nums text-text-muted">{fmt(r.fecha)}</span> · {comoFrase(r.tipo)} · {etiquetaEstado(r)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="text-xs">
        <summary className="cursor-pointer font-semibold text-text-muted">Pasos en RPS</summary>
        <ol className="mt-1.5 flex flex-col gap-0.5">
          {s.pasos.map((p, i) => (
            <li key={i} className="text-text">
              <span className="tabular-nums text-text-muted">{fmt(p.fecha)}</span> · {p.texto}
              {p.quien && <> · {p.quien}</>}
              {p.abierto && <span className="text-text-muted"> · pendiente</span>}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}

function Fila({
  s,
  abierta,
  onAlternar,
  onAbrir,
}: {
  s: Solicitud;
  abierta: boolean;
  onAlternar: () => void;
  onAbrir: (documentos: DocumentoAbrible[], indice: number) => void;
}) {
  const pide = enUnaLinea(s.comentario) || s.descripcion || comoFrase(s.tipo);
  return (
    <FilaDesplegable
      columnas={COLUMNAS}
      abierta={abierta}
      onAlternar={onAlternar}
      etiqueta={`la solicitud de ${s.comercial}: ${pide.slice(0, 60)}`}
      idDetalle={`solicitud-${s.id}`}
      tarjeta
      realce
      celdas={
        <>
          <span className="pointer-events-none truncate text-xs tabular-nums">
            {s.presupuesto ? (
              <span className="font-semibold text-text">{s.presupuesto}</span>
            ) : s.oportunidad ? (
              <span className="text-text-muted">Op. {s.oportunidad}</span>
            ) : (
              <span className="text-text-muted">—</span>
            )}
          </span>
          <span className="pointer-events-none min-w-0 truncate text-[13px] font-medium text-text">{pide}</span>
          <span className="pointer-events-none min-w-0 truncate text-xs text-text-muted">{comoFrase(s.tipo)}</span>
          <span className="pointer-events-none min-w-0 truncate text-xs text-text">{s.comercial}</span>
          <span className="pointer-events-none flex min-w-0 items-baseline gap-1.5 text-xs">
            <span className={`min-w-0 truncate ${s.tecnico ? "text-text" : "text-text-muted"}`}>{s.tecnico ?? "—"}</span>
            {s.avisoPendiente && (
              <span className="shrink-0 text-[11px] font-semibold text-amber-700 dark:text-amber-300">Sin leer</span>
            )}
          </span>
          <span className="pointer-events-none text-right text-xs tabular-nums text-text-muted">{fmt(s.fecha)}</span>
        </>
      }
      detalle={<Detalle s={s} onAbrir={onAbrir} />}
    />
  );
}

export function SolicitudesView({
  seccion,
  onSinCoger,
}: {
  seccion: SeccionId;
  /** Para el contador de la pestaña. */
  onSinCoger: (n: number) => void;
}) {
  const [filas, setFilas] = useState<Solicitud[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [apartado, setApartado] = useState<EstadoSolicitud>("sin_coger");
  const [busqueda, setBusqueda] = useState("");
  const [tecnico, setTecnico] = useState<string | null>(null);
  const [cuantas, setCuantas] = useState(POR_TANDA);
  // Una abierta a la vez, por id: el refresco de cada minuto no la cierra.
  const { abierto, alternar } = useAcordeon();
  // El visor vive aquí y con su propia copia de los documentos: si viviera en
  // la fila, el refresco o plegarla lo cerraría a mitad de lectura.
  const [visor, setVisor] = useState<{ documentos: DocumentoAbrible[]; indice: number } | null>(null);

  useEffect(() => {
    let vivo = true;
    const pedir = () => {
      fetch(`/api/solicitudes?seccion=${seccion}`, { cache: "no-store" })
        .then((r) => {
          if (!r.ok) throw new Error();
          return r.json() as Promise<{ solicitudes: Solicitud[] }>;
        })
        .then((d) => {
          if (!vivo) return;
          setFilas(d.solicitudes);
          setError(null);
          onSinCoger(sinCoger(d.solicitudes));
        })
        .catch(() => {
          if (vivo) setError("No se pudieron cargar las solicitudes. Prueba otra vez en un momento.");
        });
    };
    pedir();
    const id = setInterval(pedir, REFRESCO_MS);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [seccion, onSinCoger]);

  const tecnicos = useMemo(
    () => [...new Set((filas ?? []).map((s) => s.tecnico).filter((t): t is string => Boolean(t)))].sort((a, b) => a.localeCompare(b, "es")),
    [filas],
  );
  // El buscador y el técnico valen para los tres apartados: el número de cada uno
  // dice cuántas encajan.
  const filtradas = useMemo(
    () => (filas ?? []).filter((s) => (!tecnico || s.tecnico === tecnico) && encaja(s, busqueda)),
    [filas, tecnico, busqueda],
  );
  const delApartado = filtradas.filter((s) => s.estado === apartado);
  const visibles = delApartado.slice(0, cuantas);
  const filtrando = Boolean(busqueda.trim() || tecnico);

  return (
    <section className="w-full space-y-3">
      {/* Una barra como la de las demás pestañas. El título queda para los
          lectores de pantalla; «solo lectura» sigue a la vista porque informa:
          aquí no se coge ni se contesta. */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="sr-only">Solicitudes de los comerciales</h1>
        <div className="tira-3d glass-chip inline-flex rounded-lg p-1" role="group" aria-label="Qué solicitudes ver">
          {APARTADOS.map(([id, texto]) => (
            <button
              key={id}
              type="button"
              aria-pressed={apartado === id}
              onClick={() => {
                setApartado(id);
                setCuantas(POR_TANDA);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${apartado === id ? "pestana-activa" : ""}`}
            >
              {texto}
              <span className="ml-1.5 font-normal tabular-nums">{filtradas.filter((s) => s.estado === id).length}</span>
            </button>
          ))}
        </div>
        <label className="relative min-w-56 flex-1 sm:max-w-md">
          <span className="sr-only">Buscar solicitudes</span>
          <svg
            viewBox="0 0 24 24"
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-muted"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" strokeLinecap="round" />
          </svg>
          <input
            autoComplete="off"
            value={busqueda}
            onChange={(e) => {
              setBusqueda(e.target.value);
              setCuantas(POR_TANDA);
            }}
            placeholder="Cliente, obra, presupuesto, comercial…"
            className="campo-hundido w-full rounded-lg py-1.5 pl-8 pr-7 text-xs text-text outline-none placeholder:text-text-muted"
          />
          {busqueda && (
            <button
              type="button"
              aria-label="Vaciar la búsqueda de solicitudes"
              onClick={() => setBusqueda("")}
              className="absolute right-1.5 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded text-text-muted hover:bg-[var(--glass-highlight)] hover:text-text"
            >
              ✕
            </button>
          )}
        </label>
        <div className="flex items-center gap-2">
          <span id="solicitudes-rotulo-tecnico" className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-text-muted">
            Técnico
          </span>
          <Select
            ariaLabelledBy="solicitudes-rotulo-tecnico"
            value={tecnico}
            onChange={(v) => {
              setTecnico(v);
              setCuantas(POR_TANDA);
            }}
            placeholder="Todos"
            etiquetaVaciar="Todos los técnicos"
            acentuarActivo
            options={[...new Set([...tecnicos, ...(tecnico ? [tecnico] : [])])].map((t) => ({ value: t, label: t }))}
          />
        </div>
        <span className="ml-auto hidden text-[11px] text-text-muted sm:inline">Solo lectura · se coge y se contesta en RPS</span>
      </header>
      {error && <p role="alert" className="rounded-2xl bg-red-500/10 px-4 py-3 text-sm text-text">{error}</p>}
      {!filas && !error && <CargandoFilas etiqueta="Cargando las solicitudes" filas={6} />}
      {filas && visibles.length === 0 && (
        <div className="tarjeta-rectificado grid min-h-40 place-items-center px-6 text-center">
          <p className="text-sm font-semibold text-text">{filtrando ? "Ninguna encaja con la búsqueda" : "No hay solicitudes aquí"}</p>
        </div>
      )}
      {visibles.length > 0 && (
        <BloqueLista
          columnas={COLUMNAS}
          sinCaja
          cabecera={
            <>
              <span /><span>Referencia</span><span>Qué pide</span><span>Tipo</span><span>Comercial</span><span>Técnico</span>
              <span className="text-right">Fecha</span>
            </>
          }
        >
          {visibles.map((s) => (
            <Fila
              key={s.id}
              s={s}
              abierta={abierto === s.id}
              onAlternar={() => alternar(s.id)}
              onAbrir={(documentos, indice) => setVisor({ documentos, indice })}
            />
          ))}
        </BloqueLista>
      )}
      {delApartado.length > visibles.length && (
        <div className="flex justify-center">
          <button type="button" onClick={() => setCuantas((n) => n + POR_TANDA)} className="chip-3d px-4 py-2 text-xs font-semibold text-text">
            Ver más ({delApartado.length - visibles.length} más)
          </button>
        </div>
      )}
      {visor && (
        <VisorDocumento
          documentos={visor.documentos}
          indice={visor.indice}
          onIr={(indice) => setVisor((v) => (v ? { ...v, indice } : v))}
          onCerrar={() => setVisor(null)}
        />
      )}
    </section>
  );
}
