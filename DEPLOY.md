# Despliegue de CoordinaOT (Linux + PM2)

> Guía rápida. El contexto completo para IT (arquitectura, BD propia,
> backups, peticiones pendientes) está en [MANUAL-IT.md](MANUAL-IT.md).

## Requisitos de la máquina

- Node.js ≥ 22 y pnpm ≥ 11 (`corepack enable` los activa)
- PM2 instalado global (`npm i -g pm2`)
- Acceso de red a:
  - `192.168.0.124:1433` — SQL Server de RPS (RPSNext)
  - `\\192.168.0.128\RPS\VENTAS\PEDIDOS` — share con los PDF de pedidos
    (montar por CIFS, p. ej. en `/mnt/rps-pedidos`, con cuenta de servicio
    de solo lectura; ajustar `RPS_PEDIDOS_PDF_DIR` a esa ruta)

## Pasos

> La instalación de Toldos Gómez vive en `/webs/coordina-ot` (192.168.0.90),
> junto al resto de webs internas. Aquí se usa esa ruta porque es la de verdad:
> esta guía decía `/opt/coordina-ot`, que no existe en esa máquina, y con ella
> el cron de backup del manual copiaba una base que no estaba ahí.

```bash
git clone <repo> /webs/coordina-ot && cd /webs/coordina-ot
cp .env.example .env.local        # rellenar credenciales (ver abajo)
mkdir -p logs                     # PM2 no crea el dir de logs; data/ se crea sola
pnpm install
pnpm build
pm2 start ecosystem.config.cjs
pm2 save && pm2 startup           # arranque con el sistema
```

La app queda en `http://<host>:4300`. Si se quiere nombre bonito
(`coordina.<dominio>`) basta un reverse proxy (nginx/caddy) delante.

## .env.local mínimo

> En el servidor de las webs (192.168.0.90) las credenciales están en
> **`/webs/coordina-ot/.env`**, no en `.env.local`: Next.js lee los dos, así que
> vale cualquiera, pero hay que añadir las variables nuevas al que ya existe. El
> 29/09/2026 `INTEGRACION_CLAVE` se puso primero en `.env.example`, que es solo la
> plantilla y no se lee, y la integración respondía «sin configurar».

```ini
DATASOURCE=rps
RPS_DB_HOST=192.168.0.124
RPS_DB_PORT=1433
RPS_DB_DATABASE=RPSNext
RPS_DB_USER=lectura
RPS_DB_PASSWORD=***
# SQL Server 2014: TLS viejo no negocia con Node moderno → sin cifrado en LAN
RPS_DB_ENCRYPT=false
RPS_DB_TRUST_SERVER_CERTIFICATE=true
RPS_DB_REQUEST_TIMEOUT=60000
# Ruta del share de PDFs tal y como quede montado en ESTA máquina
RPS_PEDIDOS_PDF_DIR=/mnt/rps-pedidos
```

`INTEGRACION_CLAVE` abre la integración de solo lectura con la web de
planteamientos (toldos, remolques): `GET /api/integracion/ofs` solo responde a
quien mande la cabecera `X-Clave-Integracion` con esta clave, y la misma va en
`COORDINA_CLAVE` de esa web. Sin valor, la ruta responde 503. Generar con
`node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`.

## Actualizar versión

```bash
cd /webs/coordina-ot && bash scripts/desplegar.sh
```

Compila en `.next-a` o `.next-b` (la que no está en uso) con la web en pie y
solo al final reinicia: la caída queda en los segundos del reinicio. Antes,
`pnpm build` reescribía la carpeta desde la que sirve la web y esta quedaba
rota todo el build. `pnpm install` solo corre si cambió `pnpm-lock.yaml`. Si el
build falla, sigue la versión anterior. Para volver atrás:
`echo .next-a > .next-activa && pm2 restart coordina-ot` (la otra carpeta).

Sale una línea por paso con lo que tarda. La salida completa queda en
`/tmp/desplegar-coordina-ot.log`, y si un paso falla se enseña en pantalla.

La carpeta `.next` ya no sirve la web, pero en `.next/cache/*-thumbs` siguen las
miniaturas de partes, documentos y planteamientos: si se borran, se rehacen al
pedirlas y esas pantallas van lentas al principio.

No usar `pnpm build` a mano en el servidor: compila encima de la carpeta en uso.

## Notas para IT

- **Una sola instancia** (ya lo fija el ecosystem): la app cachea en memoria
  la vista pesada `TGM_PENDIENTE_OT`; en cluster se multiplicarían las
  consultas de 7-15 s contra RPS.
- Logs en `logs/` del propio directorio (`pm2 logs coordina-ot`).
- Healthcheck: `GET /api/health`.
- **`data/coordina.db` es la BD de la app (SQLite)**: guarda el flujo de OT.
  Hay que hacerle backup (cron sugerido en MANUAL-IT.md §2.4) y conservarla
  entre despliegues (vive fuera de git).
