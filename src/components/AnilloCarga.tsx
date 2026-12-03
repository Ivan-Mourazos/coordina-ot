"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { arcosDelAnillo, type CargaAnillo, type TramoCarga } from "@/lib/equipo";
import { DatoResumen, DatosResumen, RETARDO_RESUMEN_MS, ResumenFila } from "./ResumenFila";

// ─── El anillo de carga alrededor del avatar ─────────────────────────────────
// Sustituye a la barra de un bloque por pedido (Iván, 02/12/2026; comité Codex
// + Gemini y maquetas en el mismo día). Por fuera, sus pedidos por fase; por
// dentro, lo que le toca revisar. Sin marcas de «tarde»: eso lo dice su panel.
//
// Lo que LE TOCA revisar y lo SUYO que espera revisión compartían el violeta y
// no se distinguían (Iván, mismo día). Lo suyo esperando va por fuera y
// desvaído —está en manos de otro, parado para él—; lo que revisa, por dentro
// y en violeta lleno.
//
// Al pasar el ratón SOLO INFORMA: el tramo señalado se ensancha y, debajo de
// la tarjeta, la misma tarjeta de resumen que sale al pasar por un pedido de
// tu panel (`ResumenFila`, misma espera) dice cuántos hay de cada color. Antes
// era el globo de los botones (`Pista`) y no casaba (Iván, 03/12/2026). Para ver cuáles,
// el clic de la tarjeta abre su panel, que ya lo enseña todo (Iván: «yo lo
// simplificaría más, piensa que ya hay un panel que enseña todo»).

const TAM = 60;
const C = TAM / 2;
/** Anillo de fuera: sus pedidos. */
const R_FUERA = 25;
const G_FUERA = 4.5;
/** Anillo de dentro: lo que revisa. Más fino, es trabajo de otros. */
const R_DENTRO = 17.5;
const G_DENTRO = 3;
/** Cuánto engorda el tramo señalado. */
const EXTRA = 2;
/** Grados que añade cada remate redondo, que el arco dibuja de más. */
const remate = (r: number, grosor: number) => ((grosor / 2 / r) * 180) / Math.PI;

function punto(r: number, grados: number): string {
  const a = ((grados - 90) * Math.PI) / 180;
  return `${(C + r * Math.cos(a)).toFixed(2)} ${(C + r * Math.sin(a)).toFixed(2)}`;
}

/** El trazo de un arco. Los remates redondos sobresalen: se recorta lo que
 *  añaden para que el hueco entre tramos se vea del tamaño pedido. */
function arco(r: number, grosor: number, desde: number, hasta: number): string {
  const sobra = remate(r, grosor);
  let a = desde + sobra;
  let b = hasta - sobra;
  if (b <= a) a = b = (desde + hasta) / 2; // tan corto que se queda en un punto redondo
  return `M ${punto(r, a)} A ${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${punto(r, b)}`;
}

