"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  correoReenviable, cuando, impresosAntes, resumenEnvios, textoReenvio, type LineaEnvio, type VistaPlanteamiento,
} from "@/lib/planteamiento-textos";
import { AJUSTES_DE_SERIE, claveTrabajo, seleccionDeSerie, trabajosDe, type AjustesImpresion } from "@/lib/planteamiento";
import { abrirParaImprimir } from "@/lib/imprimir-pdf";
import { TITULO_BLOQUE } from "./MarcoFicha";
import { useSoloLectura } from "./SoloLectura";
import { ConfirmDialog } from "./ConfirmDialog";
import { RepartoImpresion, hayReparto, urlsAMano } from "./RepartoImpresion";

const BOTON = "chip-3d px-2.5 py-1 text-xs font-semibold text-text disabled:opacity-50";
const PUNTO = {
  ok: "bg-[var(--fase-planteando-texto)]",
  aviso: "bg-[var(--fase-parado-texto)]",
  fallo: "bg-error",
};
// Como en la maqueta aprobada: lo que hay que mirar, también en el texto.
const TEXTO = {
  ok: "",
  aviso: "text-[var(--fase-parado-texto)]",
  fallo: "text-error",
};

function EstadoEnvio({ linea, fecha }: { linea: LineaEnvio; fecha?: string }) {
  return (
    <li className="flex items-baseline gap-2" title={linea.title || undefined}>
      <span aria-hidden="true" className={`size-1.5 shrink-0 self-start mt-1.5 rounded-full ${PUNTO[linea.tono]}`} />
      <span>
        {fecha && <span className="text-text-muted">{cuando(fecha, " ")} · </span>}
        <span className={TEXTO[linea.tono]}>{linea.texto}</span>
        {linea.detalle && <span className="text-text-muted"> · {linea.detalle}</span>}
      </span>
    </li>
  );
}

function Apartado({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl bg-[var(--recuadro)] p-3">
      <h4 className="mb-1 text-[11px] font-semibold text-text-muted">{titulo}</h4>
      {children}
    </section>
  );
}

type TipoEnvio = "imprimir" | "correo";
type VistaEnvios = Pick<VistaPlanteamiento, "modo" | "puedeOt" | "impresiones" | "correo">;

