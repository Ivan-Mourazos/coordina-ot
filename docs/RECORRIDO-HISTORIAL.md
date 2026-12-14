# Recorrido del pedido en la ficha del Historial (spec 14/12/2026)

Iván quiere ver, en la ficha del **Historial** (pedidos ya pasados a Producción), la vida
entera del pedido: cuándo se creó, se planteó, se pasó, se fabricó, se entregó y se
instaló. Diseño cerrado con dos comités (Codex + Gemini) y maquetas aprobadas por Iván.

Maqueta aprobada: variante **G** — `C:\Users\ivan.sanchez\Documents\Proyectos DEV\coordina-ot\.tmp-q\maqueta\G-sin-columna.png`
(HTML: `...\.tmp-q\maqueta\linea-historial.html?vista=comp&col=no`). Paneles de ejemplo:
`E-compacta-panel.png` y `A2-oscuro.png` en la misma carpeta.

## 1. Qué se ve

Bloque «Recorrido del pedido» en la ficha del Historial (`src/components/HistorialDrawer.tsx`),
entre Notas y Documentos (o donde encaje con el orden actual de bloques; misma familia visual
que el resto: `bloque-3d`, cabecera con `AcentoBloque`, ver `docs/ESTILO-HEROUI.md`).

Mini-Gantt compacto: **una fila por fase, eje de fechas común**.

- Filas, en este orden y solo si tienen algún dato: Creado, Planteado, Pasado, Fabricado,
  Entregado, Instalado (Instalado solo si el pedido lleva instalación o aviso PM).
- Rejilla: nombre de fase (80 px) | pista. **Sin columna de fechas a la derecha** (Iván: no se
  leía bien). Las fechas se leen en el eje de abajo y en los paneles.
- Fila de ~17 px, tramo de 4 px, puntos de ~7 px, eje abajo con 4–7 marcas `dd/mm` (meses
  abreviados si el pedido dura más de ~45 días; año solo si cruza de año). Alto total ~150 px.
- Tramo = del primer al último registro de esa fase en esa vuelta. Punto lleno grande = día
  en que se completó la fase. Puntos pequeños = registros intermedios (cada OF, cada albarán).
- Meta: raya vertical discontinua + rombo y rótulo arriba «Meta comprometida dd/mm»
  (o «Meta solicitada dd/mm» si no hay comprometida).
- Recuperación: raya vertical discontinua ámbar + «↺ dd/mm» arriba. Lo de la 2.ª vuelta y
  siguientes va en la MISMA fila, con aro/rayado ámbar; nunca se une con la 1.ª vuelta.
- Hueco largo sin actividad en ninguna fila (> ~45 % del ancho): rótulo discreto
  «— N d sin actividad —». Escala SIEMPRE lineal y real.
- Cabecera derecha: veredicto en una frase. «En plazo · N d antes» (verde `--tramo-holgado`),
  «N d tarde (meta dd/mm)» (morado `--tramo-fuera`), «· N recuperación(es)» (ámbar).
  Se mide con la ENTREGA total de la 1.ª vuelta frente a la meta; sin entrega, no se juzga.
- Raya «Hoy» solo si el pedido sigue abierto (entrega o instalación pendiente, o recuperado).

Colores por significado (tokens de `src/app/globals.css` / `hero.css`, nada de hex):
- Creado: `--progress-pending` (neutro).
- 1.ª vuelta dentro de la meta: `--bloque-recorrido` (azul). Lo que pasa de la meta:
  `--tramo-fuera` (morado); un tramo que cruza la meta cambia de color en el cruce.
- Devolución (dentro de Planteado): punto `--tramo-ajustado` (rojo).
- 2.ª vuelta y siguientes: `--tramo-trabajo` (ámbar), punto en aro y tramo rayado.
- Albarán parcial: punto hueco. Entrega total: punto lleno.
- Fecha incoherente (anterior a la creación de su OF): no se dibuja; sale en el panel de la
  fila como «Fecha incoherente en RPS» y no cuenta para completar.