export function AnilloCarga({
  carga,
  centro,
  resumen,
  titulo,
}: {
  /** Encima de la tarjeta de resumen: de quién es. */
  titulo: string;
  carga: CargaAnillo;
  /** El avatar, en el hueco del centro. */
  centro: ReactNode;
  /** El reparto en texto, para el lector de pantalla. */
  resumen: string;
}) {
  const [activo, setActivo] = useState<string | null>(null);
  const [ancla, setAncla] = useState<DOMRect | null>(null);
  const espera = useRef<number | undefined>(undefined);
  const cerrar = () => {
    window.clearTimeout(espera.current);
    setAncla(null);
    setActivo(null);
  };
  useEffect(() => () => window.clearTimeout(espera.current), []);
  const { propios, revisar } = carga;

  const arcosFuera = arcosDelAnillo(
    propios.map((t) => t.n),
    { hueco: 14, minimo: 14 },
  );
  // Por dentro, una pieza por revisión mientras se puedan contar de un
  // vistazo; con muchas, una sola.
  const piezasDentro = revisar && revisar.n <= 8 ? revisar.n : revisar ? 1 : 0;
  const arcosDentro = arcosDelAnillo(Array(piezasDentro).fill(1), { hueco: 22, minimo: 0 });

  const opaco = (id: string) => (activo === null || activo === id ? 1 : 0.35);
  const grosor = (id: string, base: number) => (activo === id ? base + EXTRA : base);
  const senalar = (id: string) => ({
    onPointerEnter: () => setActivo(id),
  });

  const tinta = (t: TramoCarga) =>
    t.id === "esperandoRevision" ? `color-mix(in srgb, ${t.color} 40%, transparent)` : t.color;

  const filas: TramoCarga[] = [...(revisar ? [revisar] : []), ...propios];

  return (
    <>
      <span
        className="relative grid shrink-0 place-items-center"
        style={{ width: TAM, height: TAM }}
        onPointerEnter={(e) => {
          if (e.pointerType !== "mouse") return;
          // Cuelga de la TARJETA entera, como la de un pedido cuelga de su fila.
          const tarjeta = e.currentTarget.closest("button") ?? e.currentTarget;
          window.clearTimeout(espera.current);
          espera.current = window.setTimeout(() => setAncla(tarjeta.getBoundingClientRect()), RETARDO_RESUMEN_MS);
        }}
        onPointerLeave={cerrar}
        onPointerDown={cerrar}
      >
        <svg
          viewBox={`0 0 ${TAM} ${TAM}`}
          width={TAM}
          height={TAM}
          className="absolute inset-0 overflow-visible"
          aria-hidden="true"
        >
          {/* Carriles: el anillo se ve aunque esté vacío. */}
          <circle cx={C} cy={C} r={R_FUERA} fill="none" stroke="var(--hero-relleno, var(--glass-highlight))" strokeWidth={G_FUERA} />
          {revisar && (
            <circle cx={C} cy={C} r={R_DENTRO} fill="none" stroke="var(--hero-relleno, var(--glass-highlight))" strokeWidth={G_DENTRO} />
          )}

          {propios.map((t, i) => {
            const { desde, hasta } = arcosFuera[i];
            const vuelta = hasta - desde >= 360;
            const g = grosor(t.id, G_FUERA);
            return (
              <g key={t.id} style={{ opacity: opaco(t.id) }} className="transition-opacity duration-100">
                {vuelta ? (
                  <circle cx={C} cy={C} r={R_FUERA} fill="none" stroke={tinta(t)} strokeWidth={g} />
                ) : (
                  <path d={arco(R_FUERA, g, desde, hasta)} fill="none" stroke={tinta(t)} strokeWidth={g} strokeLinecap="round" />
                )}
              </g>
            );
          })}

          {revisar && (
            <g style={{ opacity: opaco("revisar") }} className="transition-opacity duration-100">
              {arcosDentro.map(({ desde, hasta }, i) => {
                const g = grosor("revisar", G_DENTRO);
                const color = revisar.color;
                return hasta - desde >= 360 ? (
                  <circle key={i} cx={C} cy={C} r={R_DENTRO} fill="none" stroke={color} strokeWidth={g} />
                ) : (
                  <path key={i} d={arco(R_DENTRO, g, desde, hasta)} fill="none" stroke={color} strokeWidth={g} strokeLinecap="round" />
                );
              })}
            </g>
          )}

          {/* Zonas de puntería, más anchas que el trazo e invisibles: un
              tramo de 4 px se señala mal con el ratón. */}
          {propios.map((t, i) => (
            <path
              key={`z-${t.id}`}
              d={
                arcosFuera[i].hasta - arcosFuera[i].desde >= 360
                  ? `M ${C} ${C - R_FUERA} A ${R_FUERA} ${R_FUERA} 0 1 1 ${C - 0.01} ${C - R_FUERA}`
                  : arco(R_FUERA, 0, arcosFuera[i].desde, arcosFuera[i].hasta)
              }
              fill="none"
              stroke="transparent"
              strokeWidth={9}
              pointerEvents="stroke"
              {...senalar(t.id)}
            />
          ))}
          {revisar && (
            <circle
              cx={C}
              cy={C}
              r={R_DENTRO}
              fill="none"
              stroke="transparent"
              strokeWidth={6}
              pointerEvents="stroke"
              {...senalar("revisar")}
            />
          )}
        </svg>
        {centro}
        <span className="sr-only">{resumen}</span>
      </span>
      <ResumenFila ancla={ancla} onCerrado={cerrar}>
        <DatosResumen titulo={titulo}>
          {filas.map((t) => (
            <DatoResumen key={t.id} etiqueta={t.label}>
              <span
                className={`inline-flex items-center gap-1.5 ${activo === null || activo === t.id ? "" : "opacity-50"} ${activo === t.id ? "font-semibold" : ""}`}
              >
                <span className="size-2 shrink-0 rounded-full" style={{ background: tinta(t) }} aria-hidden="true" />
                {t.n} {t.n === 1 ? "pedido" : "pedidos"}
              </span>
            </DatoResumen>
          ))}
        </DatosResumen>
      </ResumenFila>
    </>
  );
}