export function PlanteamientoPedido({ pedido, miId }: { pedido: string; miId: string | null }) {
  const soloLectura = useSoloLectura();
  const [datos, setDatos] = useState<VistaPlanteamiento | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [porConfirmar, setPorConfirmar] = useState<TipoEnvio | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [cuadro, setCuadro] = useState<TipoEnvio | null>(null);
  const [imprimir, setImprimir] = useState<string[]>([]);
  const [ajustes, setAjustes] = useState<AjustesImpresion>(AJUSTES_DE_SERIE);
  const peticion = useRef<AbortController | null>(null);
  const ficha = useRef<string | null>(null);

  const cargar = useCallback((soloEnvios: boolean, sondeo = false) => {
    if (ficha.current !== pedido || (sondeo && peticion.current)) return;
    peticion.current?.abort();
    const actual = new AbortController();
    peticion.current = actual;
    const params = new URLSearchParams({ pedido, [soloEnvios ? "soloEnvios" : "historial"]: "1" });
    return fetch(`/api/planteamiento?${params}`, { cache: "no-store", signal: actual.signal })
      .then(async (r) => {
        if (!r.ok) return;
        if (soloEnvios) {
          const d: VistaEnvios = await r.json();
          if (actual.signal.aborted) return;
          setDatos((antes) => antes && { ...antes, ...d });
          setPorConfirmar(null);
          return d;
        } else {
          const d: VistaPlanteamiento = await r.json();
          if (actual.signal.aborted) return;
          setDatos(d);
          return d;
        }
      })
      // Un sondeo fallido conserva lo que ya se sabía y se reintenta.
      .catch(() => {})
      .finally(() => {
        if (peticion.current === actual) peticion.current = null;
      });
  }, [pedido]);

  useEffect(() => {
    ficha.current = pedido;
    void cargar(false);
    return () => {
      ficha.current = null;
      peticion.current?.abort();
      peticion.current = null;
    };
  }, [cargar, pedido]);

  const pendienteImpresion = porConfirmar === "imprimir" || !!datos?.impresiones.some((f) => f.estado === "pendiente");
  const pendienteCorreo = porConfirmar === "correo" || !!datos?.correo?.envios.some((f) => f.estado === "pendiente");
  const hayPendientes = pendienteImpresion || pendienteCorreo;
  useEffect(() => {
    if (!hayPendientes) return;
    const reloj = setInterval(() => { void cargar(true, true); }, 5_000);
    return () => clearInterval(reloj);
  }, [cargar, hayPendientes]);

  if (!datos) return null;
  const correo = datos.correo;
  const puedeActuar = !!miId && !soloLectura;
  const mostrarReimprimir = puedeActuar && datos.ficheros.length > 0;
  const puedeReimprimir = mostrarReimprimir && datos.modo !== "off";
  const ultimoCorreo = correo?.envios.find(correoReenviable);
  const puedeReenviar = puedeActuar && !!ultimoCorreo && correo?.modo !== "off";
  const mostrarReenviar = puedeReenviar || (puedeActuar && pendienteCorreo);
  const resumen = resumenEnvios(datos);
  const sinEnvio = !resumen.fecha;
  const aviso = datos.aviso ?? resumen.anteriores.find((a) => a.linea.detalle)?.linea.detalle;
  if (sinEnvio && (!puedeActuar || (!mostrarReimprimir && !aviso))) return null;

  const seImprimen = datos.ficheros.filter((f) => imprimir.includes(f.nombre));
  const puedeOt = datos.puedeOt ?? false;
  const manuales = [
    ...urlsAMano(pedido, seImprimen, puedeOt, ajustes),
    ...seImprimen.filter((f) => !f.todoA4 && !f.tamanos?.length).map((f) =>
      `/api/planteamiento/fichero?${new URLSearchParams({ pedido, nombre: f.nombre })}`),
  ];
  const hayAutomaticas = seImprimen.some((f) => {
    if (!f.tamanos?.length) return f.todoA4;
    return trabajosDe(f.tamanos, ajustes.paginas[f.nombre] ?? seleccionDeSerie(f.tamanos)).some((t) =>
      (t.impresora !== "ot" || puedeOt) && !ajustes.aMano.includes(claveTrabajo(f.nombre, t.impresora)));
  });
  const hayQueImprimir = hayAutomaticas || manuales.length > 0;
  const impresos = cuadro === "imprimir" ? impresosAntes(datos) : null;
  const ultimaImpresionEnviada = impresos && datos.impresiones.find((f) => f.fichero && impresos.get(f.fichero) === f);
  const lineaImpresion: LineaEnvio | null = datos.aviso && puedeActuar
    ? resumen.impresion
      ? { ...resumen.impresion, tono: resumen.impresion.tono === "fallo" ? "fallo" : "aviso",
          detalle: [resumen.impresion.detalle, datos.aviso].filter(Boolean).join(" · ") }
      : { tono: "aviso", texto: datos.aviso }
    : resumen.impresion;
  const abrirImprimir = () => {
    setImprimir(datos.ficheros.map((f) => f.nombre));
    setAjustes(AJUSTES_DE_SERIE);
    setCuadro("imprimir");
  };

  const abrirCorreo = async () => {
    setEnviando(true);
    setMensaje(null);
    const actual = await cargar(true);
    if (ficha.current !== pedido) return;
    setEnviando(false);
    if (!actual?.correo) setMensaje("No se pudieron consultar los destinatarios del reenvío.");
    else if (actual.correo.modo === "off") setMensaje("El correo está apagado.");
    else if (actual.correo.envios.some((f) => f.estado === "pendiente")) setMensaje("Ya hay un correo de este pedido en cola.");
    else if (actual.correo.envios.some(correoReenviable)) setCuadro("correo");
  };

  const enviar = async (tipo: TipoEnvio) => {
    const esImpresion = tipo === "imprimir";
    if (enviando || (esImpresion ? !puedeReimprimir || pendienteImpresion || !hayQueImprimir : !puedeReenviar || pendienteCorreo)) return;
    setCuadro(null);
    setEnviando(true);
    setMensaje(null);
    try {
      // El navegador necesita el clic para abrir los PDF que van a mano.
      if (esImpresion) for (const url of manuales) abrirParaImprimir(url);
      const r = await fetch(`/api/planteamiento/${esImpresion ? "reimprimir" : "reenviar"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pedido, operarioId: miId, ...(esImpresion ? { imprimirSolo: imprimir, impresion: ajustes } : {}) }),
      });
      const respuesta: { error?: string; encolados?: number; encolado?: boolean; aviso?: string | null } = await r.json();
      if (ficha.current !== pedido) return;
      const encolado = (respuesta.encolados ?? 0) > 0 || respuesta.encolado === true;
      if (encolado || r.status === 409) setPorConfirmar(tipo);
      const resultado = esImpresion
        ? encolado ? "Enviado a la cola de impresión." : manuales.length ? "Impresión manual solicitada." : "No se ha encolado ninguna impresión."
        : encolado ? "Correo en cola para reenviar." : "No se ha encolado el correo.";
      setMensaje(r.ok ? [resultado, respuesta.aviso].filter(Boolean).join(" ") : (respuesta.error ?? "No se ha podido completar el envío."));
      await cargar(true);
    } catch {
      if (ficha.current === pedido) {
        setMensaje(esImpresion ? "No se pudo confirmar la reimpresión." : "No se pudo confirmar el reenvío.");
        await cargar(true);
      }
    } finally {
      if (ficha.current === pedido) setEnviando(false);
    }
  };

  return (
    <section className="mb-4" aria-label="Planteamiento enviado a Producción">
      {resumen.fecha ? (
        <>
          <h3 className="mb-1.5 text-[11px] font-semibold">
            <span className={TITULO_BLOQUE}>Planteamiento enviado a Producción</span>
            <span className="text-text-muted"> · {cuando(resumen.fecha, " ")}</span>
          </h3>
          <ul className="flex flex-col gap-1 text-xs text-text">
            {lineaImpresion && <EstadoEnvio linea={lineaImpresion} />}
            {resumen.correo && <EstadoEnvio linea={resumen.correo} />}
          </ul>
        </>
      ) : (
        datos.ficheros.length > 0 && <p className="text-xs text-text-muted">Aún no se ha enviado desde Coordina</p>
      )}
      {sinEnvio && aviso && <p className="mt-1 text-xs text-text-muted">{aviso}</p>}
      {resumen.anteriores.length > 0 && resumen.fecha && (
        <details className="mt-1.5 text-[11px]">
          <summary className="w-fit cursor-pointer text-text-muted">Ver {resumen.anteriores.length} anteriores</summary>
          <ul className="mt-1 flex flex-col gap-1 text-text">
            {resumen.anteriores.map(({ clave, fecha, linea }) => <EstadoEnvio key={clave} linea={linea} fecha={fecha} />)}
          </ul>
        </details>
      )}
      {(mostrarReimprimir || mostrarReenviar) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {mostrarReimprimir && (
            <button type="button" onClick={abrirImprimir} disabled={!puedeReimprimir || enviando || pendienteImpresion} className={BOTON}>
              Reimprimir…
            </button>
          )}
          {mostrarReenviar && (
            <button type="button" onClick={() => void abrirCorreo()} disabled={!puedeReenviar || enviando || pendienteCorreo} className={BOTON}>
              Reenviar correo…
            </button>
          )}
        </div>
      )}
      <p role="status" className={mensaje ? "mt-1 text-xs text-text-muted" : "sr-only"}>{mensaje}</p>

      <ConfirmDialog
        abierto={cuadro === "imprimir"}
        titulo={`Reimprimir el planteamiento de ${pedido}`}
        ancho
        textoConfirmar="Imprimir"
        confirmarDesactivado={!puedeReimprimir || enviando || pendienteImpresion || !hayQueImprimir}
        onConfirmar={() => void enviar("imprimir")}
        onCancelar={() => setCuadro(null)}
        mensaje={
          <div className="mt-2 flex flex-col gap-2.5 text-xs">
            <Apartado titulo="Impresión">
              {ultimaImpresionEnviada && (
                <p className="mb-2 text-text-muted">Ya se imprimió antes el {cuando(ultimaImpresionEnviada.enviadoAt ?? ultimaImpresionEnviada.creadoAt)}.</p>
              )}
              <p className="text-text-muted">Qué PDF se imprimen</p>
              {datos.ficheros.map((f) => (
                <label key={f.nombre} className="flex items-start gap-2 py-0.5 text-text">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 shrink-0 accent-brand-500"
                    checked={imprimir.includes(f.nombre)}
                    onChange={(e) => setImprimir((l) => (e.target.checked ? [...l, f.nombre] : l.filter((n) => n !== f.nombre)))}
                  />
                  <span className="break-all">
                    {f.nombre} <span className="text-text-muted">· {f.paginas} {f.paginas === 1 ? "pág." : "págs."}</span>
                  </span>
                </label>
              ))}
              {hayReparto(seImprimen) && (
                <RepartoImpresion pedido={pedido} ficheros={seImprimen} modo={datos.modo} puedeOt={puedeOt} ajustes={ajustes} onCambiar={setAjustes} />
              )}
              {pendienteImpresion ? <p className="mt-2 text-text-muted">Ya hay una impresión en cola.</p>
                : !hayQueImprimir && <p className="mt-2 text-text-muted">{imprimir.length ? "Marca al menos una página." : "Marca al menos un PDF."}</p>}
            </Apartado>
          </div>
        }
      />
      <ConfirmDialog
        abierto={cuadro === "correo"}
        titulo={`¿Reenviar el correo de ${pedido}?`}
        textoConfirmar="Reenviar"
        confirmarDesactivado={enviando || pendienteCorreo || !puedeReenviar}
        onConfirmar={() => void enviar("correo")}
        onCancelar={() => setCuadro(null)}
        mensaje={correo && ultimoCorreo ? textoReenvio(ultimoCorreo, correo.modo, correo.para) : ""}
      />
    </section>
  );
}
