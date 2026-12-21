import { NextResponse } from "next/server";
import { atribuirIncidencias, calcularMetricasEquipo, finalizadasCoordina, unirPases, type Agrupar, type RespuestaMetricasEquipo, type TecnicoEquipo } from "@/lib/metricas-equipo";
import { OPERARIOS } from "@/lib/mock";
import { leerFichajesEquipo, leerIncidenciasEquipo, leerPasesRpsEquipo } from "@/lib/server/metricas-equipo-fuentes";
import { leerMovimientosMetricas } from "@/lib/server/estado-db";
import { codigoRpsDe, operariosDeSeccion } from "@/lib/server/operarios";
import { exigir, loginActivo, soloConSesion } from "@/lib/server/sesion";
import { puedeVerMetricasEquipo } from "@/lib/personas";
import { hoyISO } from "@/lib/types";

// ─── /api/metricas-equipo ────────────────────────────────────────────────────
// Solo supervisores: compara a cada técnico con sus compañeros. Ver
// docs/superpowers/specs/2026-12-17-metricas-equipo-design.md.

export const dynamic = "force-dynamic";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** Ángel supervisa y no plantea: sus tiempos casi a cero no dicen nada. */
const NO_PLANTEAN = new Set(["angel"]);
const EX_TECNICOS_OT = [{ empleado: "181", nombre: "Lucía" }, { empleado: "153", nombre: "Banesa" }];

function fechaValida(fecha: string): boolean {
  if (!FECHA.test(fecha) || fecha.startsWith("0000-")) return false;
  const dia = new Date(`${fecha}T00:00:00Z`);
  return Number.isFinite(dia.getTime()) && dia.toISOString().slice(0, 10) === fecha;
}

export async function GET(req: Request) {
  if (loginActivo()) {
    const yo = exigir(req, "supervisor");
    if (yo instanceof NextResponse) return yo;
    // Supervisor no basta: solo Ángel e Iván (21/12/2026).
    if (!puedeVerMetricasEquipo(yo)) return NextResponse.json({ error: "No tienes acceso" }, { status: 403 });
  } else {
    const corte = soloConSesion(req);
    if (corte) return corte;
  }

  const q = new URL(req.url).searchParams;
  const hoy = hoyISO();
  const desde = q.get("desde") ?? `${hoy.slice(0, 7)}-01`;
  const hasta = q.get("hasta") ?? hoy;
  if (!fechaValida(desde) || !fechaValida(hasta) || desde > hasta)
    return NextResponse.json({ error: "Periodo no válido" }, { status: 400 });
  const pedida = q.get("agrupar");
  const agrupar: Agrupar = pedida === "semana" || pedida === "mes" ? pedida : "dia";
  const periodo = { desde, hasta };

  const tecnicos: TecnicoEquipo[] = [];
  for (const operarioId of operariosDeSeccion("ot")) {
    const empleado = codigoRpsDe(operarioId);
    if (!empleado || NO_PLANTEAN.has(operarioId)) continue;
    const nombre = OPERARIOS.find((o) => o.id === operarioId)?.nombre.split(" ")[0] ?? operarioId;
    tecnicos.push({ empleado, operarioId, nombre, activo: true });
  }
  for (const t of EX_TECNICOS_OT) tecnicos.push({ ...t, operarioId: null, activo: false });
  const codigos = tecnicos.map((t) => t.empleado);

  try {
    const [fichajes, pasesRps, incidenciasRps] = await Promise.all([
      leerFichajesEquipo(periodo, codigos),
      leerPasesRpsEquipo(periodo),
      leerIncidenciasEquipo(periodo),
    ]);
    // Una aprobación posterior al periodo también invalida el cierre de RPS.
    const historico = leerMovimientosMetricas(undefined, undefined, "ot");
    const coordina = finalizadasCoordina(historico, periodo, codigoRpsDe);
    const metricas = calcularMetricasEquipo({
      fichajes,
      pases: unirPases(coordina.pases, pasesRps, coordina.conRegistro),
      incidencias: atribuirIncidencias(incidenciasRps, coordina.autores, coordina.aprobaciones, codigoRpsDe),
      tecnicos: codigos,
      periodo,
      agrupar,
    });
    const cuerpo: RespuestaMetricasEquipo = { metricas, tecnicos };
    return NextResponse.json(cuerpo, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[metricas-equipo] RPS no contesta:", (e as Error).message);
    return NextResponse.json({ error: "RPS no contesta ahora mismo" }, { status: 503 });
  }
}
