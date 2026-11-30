// Corre UNA vez al arrancar el servidor Next (antes de aceptar peticiones).
// Precalienta la caché del tablero RPS: la vista TGM_PENDIENTE_OT tarda
// 7-15 s y así se los come el arranque de PM2, no el primer usuario.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // La promesa de docs/despliegue-login.md y .env.example es "con el login
  // encendido y sin COORDINA_SESION_SECRET, la app no arranca". Se comprueba
  // AQUÍ, en el arranque, y no dentro de sesion.ts al usarlo: `secreto()` solo
  // revienta cuando alguien la llama, y la primera vez que se llama es dentro
  // de POST /api/sesion, DESPUÉS de que `ponerPin` ya haya guardado el PIN que
  // la persona acaba de elegir. Sin este corte, el día de encenderlo con un
  // secreto mal puesto la app arrancaría igual, la pantalla de PIN saldría, y
  // el primer fallo llegaría con el PIN de la persona ya guardado y sin forma
  // de reintentarlo desde cero. Import dinámico (como todo lo de abajo): que
  // instrumentation.ts no arrastre sesion.ts —y lo que cuelga de ella— al
  // grafo estático del arranque.
  const { loginActivo, secreto } = await import("./lib/server/sesion");
  if (loginActivo()) secreto();

  // El cierre por inactividad va PRIMERO y sin condiciones: solo toca nuestra
  // SQLite (los intervalos de fichaje), no depende de RPS ni de OLANET. Si
  // colgara del bloque de abajo, en desarrollo con datos mock no correría
  // nunca y un fichaje olvidado seguiría sumando horas.
  const { arrancarCierrePorInactividad } = await import("./lib/server/fichaje-worker");
  arrancarCierrePorInactividad();

  if (process.env.DATASOURCE !== "rps") return;
  // Import dinámico: mssql no debe entrar en el grafo con DATASOURCE=mock.
  const { precalentarTablero } = await import("./lib/server/rps");
  // Fire-and-forget dentro: register no debe retrasar el arranque 15 s.
  precalentarTablero();

  // La lista del Historial en memoria (ver historial-indice.ts). Hacerla es
  // más de un minuto de RPS, así que al arrancar se recupera la última guardada
  // en disco (un segundo) y solo se rehace cuando caduca o si no hay ninguna.
  const { precalentarHistorial } = await import("./lib/server/historial-indice");
  precalentarHistorial();

  // Lo que Métricas guarda de RPS, para que no lo espere el primero que la
  // abre después de actualizar (ver metricas-precalentar.ts).
  const { precalentarMetricas } = await import("./lib/server/metricas-precalentar");
  void precalentarMetricas();

  // Registro de reservas de material (30/11/2026): RPS las borra al gastar el
  // material, así que cada 10 minutos se guarda una foto en nuestra SQLite
  // para que el Historial sepa qué se reservó (ver reservas-db.ts). Solo lee.
  const { arrancarRegistroReservas } = await import("./lib/server/reservas-db");
  arrancarRegistroReservas();

  // Sincronización con OLANET. Arranca siempre: en modo sombra las vueltas no
  // hacen nada, así que activar el fichaje es cambiar una variable de entorno
  // y reiniciar, sin tocar código. PM2 corre UNA instancia en modo fork (ver
  // ecosystem.config.cjs), así que no hay dos workers compitiendo por la cola.
  const { arrancarSincronizacion } = await import("./lib/server/olanet-worker");
  arrancarSincronizacion();

  // Vigilancia de partes re-escaneados. Va DESPUÉS del bloque de RPS y dentro
  // de él a propósito: mira ficheros del share de VENTAS, que solo existe
  // cuando la app corre contra los datos reales. Con datos mock no hay partes
  // que mirar y la lista de vigilados estaría vacía igualmente.
  const { arrancarVigilanciaDePartes } = await import("./lib/server/scan-worker");
  arrancarVigilanciaDePartes();

  // Planteamientos de CAD a la impresora de Producción (spec 2026-10-13).
  // Arranca siempre; con IMPRESION_PRODUCCION=off cada vuelta no hace nada.
  const { arrancarImpresion } = await import("./lib/server/impresion-worker");
  arrancarImpresion();

  // El correo del planteamiento (spec 2026-10-14). Igual: con
  // CORREO_PLANTEAMIENTO=off, o sin credenciales de Microsoft, no hace nada.
  const { arrancarCorreo } = await import("./lib/server/correo-worker");
  arrancarCorreo();

  // Pedir visita (spec 2026-11-19). Con CORREO_VISITA=off no hace nada.
  const { arrancarVisita } = await import("./lib/server/visita-correo-worker");
  arrancarVisita();
}
