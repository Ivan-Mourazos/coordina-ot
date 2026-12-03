// ─── «Ha cambiado algo en el tablero» ────────────────────────────────────────
// El tablero entero se pide cada 30 s, y eso es demasiado lento para una cosa:
// que dos personas cojan el mismo pedido. Jaime lo coge, tú lo sigues viendo
// libre medio minuto, y en ese rato le das a fichar.
//
// Esto es un número que sube con cada guardado del tablero o del fichaje. Los
// navegadores lo preguntan cada pocos segundos (GET /api/tablero/cambios, que
// no toca RPS ni la BD) y solo cuando cambia piden el tablero entero.
//
// En memoria, sin BD: CoordinaOT corre en UN solo proceso (pm2 en modo fork,
// ver ecosystem.config.cjs). Al reiniciar empieza otra serie (`arranque`), y el
// navegador, que solo compara si es distinto, refresca una vez y sigue.
//
// En `globalThis` y no en una variable del módulo: Next puede cargar este
// fichero más de una vez (una por ruta que lo importa, y en desarrollo con cada
// recarga), y cada copia tendría su propio contador.

interface Contador {
  arranque: string;
  n: number;
}

const g = globalThis as typeof globalThis & { __coordinaCambiosTablero?: Contador };

function contador(): Contador {
  g.__coordinaCambiosTablero ??= { arranque: Date.now().toString(36), n: 0 };
  return g.__coordinaCambiosTablero;
}

/** Algo que se ve en el tablero de los demás acaba de guardarse. */
export function marcarCambioTablero(): void {
  contador().n += 1;
}

/** Opaco: el navegador solo mira si es distinto del último que vio. */
export function versionCambiosTablero(): string {
  const c = contador();
  return `${c.arranque}.${c.n}`;
}