## 2. Paneles al pasar el ratón (lo más importante para Iván)

Usar el patrón ya aprobado: `PanelAlPasar` / `VentanaAnclada` (`src/components/PanelAlPasar.tsx`):
~300 ms para abrir, clic fija, Escape cierra, Tab abre con foco, Enter fija.

- **Cada punto enseña SOLO lo suyo**: ese registro (OF, albarán, pase, devolución,
  recuperación, aviso PM) con fecha, quién y lo que aplique. Ej.: «07/12 · 0234623 ·
  Devuelta por Jaime · medidas». Zona activa del punto de al menos 20×20 px (invisible), para
  no tener que apuntar a 7 px. Si varios registros caen en el mismo día y fila, el punto los
  agrupa y su panel los lista todos.
- **El tramo o el nombre de la fila** enseña la fase entera: cabecera «FABRICADO (3 OF) ·
  06–15/12 · 2 vueltas», subtítulo por vuelta («1.ª vuelta · 06/12 → 15/12 (9 d · en meta)»),
  una línea por registro y separador «↺ Recuperado 20/12 por Iván · rectificar 0234623»
  antes de los de la vuelta siguiente. Ver `E-compacta-panel.png` y `A2-oscuro.png`.
- Avisos suaves en los paneles, sin estorbar el dibujo: «antes del pase (09/12)»,
  «día de la meta», «+8 d sobre la meta», «cerrada sin fecha», «sin albarán».
- Nombres de personas: resolver ids de operario a nombre como hace ya el resto de la ficha.

## 3. De dónde sale cada fecha

Comprobado contra RPS (fase 0, 14/12/2026, pedidos de 2026 entregados):

| Fase | Fuente | Notas |
|---|---|---|
| Creado | `CPRManufacturingOrder.CreationTimestamp` de cada OF del pedido (vía `FACOrderLineSL.IDManufacturingOrder`). Ya se lee en `src/lib/server/rps.ts` (~1296, ~1567, ~1606). | Completa desde 2024; en 2023 falta en el 80 % → usar `FACOrderSL.OrderDate` y decirlo en el panel. |
| Planteado | SQLite `acciones_log`: `terminar_planteo`, `aprobar_sin_revision`, `aprobar_corregida` por tarea de OT (OF:fase); devoluciones (`devolver`/la que exista en `src/lib/acciones.ts`) como puntos rojos. Ver `src/lib/acciones.ts` y lecturas en `src/lib/server/estado-db.ts` (~1373, ~1401). | Solo existe desde que se usa CoordinaOT (ago–sep 2026). Antes: sin fila Planteado. |
| Pasado | SQLite `acciones_log` motivo `completar` (detalle con `completarPedidoId`, sección). NO usar `pedido_paso_seccion.updated_at`: se sobrescribe al volver a pasar y al devolver al Historial (`src/app/api/historial/[pedido]/devolver/route.ts`). | Antes de CoordinaOT: «Cierre de OT en RPS» = `finalizada` de PedFin cuando `tiene_seccion = 1` (`src/lib/server/historial-finalizacion-sql.ts:173`). |
| Vueltas | `recuperar_pedido` y `devolver_al_historial` de `acciones_log` (ver `src/app/api/historial/[pedido]/recuperar/route.ts`). Cada `completar` es un pase; `devolver_al_historial` = recuperación cancelada (no cuenta como pase nuevo). | |
| Fabricado | Por OF, mismas señales que `historial-finalizacion-sql.ts:58-100`: fin = `COALESCE(tgm_estadosof_olanet.fecha_cambio [idestadoof=3], CPRMOTask.RealEndDate válida)`. Con tarea FINALIZAR (`es_fin`): su fin. Sin FINALIZAR: el MAX de las tareas con centro **solo si todas** las tareas con centro de esa OF tienen fin (regla estricta). Situación 6 sin fecha → «Fabricado (sin fecha)», sin punto. | 94 % de las OF tienen fecha con esta regla. Excluir las tareas de la sección (OT/Diseño) del cálculo. |
| Entregado | Por albarán: `FACDeliveryNoteSL.DeliveryNoteDate` vía `FACDeliveryNoteLineSL.IDOrderLine` = líneas del pedido; qué líneas/OF lleva cada albarán. Estado sobre TODAS las líneas con `Quantity > 0`: pendiente / parcial / total / sin albarán (`PendingDelivery = 0` y sin albarán). | Solo 3 de 6.718 pedidos tienen líneas sin OF pendientes: se cuentan todas. 94 pedidos con línea cerrada sin albarán, 50 sin ningún albarán. |
| Instalado | Reutilizar `SQL_INSTALACION_OFS` + `instalacionPorOF` + `resumenInstalacion` (`src/lib/server/instalacion-db.ts`, `src/lib/instalacion.ts`, uso en `src/lib/server/vista-belen-db.ts` ~290). Fecha = `ClosingDate` del último aviso PM finalizado (P9) por línea. «1 de 2» si faltan. | Solo si lleva instalación o aviso PM. |
| Meta | Comprometida: misma consulta que `rps.ts:1354` (`BPMDataFormField`) + `ultimaComprometida` (`src/lib/comprometida.ts`). Si no hay: solicitada = MIN `FACOrderLineSL.ReceptionDemandDate > 2000-01-01`. | ~120 ms por pedido. |

