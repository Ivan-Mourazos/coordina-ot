#!/usr/bin/env bash
# Actualiza CoordinaOT en el servidor sin dejar la web caída mientras compila.
#
#   cd /webs/coordina-ot && bash scripts/desplegar.sh
#
# Antes se compilaba encima de .next, la carpeta desde la que sirve la web, y
# la web estaba rota todo el build. Ahora hay dos carpetas, .next-a y .next-b:
# se compila en la que está libre con la web en pie, y solo al final se apunta
# .next-activa a la nueva y se reinicia (unos segundos). Si el build falla, no
# se toca nada y sigue la versión de antes.
#
# Volver a la versión anterior (sigue compilada en la otra carpeta):
#   echo .next-a > .next-activa && pm2 restart coordina-ot   (o .next-b)
# Todo va entre llaves: bash lee el bloque entero antes de empezar. Sin ellas lee el fichero
# a medida que avanza, y el git pull de abajo lo cambia a mitad de camino (25/11/2026).
{
set -euo pipefail
cd "$(dirname "$0")/.."

APP=coordina-ot
SALUD=http://localhost:4300/api/health
t0=$SECONDS
# Una línea por paso, con lo que tarda. La salida completa va a $registro y solo se enseña
# si algo falla. Colores solo si la salida es una pantalla.
registro=/tmp/desplegar-$APP.log
: > "$registro"
pantalla=; c_ok=; c_mal=; c_gris=; c_fin=
if [ -t 1 ]; then pantalla=1; c_ok=$'\e[1;32m'; c_mal=$'\e[1;31m'; c_gris=$'\e[2m'; c_fin=$'\e[0m'; fi
mal() { echo "${c_mal}!! $1${c_fin}"; }

# paso NOMBRE ORDEN...  Si la orden falla, enseña su salida y termina el despliegue.
# - La orden puede dejar en `nota` algo que añadir a su línea.
# - `si_falla` es el aviso que sale al fallar.
# - Dentro de una función llamada desde aquí no actúa `set -e`: encadenar con && o || return 1.
nota=
si_falla="No se ha cambiado nada: sigue la versión de antes."
paso() {
  local nombre=$1 t=$SECONDS desde
  shift
  nota=
  echo "── $nombre" >> "$registro"
  desde=$(($(wc -l < "$registro") + 1))
  if [ -n "$pantalla" ]; then printf '  … %s' "$nombre"; fi
  if "$@" >> "$registro" 2>&1; then
    if [ -n "$pantalla" ]; then printf '\r\e[K'; fi
    printf '  %s✓%s %-15s%4d s  %s%s%s\n' "$c_ok" "$c_fin" "$nombre" $((SECONDS - t)) "$c_gris" "$nota" "$c_fin"
    return 0
  fi
  if [ -n "$pantalla" ]; then printf '\r\e[K'; fi
  printf '  %s✗ %-15s%4d s%s\n\n' "$c_mal" "$nombre" $((SECONDS - t)) "$c_fin"
  tail -n "+$desde" "$registro" | tail -n 80
  echo
  mal "Ha fallado «${nombre}». Salida completa: $registro"
  mal "$si_falla"
  exit 1
}

esperar_web() {
  for _ in $(seq 1 60); do
    if curl -fsS -m 2 "$SALUD" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "La web no responde tras 60 s."
  return 1
}

bajar() {
  git pull --ff-only || return 1
  nota=$(git rev-list --count "$antes..HEAD")
  case $nota in 0) nota="sin cambios" ;; 1) nota="1 cambio" ;; *) nota="$nota cambios" ;; esac
}

compilar() {
  # Los tipos que generó el build anterior no los usa la web, y si una ruta se
  # borró harían fallar la comprobación de tipos.
  rm -rf "$activa/types" "$nueva/types" || return 1
  NEXT_DIST_DIR=$nueva TIPOS_APARTE=1 pnpm build
}

reiniciar() {
  echo "$nueva" > .next-activa && pm2 restart "$APP" && esperar_web
}

activa=$(cat .next-activa 2>/dev/null || echo .next)
if [ "$activa" = ".next-a" ]; then nueva=.next-b; else nueva=.next-a; fi
antes=$(git rev-parse HEAD)
lock_antes=$(git rev-parse HEAD:pnpm-lock.yaml)

echo "$APP: $activa → $nueva"
paso "git pull" bajar
git log --format='      %s' -n 8 "$antes..HEAD" | cut -c1-100

# pnpm install cambia node_modules debajo de la web en marcha: solo si hace falta.
if [ "$(git rev-parse HEAD:pnpm-lock.yaml)" != "$lock_antes" ]; then
  paso "dependencias" pnpm install --frozen-lockfile
fi

paso "build" compilar
# Después del build, que genera los tipos de las rutas, y antes de cambiar de versión.
paso "tipos" pnpm typecheck

si_falla="Mira: pm2 logs $APP --lines 50. Para volver atrás: echo $activa > .next-activa && pm2 restart $APP"
paso "reinicio" reiniciar
echo "${c_ok}Listo en $((SECONDS - t0)) s${c_fin}: la web responde con $nueva. Detalle: $registro"
exit 0
}
exit
