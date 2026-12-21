# Métricas del equipo (para Ángel)

Fecha: 17/12/2026 · Lo pide Ángel (supervisor de OT), aprobado por Iván.

Sustituye los Excels con los que Ángel sigue al equipo: uno por técnico (las
imputaciones de RPS exportadas), `Metricas_2.xlsx` (tablas dinámicas encima) y
el análisis de bonos improductivos del taller.

## Quién la ve

- **Solo supervisores** (rol `supervisor`: hoy Ángel e Iván). Ni técnicos ni
  Dirección. La protección la pone la ruta de la API (`exigir(req, "supervisor")`);
  esconder el botón es solo comodidad.
- Ángel la abre como una vista más del selector de vistas (solo aparece a
  supervisores).
- Iván, además, desde Herramientas → Administración → «Métricas del equipo».
- La pestaña Métricas de siempre no cambia.

## Definiciones

- **Técnicos**: los actuales de OT y las históricas Lucía (fichó hasta el
  27/02/2026) y Banesa (hasta el 30/01/2026). Ángel supervisa y no plantea.
- **Otros** agrupa las OF y las incidencias sin autor o de personas que no
  pertenecen al equipo de técnicos. Sus minutos fichados son cero. El total
  y las series del equipo cuentan solo a los técnicos.
- **OF pasada** = OF **finalizada** (lista para Producción), contada el día en
  que se finalizó:
  - con registro en Coordina (desde agosto): aprobada en Coordina (`aprobar`,
    `aprobar_corregida`, `aprobar_sin_revision`). Es del **autor**: quien la
    entregó por última vez antes de esa aprobación. El día se calcula en
    hora de Madrid.
  - sin registro en Coordina y antes del 01/09/2026 (`COORDINA_EN_USO`): cierre de la tarea de OT en RPS, con el mismo criterio que
    `leerPasesRps` (fase finalizada en OLANET, `RealEndDate` o, si no hay
    ninguno, el último fichaje). Es de **quien fichó el último bono no
    improductivo** de esa tarea, porque ese bono es el que la cierra. OLANET no
    guarda quién cerró las de OT: en 2026 solo 19 de unas 1.900, porque el
    servidor viejo perdió ese historial (comprobado el 17/12/2026).
  - Una OF (número de orden) cuenta **una sola vez en el periodo** aunque
    tenga varias tareas de OT o se apruebe dos veces: el día de su última
    aprobación dentro del periodo. Una aprobación en cualquier fecha del
    histórico de Coordina sustituye el cierre de RPS. Una entrega sin
    aprobación permite que cuente el cierre de RPS.
- **Tiempo fichado**: minutos de imputaciones no improductivas de RPS de los
  técnicos de OT (`CPRImputationMO`) **en tareas de OT** (recurso de OT), por
  técnico y día. Lo fichado en el taller no cuenta: su Excel sí lo trae. Se mide con
  `ExecutionTime` (minutos, como el Excel); si pasa del doble de lo que marca
  el reloj (StartHour→EndHour), manda el reloj: algunos bonos lo traen en
  segundos. Incluye el tiempo de revisión. Se muestra:
  - en horas;
  - como **% de jornada**: minutos ÷ (450 × técnicos que ficharon ese día).
    450 min = 7,5 h, la jornada que usa Ángel. Su Excel divide el total de OT
    siempre entre 6 personas; aquí no.
- **Eficiencia** = minutos fichados ÷ OF pasadas (**minutos por OF**). Menos
  es mejor. Se exige al menos una OF pasada y minutos fichados.
- **Incidencia**: bono improductivo de taller cuyo tipo contiene
  «ERROR EN PLANTEAMIENTO», la regla que ya usa Coordina
  (`INCIDENCIAS.ot` en `metricas-fuentes.ts`).
  - **Número** = OF distintas con incidencia en el día.
  - **Minutos** = suma del tiempo improductivo de esos bonos.
  - Cuenta en el último pase de la OF hasta el error o en el primero posterior. Se usan las aprobaciones de Coordina o el cierre de RPS y, si falta el pase, el día del error.
  - Se atribuye al autor de la última aprobación de Coordina. Si no hay autor en Coordina, se usa quien fichó el último bono no improductivo de OT.
  - Si el autor de Coordina carece de código RPS, la incidencia va a «Otros».
  - Familia y subfamilia, de RPS (`GENProductSubFamily`, como en `familia.ts`).