Filtrar fechas basura: `< 2000-01-01` y `> hoy + 1 d`.

## 4. Arquitectura

- **Endpoint nuevo** `GET /api/historial/[pedido]/recorrido` (`soloConSesion`, `Cache-Control:
  no-store`). NO meterlo en `leerHistorialPedidoDetalle`: así no se toca la ficha actual ni la
  consulta pública (`src/lib/server/publico-db.ts` llama al detalle). La lista del Historial y
  `historial-indice.ts` NO se tocan.
- Servidor (`src/lib/server/recorrido-db.ts`): devuelve HECHOS crudos y saneados (fechas
  `yyyy-mm-dd`, por OF / albarán / pase, con quién), no porcentajes ni textos. Consultas a RPS
  en paralelo (`Promise.all`), cada una con `.catch` que degrada solo su fase. Todo `@pedido`
  tipado `sql.VarChar(25)` (ver memoria del proyecto: texto sin tipo anula el índice).
  Respetar `DATASOURCE=mock`: datos de ejemplo coherentes para desarrollo.
- Cálculo puro en cliente (`src/lib/recorrido-historial.ts`): de hechos a filas, tramos,
  puntos, posiciones 0–100, veredicto, meta, «hoy», agrupación por día, textos de paneles.
  Función pura, recibe `hoy`. Reutilizar primitivas de `src/lib/linea-tiempo.ts` si encajan
  (`repartirEtiquetasPx`, formato de fechas); no cambiar su comportamiento para el tablero.
- Componente `src/components/RecorridoHistorial.tsx`. Carga perezosa al abrir la ficha, con
  hueco reservado (~150 px) para no mover el resto. Si el endpoint falla: el bloque dice «No se
  pudo cargar el recorrido» y la ficha sigue.

## 5. Tests mínimos

`src/lib/__tests__/recorrido-historial.test.ts` (puro) y test de la lectura SQLite con BD en
memoria si el repo ya tiene ese patrón. Casos: simple (1 OF, 5 días); solapado (3 OF,
devolución, entrega parcial, instalación, meta vencida); recuperado (2 vueltas, y una
recuperación cancelada con `devolver_al_historial`); largo (marzo→octubre, hueco rotulado);
sin fechas / Fabricado sin fecha / sin albarán; fecha incoherente; mismo día agrupado;
pedido anterior a CoordinaOT (sin Planteado, Pasado = cierre de OT en RPS); 2023 sin
CreationTimestamp.

## 6. Fuera de esta versión

Mini-línea por fila en la lista, línea por OF, horas de fichaje, recogida en nave por
movimiento de almacén, enlace de rectificados dentro de la línea, consulta pública.