- **% de incidencias de un técnico** = sus OF con incidencia ÷ sus OF pasadas
  del periodo.

## Pestañas

Comunes a las cuatro: un selector de periodo (desde/hasta; por defecto el mes
en curso) y una agrupación **día / semana / mes** (por defecto, día). El eje
incluye de lunes a viernes y los fines de semana con datos. Los festivos de
empresa entre semana se identifican con el calendario laboral.

1. **General**: gráfica de horas fichadas (con el % de jornada), OF pasadas y
   eficiencia. Cifras del periodo arriba.
2. **Por operario**: las mismas tres series, con un selector múltiple de
   técnicos; una línea por técnico para compararlos.
3. **Incidencias**: minutos y número por día, y un ranking por familia que se
   despliega en subfamilias.
4. **Incidencias por operario**: una tabla por técnico con OF pasadas, OF con
   incidencia, % y minutos de incidencia.

Estilo HeroUI (`docs/ESTILO-HEROUI.md`), reutilizando `MetricasGrafica` y los
paneles de Métricas. Escritorio; no hay tablets.

## Por dentro

- `src/lib/metricas-equipo.ts`: cálculo puro. Recibe las filas de tiempo, de
  pases y de incidencias, y devuelve las series por día, semana y mes, por
  técnico y totales. Sin E/S, con pruebas.
- `src/lib/server/metricas-equipo-fuentes.ts`: consultas a RPS.
  - Minutos por técnico y día en tareas de OT.
  - Pases antes de `COORDINA_EN_USO` con el autor del último bono.
  - Incidencias con minutos y subfamilia.
  - Caché en disco con `cacheConDisco`, por inicio y fin del periodo, y
    también por conjunto de empleados para los fichajes.
  - Parámetros SQL con tipo (`sql.Date`, `sql.VarChar`), como manda
    `parametros-sql-varchar`.
- `src/app/api/metricas-equipo/route.ts`: GET con periodo y
  `exigir(req, "supervisor")`. Junta RPS con los movimientos de Coordina
  (finalizaciones y autor de la entrega) y llama al cálculo.
- `src/components/MetricasEquipoView.tsx`: la vista. Entrada en
  `ViewSwitcher` solo para supervisores y otra en Administración
  (`Herramientas.tsx`).

## Pruebas

- Unitarias del cálculo: agrupar por día, semana y mes; eficiencia sin OF
  pasadas; % de jornada contando solo a quien fichó; atribución Coordina
  frente a RPS; una OF con varias tareas cuenta una vez.
- Contraste con el Excel de Ángel (verificación aparte, contra RPS real):
  Alberto el 07/01/2026 tiene 192 min fichados; el total de OT ese día,
  924 min.
- Ruta: 403 sin rol `supervisor`.
- Vista: se comprueba en el navegador con datos de ejemplo, en tema claro y
  oscuro.

## Fuera de alcance

Otras subcausas de incidencia; Diseño e Impresión; exportar a Excel; cambiar la
pestaña Métricas actual.

## Errores del Excel que esta vista corrige

- En «Incidencias por operario» las etiquetas están cruzadas: el 3.846 es de
  Alberto y aparece como Tamara. Además el % se calcula sobre líneas de
  fichaje: Tamara tiene un 1,9 % y no un 2,3 %; Alberto, un 0,55 % y no un
  0,5 %.
- Por operario, «Cantidad» cuenta líneas de fichaje y no OF (Alberto el
  07/01: 31 líneas, 10 OF).
- La «eficiencia» divide entre líneas de fichaje, no entre OF.
