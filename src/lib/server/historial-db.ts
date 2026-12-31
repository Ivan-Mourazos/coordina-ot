import { createHash } from "node:crypto";
import sql from "mssql";
import { agruparTiemposPorCentro, centroDeTareaHistorial, claveTareaHistorial, type FilaTiempoCentro } from "../historial-centros";
import { filtrarIndice, normalizaBusqueda, ordenarIndice, type BaseHistorial, type IndiceHistorial } from "../historial-indice";
import { anadirPasadosFueraDeLista, seleccionarHistorial, type HistorialParcial } from "../historial-parcial";
import { indiceSiListo } from "./historial-indice";
import { SECCIONES, recursosSql, seccionDe, type SeccionId } from "../secciones";
import { getPool } from "./db";
import { fotosDeVisita } from "./fotos-visita";
import { ctesFinalizacionHistorial } from "./historial-finalizacion-sql";
import { nombresHistorial } from "./nombres-historial";
import { nombreHistorial } from "../nombre-historial";
import { leerOverlay, leerPedidosPasados, type PasoAProduccion } from "./estado-db";
import { leerTodosIntervalos } from "./fichaje-db";
import { operarioDeEmpleado } from "./operarios";
import { familiaDeTexto } from "./rps";
import { piezasOfSql } from "./piezas-sql";
import { partirOfId } from "../bonos";
import { agregarPorRol } from "../fichaje";
import { OPERARIOS, PEDIDOS } from "../mock";
import { esCodigoPedido, estaFinalizado, type CompraOF, type Pedido } from "../types";
import {
  PAGE_SIZE,
  aMaterialOF,
  archivoDeRuta,
  cabeceraADetalle,
  claseDeDocumento,
  construirFiltros,
  coincideBusquedaHistorial,
  filaAItem,
  minutosConReloj,
  repartirPorTiempo,
  resumirTrabajoPedidos,
  type TrabajoPedido,
  segmentosEnShare,
  type DocumentoRps,
  type FilaCabecera,
  type FilaPagina,
  type HistorialFiltros,
  type HistorialItem,
  type HistorialOF,
  type HistorialPedidoDetalle,
  type MaterialCrudo,
  type MaterialGastadoOF,
  type MaterialOF,
} from "../historial";

// ─── Historial permanente: acceso a RPS (solo lectura) ───────────────────────
// Cierre de todas las tareas de la sección; sin tareas propias, de todas.
// Paginación OFFSET/FETCH después de excluir pendientes. En modo mock
// se sirve un historial derivado de los pedidos mock, para desarrollo sin BD.

const ES_MOCK = process.env.DATASOURCE !== "rps";
const textoXml = (texto: string) => texto.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** Rescate de lo que Oficina Técnica terminó pero nunca dijo que terminaba.
 *
 *  La señal de finalización es `tgm_estadosof_olanet.idestadoof = 3`, y a veces
 *  no llega: la fase queda con su `2` (empezada) y RPS marca la tarea al 100 %
 *  por otro camino. Esas OF se caían por una grieta — fuera del tablero, porque
 *  la vista de pendientes solo trae tareas con `PercentProgress < 100`, y fuera
 *  del Historial, porque le falta el `3`. El caso que lo destapó fue
 *  AR.26.03577, planteado por Alberto y Adrián (34 min entre los dos) y
 *  desaparecido de la web.
 *
 *  Es raro pero no anecdótico: 23 de 2896 tareas de OT terminadas en los
 *  últimos 6 meses, y 1311 OF en total desde 2020.
 *
 *  Se busca AL REVÉS de lo que parece natural. Lo natural sería recorrer las
 *  tareas de OT al 100 % y ver cuáles no tienen su `3`: son 4914 filas y tarda
 *  97 SEGUNDOS. Partiendo de los movimientos de fase —que son 3353— y
 *  preguntando por cada uno si su tarea está al 100 %, lo mismo sale en 540 ms.
 *
 *  La fecha es la del movimiento que sí quedó registrado, no la de la última
 *  imputación: RPS acepta años mal tecleados y por ahí se colaban finalizaciones
 *  en 2062 y 2201. */
const RESCATE_SIN_FIN_DE_FASE = `
        SELECT e.orden, e.fecha_cambio AS fin
        FROM dbo.tgm_estadosof_olanet e
        WHERE e.idestadoof = 2
          AND NOT EXISTS (
            SELECT 1 FROM dbo.tgm_estadosof_olanet e3
            WHERE e3.orden = e.orden AND e3.fase = e.fase AND e3.idestadoof = 3
          )
          AND EXISTS (
            SELECT 1
            FROM dbo.CPRManufacturingOrder mo
            JOIN dbo.CPRMOTask t ON t.IDManufacturingOrder = mo.IDManufacturingOrder
            WHERE mo.CodManufacturingOrder = e.orden AND mo.CodCompany = '001'
              AND t.CodMOTask = e.fase AND t.PercentProgress >= 100
          )`;

const NOMBRE_POR_OPERARIO = new Map(OPERARIOS.map((o) => [o.id, o.nombre]));

export async function leerHistorialPagina(
  f: HistorialFiltros,
  tablero: readonly Pedido[] = [],
): Promise<{ pedidos: HistorialItem[]; hasMore: boolean; familias?: string[]; porDia?: Record<string, number> }> {
  const seccion = seccionDe(f.seccion).id;
  const pasados = leerPasados(seccion);
  const { pendientes, parciales } = seleccionarHistorial(tablero, pasados);
  f = { ...f, pendientes: [...(f.pendientes ?? []), ...pendientes] };
  // Con la lista en memoria ya hecha (la construye la ruta o el arranque), se
  // filtra ahí: sin los 3,8 s de recalcular toda la historia en cada página.
  // Sin ella, la consulta de siempre, que lee RPS al momento y no necesita
  // rescatar nada.
  const enMemoria = ES_MOCK ? null : indiceSiListo();
  if (enMemoria) {
    let enSeccion: Set<string> | undefined;
    const tiene = (p: string) => (enSeccion ??= new Set(enMemoria.base[seccion].map((b) => b.pedido))).has(p);
    anadirPasadosFueraDeLista({ at: enMemoria.at, tiene }, pasados, pendientes, parciales);
  }
  const indiceParcial = parciales.size ? await indiceDeParciales(seccion, parciales, tablero) : undefined;
  if (ES_MOCK) return paginaMock(f, pasados, parciales, indiceParcial, tablero);
  if (enMemoria) return paginaDesdeIndice(enMemoria, f, pasados, parciales, indiceParcial);

  const { clausulas, params } = construirFiltros(f);
  // Buscar antes de agregar el histórico. El cierre se exige también al buscar.
  const codigoExacto = f.q?.trim().toUpperCase();
  const busqueda = codigoExacto && esCodigoPedido(codigoExacto) ? "o.CodOrder=@pedidoExacto" : f.q?.trim() ? clausulas[0] : undefined;
  const otrosFiltros = busqueda ? clausulas.slice(1) : clausulas;
  const off = Math.max(0, f.page) * PAGE_SIZE;

  const pool = await getPool();
  const req = pool.request();
  for (const p of params) req.input(p.nombre, p.valor);
  if (codigoExacto && esCodigoPedido(codigoExacto)) req.input("pedidoExacto", codigoExacto);
  req.input("pendientes", `<pedidos>${(f.pendientes ?? []).map((codigo) => `<p>${textoXml(codigo)}</p>`).join("")}</pedidos>`);
  req.input("off", off);
  req.input("size", PAGE_SIZE + 1); // una fila extra para saber si hay más

  // Cuándo lo pasamos NOSOTROS a Producción, para poder ordenar por eso.
  const pasosSql = pasadosParaOrden(req, pasados);
  const fechaPasado = `COALESCE(${pasosSql.columna}, p.finalizada)`;
  const cierre = `((p.tiene_seccion=1 AND (p.pendiente_seccion=0 OR ${pasosSql.columna} IS NOT NULL)) OR (p.tiene_seccion=0 AND p.pendiente_total=0))`;
  // Los filtros de fecha usan la misma fecha que la fila y la ordenación.
  // RPS puede seguir sin fecha de cierre después de pulsar Pasar aquí.
  const where = `WHERE ${[cierre, ...otrosFiltros.map((filtro) => filtro.replaceAll("p.finalizada", fechaPasado))].join(" AND ")}`;
  const filasParciales = indiceParcial ? ordenarIndice(indiceParcial, { ...f, seccion, pendientes: [] }, () => null).filas : [];
  const parcialSql = filasParciales.length ? `
    UNION ALL
    SELECT cab.CodOrder, fin.at, cab.OrderDate, x.n.value('@nOf','int'),
      cli.Description, d.Description, fin.at
    FROM (SELECT CAST(@parcialesXml AS xml) AS lista) p CROSS APPLY p.lista.nodes('/pedidos/p') x(n)
    CROSS APPLY (SELECT CONVERT(datetime2,x.n.value('@fin','varchar(40)'),127) AS at) fin
    JOIN dbo.FACOrderSL cab ON cab.CodOrder=x.n.value('@pedido','varchar(25)') AND cab.CodCompany='001'
    LEFT JOIN dbo.FACCustomer cli ON cli.IDCustomer=cab.IDCustomer
    LEFT JOIN dbo.FACCustomerDeliveryAddress d ON d.IDCustomerDeliveryAddress=cab.IDCustomerDeliveryAddress
  ` : "";
  if (filasParciales.length) {
    req.input("parcialesXml", `<pedidos>${filasParciales.map((b) =>
      `<p pedido="${textoXml(b.pedido)}" fin="${new Date(b.finalizada!).toISOString()}" nOf="${b.nOf}"/>`).join("")}</pedidos>`);
  }

  const r = await req.query<FilaPagina>(`
    ${ctesFinalizacionHistorial(seccion, busqueda)}
    ${pasosSql.cte}
    , Filas AS (
    SELECT p.pedido, p.finalizada, p.fecha_pedido, p.n_of, cli.Description AS cliente,
           d.Description AS negocio, ${fechaPasado} AS fecha_orden
    FROM PedFin p
    JOIN dbo.FACOrderSL cab ON cab.CodOrder=p.pedido AND cab.CodCompany='001'
    LEFT JOIN dbo.FACCustomer cli ON cli.IDCustomer = cab.IDCustomer
    -- Negocio/local de entrega: misma tabla y mismo join que la cabecera del
    -- detalle, para que la lista y el pedido abierto digan lo mismo.
    LEFT JOIN dbo.FACCustomerDeliveryAddress d ON d.IDCustomerDeliveryAddress = cab.IDCustomerDeliveryAddress
    ${pasosSql.join}
    ${where}
    ${parcialSql}
    )
    SELECT pedido, finalizada, fecha_pedido, n_of, cliente, negocio FROM Filas
    -- Al buscar manda la fecha del pedido (también se muestra), no su cierre.
    -- Sin búsqueda, la lista pinta "Pasado el
    -- tal" con pasadoAt cuando lo tenemos (cuándo se pulsó Pasar a Producción
    -- aquí) y con finalizada cuando no (cuándo cerró RPS la fase de OT).
    -- Ordenando solo por finalizada, las dos no coincidían: RPS cierra fases
    -- en masa, así que un pedido que OT soltó en julio podía aparecer arriba
    -- del todo con fecha de hoy. El orden decía una cosa y la fecha de al
    -- lado otra.
    ORDER BY ${f.q?.trim() ? "fecha_pedido" : "fecha_orden"} DESC, pedido DESC
    OFFSET @off ROWS FETCH NEXT @size ROWS ONLY
    ;IF OBJECT_ID('tempdb..#CoordinaHistorialOrdenes') IS NOT NULL DROP TABLE #CoordinaHistorialOrdenes;
    IF OBJECT_ID('tempdb..#CoordinaHistorialPedidos') IS NOT NULL DROP TABLE #CoordinaHistorialPedidos;
    DROP TABLE #CoordinaHistorialPendientes;
    DROP TABLE #CoordinaHistorialFinalizados;
  `);

  return completarPagina(r.recordset, seccion, pasados, parciales);
}

/** La página desde la lista en memoria (ver historial-indice.ts). Filtra,
 *  ordena y pagina allí; el resto —personas, tiempos, familias de las 40
 *  filas— es el mismo camino que la consulta SQL. */
function paginaDesdeIndice(
  indice: IndiceHistorial,
  f: HistorialFiltros,
  pasados: ReadonlyMap<string, PasoAProduccion>,
  parciales: ReadonlyMap<string, HistorialParcial>,
  indiceParcial?: IndiceHistorial,
): Promise<{ pedidos: HistorialItem[]; hasMore: boolean; familias?: string[]; porDia?: Record<string, number> }> {
  const seccion = seccionDe(f.seccion).id;
  const { filas, familias, porDia } = filtrarIndice(indice, { ...f, seccion }, (pedido) => {
    const paso = pasados.get(pedido);
    const at = paso ? Date.parse(paso.at) : NaN;
    return Number.isNaN(at) ? null : at;
  }, indiceParcial);
  const deIndice: FilaPagina[] = filas.map((b) => {
    const info = (parciales.has(b.pedido) ? indiceParcial : indice)?.info.get(b.pedido);
    return {
      pedido: b.pedido,
      finalizada: b.finalizada === null ? null : new Date(b.finalizada),
      fecha_pedido: b.fechaPedido === null ? null : new Date(b.fechaPedido),
      cliente: info?.cliente ?? null,
      n_of: b.nOf,
      negocio: info?.negocio ?? null,
    };
  });
  return completarPagina(deIndice, seccion, pasados, parciales, familias, porDia);
}

/** Lectura acotada a las OF pasadas de los pedidos todavía en el tablero.
 *  Se combina con la lista en memoria en cada petición, sin modificarla. */
async function indiceDeParciales(
  seccion: SeccionId,
  parciales: ReadonlyMap<string, HistorialParcial>,
  tablero: readonly Pedido[],
): Promise<IndiceHistorial> {
  const base: IndiceHistorial["base"] = { ot: [], diseno: [], impresion: [] };
  const info: IndiceHistorial["info"] = new Map();
  const personas: IndiceHistorial["personas"] = new Map();
  const fechas = new Map<string, number | null>();
  const textos = new Map<string, Set<string>>();
  for (const p of tablero) {
    const parcial = parciales.get(p.codigo);
    if (!parcial) continue;
    info.set(p.codigo, {
      cliente: p.cliente, negocio: p.negocio ?? null, ciudadEntrega: null,
      familias: [], ordenes: [...parcial.ordenes].join(" "), textos: "",
    });
    textos.set(p.codigo, new Set([normalizaBusqueda(p.cliente ?? "")]));
    personas.set(p.codigo, new Set());
    if (ES_MOCK) {
      const ofs = p.ofs.filter((of) => parcial.ordenes.has(of.codigo));
      info.get(p.codigo)!.familias = [...new Set(ofs.flatMap(({ familia }) => [familia, familia.slice(familia.lastIndexOf("/") + 1)]))];
      for (const of of ofs) {
        textos.get(p.codigo)?.add(normalizaBusqueda(of.descripcion));
        personas.get(p.codigo)?.add(String(OPERARIOS.findIndex((o) => o.id === of.autorId)));
      }
    }
  }
  // Los pasados que ya no están en el tablero (ver `anadirPasadosFueraDeLista`):
  // cliente, familias y textos los rellena la consulta de abajo.
  for (const pedido of parciales.keys()) {
    if (info.has(pedido)) continue;
    info.set(pedido, { cliente: null, negocio: null, ciudadEntrega: null, familias: [], ordenes: [...parciales.get(pedido)!.ordenes].join(" "), textos: "" });
    textos.set(pedido, new Set());
    personas.set(pedido, new Set());
  }
  if (!ES_MOCK) {
    const pool = await getPool();
    const { recordset } = await pool.request().input("ofParciales",
      `<ofs>${[...parciales].flatMap(([pedido, p]) => [...p.ordenes].map((of) =>
        `<o p="${textoXml(pedido)}" of="${textoXml(of)}"/>`)).join("")}</ofs>`,
    ).query<{
      pedido: string; orden: string; fecha: Date | null; cliente: string | null; negocio: string | null;
      descripcion: string | null; linea: string | null; subfamilia: string | null; empleado: string | null;
    }>(`
      SELECT o.CodOrder AS pedido, mo.CodManufacturingOrder AS orden, o.OrderDate AS fecha,
        cli.Description AS cliente, d.Description AS negocio, mo.Description AS descripcion,
        l.Description AS linea, sf.CodProductSubFamily AS subfamilia, trabajo.empleado
      FROM (SELECT CAST(@ofParciales AS xml) AS lista) p CROSS APPLY p.lista.nodes('/ofs/o') x(n)
      JOIN dbo.FACOrderSL o ON o.CodOrder=x.n.value('@p','varchar(25)') AND o.CodCompany='001'
      JOIN dbo.CPRManufacturingOrder mo ON mo.CodManufacturingOrder=x.n.value('@of','varchar(25)') AND mo.CodCompany='001'
      JOIN dbo.FACOrderLineSL l ON l.IDOrder=o.IDOrder AND l.IDManufacturingOrder=mo.IDManufacturingOrder
      LEFT JOIN dbo.FACCustomer cli ON cli.IDCustomer=o.IDCustomer
      LEFT JOIN dbo.FACCustomerDeliveryAddress d ON d.IDCustomerDeliveryAddress=o.IDCustomerDeliveryAddress
      LEFT JOIN dbo.STKArticle art ON art.IDArticle=l.IDArticle
      LEFT JOIN dbo.GENProductSubFamily sf ON sf.IDProductSubFamily=art.IDProductSubFamily
      OUTER APPLY (
        SELECT DISTINCT e.CodEmployee AS empleado
        FROM dbo.CPRImputationMO i
        JOIN dbo.GENEmployee e ON e.IDEmployee=i.IDEmployeeMachineTool
        WHERE i.IDManufacturingOrder=mo.IDManufacturingOrder AND i.ResourceType=1
      ) trabajo
    `);
    for (const fila of recordset) {
      const pedido = fila.pedido.trim();
      const datos = info.get(pedido);
      if (!datos || !parciales.get(pedido)?.ordenes.has(fila.orden.trim())) continue;
      fechas.set(pedido, fila.fecha?.getTime() ?? null);
      datos.cliente = fila.cliente?.trim() || null;
      datos.negocio = fila.negocio?.trim() || null;
      const familia = familiaDeTexto(fila.descripcion, null, { cliente: fila.cliente, subfamilia: fila.subfamilia });
      if (!datos.familias.includes(familia)) datos.familias.push(familia);
      for (const texto of [datos.cliente, fila.descripcion, fila.linea]) {
        if (texto) textos.get(pedido)?.add(normalizaBusqueda(texto));
      }
      if (fila.empleado?.trim()) personas.get(pedido)?.add(fila.empleado.trim());
    }
  }
  for (const [pedido, p] of parciales) {
    const fila: BaseHistorial = {
      pedido, nOf: p.ordenes.size, fechaPedido: fechas.get(pedido) ?? null, finalizada: Date.parse(p.at),
      tieneSeccion: true, pendienteSeccion: false, pendienteTotal: true,
      fechaEntrega: null, pendienteEntrega: true, trabajoAbierto: true, fechaEntregado: null,
    };
    base[seccion].push(fila);
    info.get(pedido)!.textos = [...(textos.get(pedido) ?? [])].join("\n");
  }
  return { at: Date.now(), base, info, personas };
}

/** Lo común a las dos formas de sacar la página: quién la pasó y, en una sola
 *  consulta para las 40, personas, tiempos y familias. */
async function completarPagina(
  filas: FilaPagina[],
  seccion: SeccionId,
  pasados: ReadonlyMap<string, PasoAProduccion>,
  parciales: ReadonlyMap<string, HistorialParcial>,
  familiasDisponibles?: string[],
  /** Cuántos pedidos tiene cada día de la consulta entera. Solo lo sabe la
   *  lista en memoria; la consulta SQL de respaldo no lo trae. */
  porDia?: Record<string, number>,
): Promise<{ pedidos: HistorialItem[]; hasMore: boolean; familias?: string[]; porDia?: Record<string, number> }> {
  const nombres = await nombresHistorial();
  const hasMore = filas.length > PAGE_SIZE;
  const items = filas.slice(0, PAGE_SIZE).map(filaAItem)
    .map((item) => anadirPasadoAt(item, parciales.get(item.pedido) ?? pasados.get(item.pedido), nombres));

  // Autores y familias se resuelven para la página ENTERA de una vez (ver
  // `extrasDePagina`): una query por pedido serían 40 idas y vueltas.
  const extras = await extrasDePagina(items.map((p) => p.pedido), seccion, parciales);
  const pedidos = items.map((p) => {
    const suyos = extras.get(p.pedido);
    if (!suyos) return p;
    return {
      ...p,
      ...(suyos.autores.length ? { autores: suyos.autores } : {}),
      ...(suyos.revisores.length ? { revisores: suyos.revisores } : {}),
      // Solo cuando CONSTA en CoordinaOT: con el rol deducido de las horas no
      // se marca nada (ver `HistorialItem.rolesRegistrados`).
      ...(suyos.registrados ? { rolesRegistrados: true } : {}),
      ...(suyos.familias.length ? { familias: suyos.familias } : {}),
      ...(suyos.trabajo ? { minutos: suyos.trabajo.minutos } : {}),
      ...(suyos.trabajo?.personas.length ? { personas: suyos.trabajo.personas } : {}),
      ...(suyos.trabajo?.otrosCentros ? { otrosCentros: suyos.trabajo.otrosCentros } : {}),
      ...(suyos.trabajo?.otrosMinutos ? { otrosMinutos: suyos.trabajo.otrosMinutos } : {}),
      ...(suyos.trabajo?.minutosConReloj ? { minutosConReloj: true } : {}),
    };
  });
  return {
    pedidos,
    hasMore,
    ...(familiasDisponibles ? { familias: familiasDisponibles } : {}),
    ...(porDia ? { porDia } : {}),
  };
}

/** Fila cruda del minutaje por pedido/orden/empleado (antes de agrupar). */
interface FilaExtra {
  tarea: string | null;
  descripcionTarea: string | null;
  centro: import("../historial-centros").CentroHistorialId;
  nombreEmpleado: string | null;
  pedido: string | null;
  orden: string | null;
  descripcion: string | null;
  empleado: string | null;
  minutos: number | null;
  /** Los dos que necesita `familiaDeTexto` para dar la misma familia que el
   *  tablero: el cliente (hay clientes que valen por una familia) y la
   *  subfamilia del artículo (que es la que agrupa de verdad). Sin ellos, el
   *  mismo pedido salía como "Suministro" en el Historial y como "Puertas" o
   *  "Assa Abloy" en el tablero. */
  cliente: string | null;
  subfamilia: string | null;
}

/** Autoría de las tareas de la sección seleccionada; sin tareas propias,
 *  de los demás centros. Prefiere el autor registrado en CoordinaOT y recurre
 *  al reparto de RPS para el histórico. Una sola consulta por página. */
interface ExtrasPedido {
  autores: string[];
  revisores: string[];
  /** Los roles salen del registro de CoordinaOT, no del reparto de horas. */
  registrados: boolean;
  familias: string[];
  trabajo?: TrabajoPedido;
}

async function extrasDePagina(
  pedidos: string[],
  seccion: SeccionId,
  parciales: ReadonlyMap<string, HistorialParcial>,
): Promise<Map<string, ExtrasPedido>> {
  const salida = new Map<string, ExtrasPedido>();
  if (pedidos.length === 0) return salida;
  const nombres = await nombresHistorial();

  const pool = await getPool();
  const req = pool.request();
  // Un parámetro por pedido (@a0, @a1…). Lo que se interpola en el SQL son los
  // NOMBRES de parámetro que genera este bucle, nunca los códigos: esos van
  // como valores por `request.input`.
  const marcas = pedidos.map((codigo, i) => {
    req.input(`a${i}`, codigo);
    return `@a${i}`;
  });

  // Autoría de la sección seleccionada, sin filtrar la lista de pedidos.
  // El LEFT JOIN a las
  // imputaciones es a propósito: una OF planteada con la web puede no tener ni
  // un minuto en RPS, y aun así hay que traerla para poder casar su autor
  // registrado por OF y tarea.
  const r = await req.query<FilaExtra>(`
    SELECT o.CodOrder AS pedido, mo.CodManufacturingOrder AS orden,
           mo.Description AS descripcion, t.CodMOTask AS tarea, t.Description AS descripcionTarea,
           cli.Description AS cliente, sf.CodProductSubFamily AS subfamilia,
           e.CodEmployee AS empleado, e.Description AS nombreEmpleado, SUM(i.ExecutionTime) AS minutos,
           CASE WHEN EXISTS (SELECT 1 FROM dbo.CPRMOResourceMachine rm WHERE rm.IDMOTask=t.IDMOTask AND rm.CodMOResourceMachine IN (${recursosSql(SECCIONES.ot)})) THEN 'ot'
                WHEN EXISTS (SELECT 1 FROM dbo.CPRMOResourceMachine rm WHERE rm.IDMOTask=t.IDMOTask AND rm.CodMOResourceMachine IN (${recursosSql(SECCIONES.diseno)})) THEN 'diseno'
                WHEN EXISTS (SELECT 1 FROM dbo.CPRMOResourceMachine rm WHERE rm.IDMOTask=t.IDMOTask AND rm.CodMOResourceMachine IN (${recursosSql(SECCIONES.impresion)})) THEN 'impresion'
                ELSE 'taller' END AS centro
    FROM dbo.FACOrderSL o
    JOIN dbo.FACOrderLineSL l ON l.IDOrder = o.IDOrder
    JOIN dbo.CPRManufacturingOrder mo
      ON mo.IDManufacturingOrder = l.IDManufacturingOrder AND mo.CodCompany = '001'
    JOIN dbo.CPRMOTask t ON t.IDManufacturingOrder = mo.IDManufacturingOrder
    LEFT JOIN dbo.FACCustomer cli ON cli.IDCustomer = o.IDCustomer
    -- Cliente y subfamilia cuelgan de lo que esta consulta ya recorre (el
    -- pedido de venta y su línea), así que salen sin traer ninguna fila nueva:
    -- son LEFT JOIN a tablas de catálogo, uno a uno.
    LEFT JOIN dbo.STKArticle art ON art.IDArticle = l.IDArticle
    LEFT JOIN dbo.GENProductSubFamily sf
      ON sf.IDProductSubFamily = art.IDProductSubFamily
    LEFT JOIN dbo.CPRImputationMO i
      ON i.IDMOTask = t.IDMOTask AND i.IDManufacturingOrder = mo.IDManufacturingOrder
      AND i.ResourceType = 1
    LEFT JOIN dbo.GENEmployee e ON e.IDEmployee = i.IDEmployeeMachineTool
    WHERE o.CodCompany = '001' AND o.CodOrder IN (${marcas.join(",")})
    GROUP BY o.CodOrder, mo.CodManufacturingOrder, mo.Description, t.IDMOTask, t.CodMOTask, t.Description,
             cli.Description, sf.CodProductSubFamily, e.CodEmployee, e.Description
  `);

  // Por pedido: minutos de cada persona, qué órdenes lo componen (las órdenes
  // son la llave para buscar el autor registrado, que va por OF) y sus familias.
  const minutos = new Map<string, Map<string, number>>();
  const minutosVistos = new Set<string>();
  const ordenes = new Map<string, Set<string>>();
  const familias = new Map<string, Set<string>>();
  const filasExtras = r.recordset.filter((fila) => {
    const parcial = parciales.get((fila.pedido ?? "").trim());
    return !parcial || parcial.ordenes.has((fila.orden ?? "").trim());
  }).map((fila) => ({ ...fila, centro: centroDeTareaHistorial(fila.centro, fila.descripcionTarea) }));
  const conSeccion = new Set(filasExtras.filter((fila) => fila.centro === seccion).map((fila) => fila.pedido?.trim()));
  // Nombre y primer apellido de quien imputó, con la misma resolución que la
  // ficha: el catálogo del equipo primero y el nombre de RPS si no está.
  const nombreDe = (fila: FilaExtra): string => {
    const cod = (fila.empleado ?? "").trim();
    if (!cod) return "";
    const id = operarioDeEmpleado(cod);
    return nombres.get(cod) || (id && nombres.get(id)) || nombreHistorial(fila.nombreEmpleado) || "";
  };
  // Tiempo, personas y centro de cada fila, con la misma regla que la autoría.
  const trabajo = resumirTrabajoPedidos(
    filasExtras.map((fila) => ({
      pedido: (fila.pedido ?? "").trim(),
      orden: (fila.orden ?? "").trim(),
      tarea: (fila.tarea ?? "").trim(),
      empleado: (fila.empleado ?? "").trim(),
      nombre: nombreDe(fila),
      centro: fila.centro,
      minutos: fila.minutos ?? 0,
    })),
    seccion,
  );
  for (const fila of filasExtras) {
    const pedido = (fila.pedido ?? "").trim();
    if (!pedido) continue;
    if (conSeccion.has(pedido) && fila.centro !== seccion) continue;

    const orden = (fila.orden ?? "").trim();
    if (orden) {
      const suyas = ordenes.get(pedido) ?? new Set<string>();
      if (fila.tarea) suyas.add(claveTareaHistorial(orden, fila.tarea));
      ordenes.set(pedido, suyas);
    }

    // Sin artículo (la familia ancha), pero SÍ con cliente y subfamilia: son
    // los dos que deciden hoy, y sin ellos el Historial daría familias
    // distintas de las del tablero para el mismo pedido.
    const suyasFam = familias.get(pedido) ?? new Set<string>();
    suyasFam.add(
      familiaDeTexto(fila.descripcion, null, {
        cliente: fila.cliente,
        subfamilia: fila.subfamilia,
      }),
    );
    familias.set(pedido, suyasFam);

    if (!fila.empleado) continue; // OF sin imputaciones: solo aporta su orden
    // El mismo minutaje llega una vez por LÍNEA de venta de la OF (ver
    // `resumirTrabajoPedidos`): se cuenta una sola vez, o el reparto que
    // decide el autor pesaría doble las OF con dos líneas.
    const claveMinuto = `${pedido}|${orden}|${(fila.tarea ?? "").trim()}|${fila.empleado.trim()}`;
    if (minutosVistos.has(claveMinuto)) continue;
    minutosVistos.add(claveMinuto);
    const codEmpleado = fila.empleado.trim();
    const idOperario = operarioDeEmpleado(codEmpleado);
    const nombre = nombres.get(codEmpleado) || (idOperario && nombres.get(idOperario)) || nombreHistorial(fila.nombreEmpleado);
    if (!nombre) continue;
    const porPersona = minutos.get(pedido) ?? new Map<string, number>();
    porPersona.set(nombre, (porPersona.get(nombre) ?? 0) + (fila.minutos ?? 0));
    minutos.set(pedido, porPersona);
  }

  // Lo fichado en Coordina que aún no está en RPS (de hoy, o de menos de un
  // minuto): la fila lo cuenta OF a OF, como la ficha (ver `minutosConReloj`).
  // RPS de la sección por OF, sin repetir el minutaje de una OF en dos líneas.
  const rpsPorOrden = new Map<string, Map<string, number>>();
  const vistosOrden = new Set<string>();
  for (const fila of filasExtras) {
    const pedido = (fila.pedido ?? "").trim();
    const orden = (fila.orden ?? "").trim();
    if (!conSeccion.has(pedido) || fila.centro !== seccion || !orden) continue;
    const suyas = rpsPorOrden.get(pedido) ?? new Map<string, number>();
    const clave = `${pedido}|${orden}|${(fila.tarea ?? "").trim()}|${(fila.empleado ?? "").trim()}`;
    const min = fila.empleado && !vistosOrden.has(clave) ? (fila.minutos ?? 0) : 0;
    vistosOrden.add(clave);
    suyas.set(orden, (suyas.get(orden) ?? 0) + min);
    rpsPorOrden.set(pedido, suyas);
  }
  const relojPorOrden = relojDeLasTareas(
    new Set([...rpsPorOrden.keys()].flatMap((pedido) => [...(ordenes.get(pedido) ?? [])])),
  );
  for (const [pedido, rps] of rpsPorOrden) {
    const t = trabajo.get(pedido);
    if (!t || t.otrosCentros) continue;
    const reloj = new Map([...rps.keys()].flatMap((orden) => {
      const min = relojPorOrden.get(orden);
      return min ? [[orden, min] as const] : [];
    }));
    if (reloj.size === 0) continue;
    const r = minutosConReloj(rps, reloj);
    if (r.conReloj) trabajo.set(pedido, { ...t, minutos: r.minutos, minutosConReloj: true });
  }

  const registrados = rolesRegistrados(nombres);
  for (const pedido of pedidos) {
    const suyas = [...(ordenes.get(pedido) ?? [])];
    const deLaWeb = [...new Set(suyas.flatMap((o) => registrados.autores.get(o) ?? []))];
    // Registrado gana: si de un pedido se plantearon 2 OFs con la web y 3 son
    // viejas, se enseña a quien consta, no una mezcla de dato y suposición.
    // Con los revisores, lo mismo: si hay autor registrado, el revisor es el
    // registrado (o ninguno), no uno deducido de las horas.
    const deducido = deLaWeb.length ? null : repartirPorTiempo(minutos.get(pedido));
    const autores = deLaWeb.length ? deLaWeb : (deducido?.autores ?? []);
    // Sin tareas de la sección, lo que se enseña es trabajo de otro centro
    // (casi siempre Taller), y ahí no hay revisión: deducir un "revisó" de las
    // horas de taller era inventarse un rol que no existe.
    const deOtroCentro = Boolean(trabajo.get(pedido)?.otrosCentros);
    const revisores = deOtroCentro
      ? []
      : (
          deLaWeb.length
            ? [...new Set(suyas.flatMap((o) => registrados.revisores.get(o) ?? []))]
            : (deducido?.revisores ?? [])
        ).filter((n) => !autores.includes(n));
    salida.set(pedido, {
      autores,
      revisores,
      registrados: deLaWeb.length > 0,
      familias: [...(familias.get(pedido) ?? [])],
      trabajo: trabajo.get(pedido),
    });
  }
  return salida;
}

/** Autores y revisores registrados en CoordinaOT, indexados por OF y tarea.
 *
 *  El overlay va por OF+tarea ("orden:codTarea") y la lista va por pedido, así
 *  que se conservan ambas claves para no mezclar autores entre secciones. Se lee
 *  entero de una vez — son pocas filas y vive en SQLite, igual que en
 *  los pases, así que no compensa filtrar por ids.
 *
 *  El revisor solo cuenta si la OF pasó de verdad por revisión (`revisada`):
 *  nombrarlo al mandarla a revisar no es haberla revisado. */
function rolesRegistrados(nombres: ReadonlyMap<string, string>): {
  autores: Map<string, string[]>;
  revisores: Map<string, string[]>;
} {
  const autores = new Map<string, string[]>();
  const revisores = new Map<string, string[]>();
  let overlay;
  try {
    // Todas las secciones: así los fichajes hechos en la web dentro de Impresión
    // también salen con autor en el Historial.
    const todas = (Object.keys(SECCIONES) as SeccionId[]).map((s) => leerOverlay(s).ofs);
    overlay = { ofs: new Map(todas.flatMap((m) => [...m])) };
  } catch (e) {
    // Como en `anadirDesgloseRol`: el historial vive de RPS, y si nuestra BD
    // local falla se sirve sin autor antes que devolver un error.
    console.error("[historial] no se pudo leer el overlay:", e);
    return { autores, revisores };
  }
  const anota = (mapa: Map<string, string[]>, clave: string, id: string | null | undefined) => {
    const nombre = id ? nombres.get(id) : undefined;
    if (!nombre) return; // Si no lo conocemos, se resolverá por la imputación de RPS.
    const suyos = mapa.get(clave) ?? [];
    if (!suyos.includes(nombre)) suyos.push(nombre);
    mapa.set(clave, suyos);
  };
  for (const [ofId, cambio] of overlay.ofs) {
    const partes = partirOfId(ofId);
    if (!partes) continue;
    const clave = claveTareaHistorial(partes.of, partes.numope);
    anota(autores, clave, cambio.autorId);
    if (cambio.revisada) anota(revisores, clave, cambio.revisorId);
  }
  return { autores, revisores };
}

/** Autocompletar de cliente: hasta 20 nombres distintos (histórico de OT
 *  finalizadas) que contengan `q`. Verificado en vivo: ~0.5 s (query con el
 *  join FinOT, coherente con `leerHistorialPagina`); no hizo falta simplificar
 *  a FACCustomer directo (esa variante devuelve duplicados sin GROUP BY). */
export async function leerClientesHistorial(q: string): Promise<string[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  if (ES_MOCK) {
    const t = term.toLowerCase();
    return [...new Set(PEDIDOS.map((p) => p.cliente))]
      .filter((c) => c.toLowerCase().includes(t))
      .sort()
      .slice(0, 20);
  }
  const pool = await getPool();
  const r = await pool
    .request()
    .input("q", `%${term}%`)
    .query<{ cliente: string | null }>(`
      -- Las mismas dos fuentes que la lista, para que el autocompletado no se
      -- deje fuera al cliente de un pedido rescatado.
      ;WITH FinOT AS (
        SELECT DISTINCT orden FROM (
          SELECT e.orden FROM dbo.tgm_estadosof_olanet e WHERE e.idestadoof = 3
          UNION ALL
          SELECT u.orden FROM (${RESCATE_SIN_FIN_DE_FASE}) u
        ) t
      )
      SELECT TOP 20 cli.Description AS cliente
      FROM FinOT f
      JOIN dbo.CPRManufacturingOrder mo ON mo.CodManufacturingOrder=f.orden AND mo.CodCompany='001'
      JOIN dbo.FACOrderLineSL l ON l.IDManufacturingOrder=mo.IDManufacturingOrder
      JOIN dbo.FACOrderSL o ON o.IDOrder=l.IDOrder AND o.CodCompany='001'
      JOIN dbo.FACCustomer cli ON cli.IDCustomer=o.IDCustomer
      WHERE cli.Description LIKE @q
      GROUP BY cli.Description
      ORDER BY cli.Description
    `);
  return r.recordset.map((x) => (x.cliente ?? "").trim()).filter(Boolean);
}

/** Fila cruda del material, su reserva viva y las notas de cada OF del pedido. */
interface FilaMaterial extends MaterialCrudo {
  orden: string | null;
  notas: string | null;
}

/** Material de cada OF del pedido —lo apartado y lo apuntado— y las notas que
 *  le dejó Producción, por orden.
 *
 *  DOS fuentes, con preferencia por la reserva, que es lo que se pidió:
 *   1. `STKStockReserve` — lo que sigue APARTADO en el almacén. Es el dato
 *      bueno mientras existe, porque dice lo que se separó de verdad.
 *   2. `CPRMOMaterial` — lo que Oficina Técnica APUNTÓ en la OF al plantear.
 *      Es lo que queda cuando la reserva ya se consumió.
 *
 *  Por dónde cuelga la reserva, VERIFICADO contra RPS (08/2026) y no supuesto:
 *  `STKStockReserve.IDItem` es un id polimórfico y `ItemType` dice de qué. Con
 *  `ItemType = 5` (241 de las 256 filas de la tabla) los 241 casan con
 *  `CPRMOMaterial.IDMOMaterial`, sin una sola huérfana; de ahí se sube por
 *  `IDMOTask` a la tarea y a la OF. Las otras 15 filas son `ItemType = 2` y
 *  casan con `FACOrderLineSL.IDOrderLine`: son reservas de línea de VENTA, no
 *  de material de OF. Por eso el filtro por tipo no es decorativo.
 *
 *  Es una tabla VIVA —la reserva se borra al consumir el material—, así que en
 *  el histórico queda poco: de las 36 918 OF de OT ya finalizadas, 140
 *  conservan reserva (el 0,4 %) y 14 419 conservan material apuntado (el 39 %).
 *  Se traen las dos igualmente porque en un pedido RECIÉN cerrado la reserva sí
 *  está, y ahí es el dato que se quiere ver.
 *
 *  La reserva va como SUBCONSULTA con `SUM` y no como JOIN a propósito: un mismo
 *  material puede tener VARIAS reservas. Son 5 materiales en toda la BD, y las
 *  suyas salen de dos lotes de stock distintos (`IDStock` distinto) y suman
 *  exactamente lo apuntado en los 5 casos: 30 + 60 de una lona de 90, 5 + 200 de
 *  una de 205, 55,1 + 21,9 de una de 77… Un JOIN duplicaría esa línea de
 *  material; con `SUM` sale una fila por material, exactamente las mismas que
 *  antes de traer las reservas — verificado en vivo: 72 filas antes y 72 después
 *  en AR.26.03631, 141 y 141 en AR.26.03201.
 *
 *  Se cogen los materiales de TODAS las tareas de la OF, no solo las de OT,
 *  igual que hace la query de reservas del tablero: el criterio es "qué lleva
 *  esta OF", no "qué apuntó Oficina Técnica".
 *
 *  Las notas (`CPRManufacturingOrder.Notes`, "BELEN AB - FINALIZO OP. 10") van
 *  en la misma query porque son de la misma tabla y salen gratis. Son raras —
 *  36 de las 579 OF de la serie 023 — pero cuando están dicen algo.
 *
 *  Coste de traer las reservas, medido en vivo (08/2026, 3 pasadas alternas por
 *  pedido, en régimen): AR.26.03201 (141 materiales, 57 reservados) 21-22 ms
 *  antes y 24-26 ms después; AR.26.03631 (37 materiales) 17-20 y 19-20;
 *  AR.26.03453 17-18 y 19-21. La tabla tiene 256 filas: buscar en ella sale
 *  prácticamente gratis. */
async function leerMaterialesPedido(
  pedido: string,
): Promise<Map<string, { materiales: MaterialOF[]; notas: string }>> {
  const salida = new Map<string, { materiales: MaterialOF[]; notas: string }>();
  if (ES_MOCK) return salida;

  const pool = await getPool();
  const r = await pool
    .request()
    .input("pedido", pedido)
    .query<FilaMaterial>(`
      SELECT mo.CodManufacturingOrder AS orden, mo.Notes AS notas,
             m.Description AS material, m.Quantity AS cantidad,
             (SELECT SUM(r.Quantity) FROM dbo.STKStockReserve r
              WHERE r.IDItem = m.IDMOMaterial AND r.ItemType = 5) AS reservado
      FROM dbo.CPRManufacturingOrder mo
      LEFT JOIN dbo.CPRMOTask tm ON tm.IDManufacturingOrder = mo.IDManufacturingOrder
      LEFT JOIN dbo.CPRMOMaterial m ON m.IDMOTask = tm.IDMOTask
      WHERE mo.CodCompany = '001'
        AND EXISTS (
          SELECT 1 FROM dbo.FACOrderLineSL l
          JOIN dbo.FACOrderSL o ON o.IDOrder = l.IDOrder AND o.CodCompany = '001'
          WHERE l.IDManufacturingOrder = mo.IDManufacturingOrder AND o.CodOrder = @pedido
        )
    `);

  for (const fila of r.recordset) {
    const orden = (fila.orden ?? "").trim();
    if (!orden) continue;
    const suyo = salida.get(orden) ?? { materiales: [], notas: "" };
    if (!suyo.notas) suyo.notas = (fila.notas ?? "").trim();

    // El LEFT JOIN trae una fila por OF aunque no lleve material: entonces
    // `material` y `cantidad` vienen a null y no hay nada que apuntar.
    if (fila.material !== null || fila.cantidad !== null) {
      // El formato y la preferencia reserva/material viven en `aMaterialOF`,
      // que es lógica pura y está bajo test.
      suyo.materiales.push(aMaterialOF(fila));
    }
    salida.set(orden, suyo);
  }
  return salida;
}

interface FilaGastado {
  orden: string | null;
  material: string | null;
  codigo: string | null;
  gastado: number | null;
  ultima_salida: Date | null;
}

/** Lo que salió de verdad del almacén para las OF de este pedido
 *  (`CPRImputationMaterialMO`), agrupado por OF y material. Va por el índice
 *  `IXP_CPRImputationMaterialMO1 (CodCompany, IDManufacturingOrder,
 *  ImputationDate)`. Sin `SUM(CostAmountReal)`: es coste de almacén (margen)
 *  y la ficha no enseña dinero. Ver material-gastado.md §4.
 *
 *  El `HAVING` esconde las devoluciones ENTERAS (neto cero); un neto negativo
 *  se deja pasar tal cual, con su signo — es la única forma honesta de
 *  contarlo sin inventar una columna de "desvío" que no existe (IDMOMaterial
 *  vacío en el 95,4 % de los apuntes de 2026: no se puede casar con lo
 *  asignado línea a línea). */
export async function leerMaterialGastadoPedido(
  pedido: string,
): Promise<Record<string, MaterialGastadoOF[]>> {
  const salida: Record<string, MaterialGastadoOF[]> = {};
  if (ES_MOCK) return salida;

  const pool = await getPool();
  const r = await pool
    .request()
    .input("pedido", sql.VarChar(25), pedido)
    .query<FilaGastado>(`
      SELECT mo.CodManufacturingOrder AS orden,
             COALESCE(NULLIF(LTRIM(RTRIM(i.Description)), ''), art.Description) AS material,
             art.CodArticle        AS codigo,
             SUM(i.Quantity)       AS gastado,
             MAX(i.ImputationDate) AS ultima_salida
      FROM dbo.CPRImputationMaterialMO i
      JOIN dbo.CPRManufacturingOrder mo
        ON mo.IDManufacturingOrder = i.IDManufacturingOrder
      LEFT JOIN dbo.STKArticle art ON art.IDArticle = i.IDArticle
      WHERE i.CodCompany = '001'
        AND EXISTS (
          SELECT 1 FROM dbo.FACOrderLineSL l
          JOIN dbo.FACOrderSL o ON o.IDOrder = l.IDOrder AND o.CodCompany = '001'
          WHERE l.IDManufacturingOrder = i.IDManufacturingOrder
            AND o.CodOrder = @pedido)
      GROUP BY mo.CodManufacturingOrder,
               COALESCE(NULLIF(LTRIM(RTRIM(i.Description)), ''), art.Description),
               art.CodArticle
      HAVING SUM(i.Quantity) <> 0
      ORDER BY orden, material
    `);

  for (const fila of r.recordset) {
    const orden = (fila.orden ?? "").trim();
    if (!orden) continue;
    const lista = salida[orden] ?? (salida[orden] = []);
    lista.push({
      material: (fila.material ?? "").trim() || "(material sin nombre)",
      codigo: (fila.codigo ?? "").trim(),
      gastado: fila.gastado ?? 0,
      ultimaSalida: fila.ultima_salida ? fila.ultima_salida.toISOString().slice(0, 10) : null,
    });
  }
  return salida;
}

/** Lo que Compras pidió para cada OF del pedido, con cuándo se esperaba y
 *  cuándo llegó de verdad (el último albarán del proveedor). La misma lectura
 *  que la vista de Producción (`vista-belen-db.ts`), por pedido. Va con el
 *  gastado, en la ruta con sesión: la consulta pública no la ve. */
export async function leerComprasPedido(pedido: string): Promise<Record<string, CompraOF[]>> {
  const salida: Record<string, CompraOF[]> = {};
  if (ES_MOCK) return salida;

  const pool = await getPool();
  const r = await pool
    .request()
    .input("pedido", sql.VarChar(25), pedido)
    .query<{
      orden: string | null;
      articulo: string | null;
      pedida: number | null;
      recibida: number | null;
      fechaPedido: Date | null;
      estimada: Date | null;
      llego: Date | null;
      proveedor: string | null;
    }>(`
      WITH ofs AS (
        SELECT DISTINCT mo.IDManufacturingOrder AS id, mo.CodManufacturingOrder AS cod
        FROM dbo.FACOrderSL o
        JOIN dbo.FACOrderLineSL fl ON fl.IDOrder = o.IDOrder
        JOIN dbo.CPRManufacturingOrder mo
          ON mo.IDManufacturingOrder = fl.IDManufacturingOrder AND mo.CodCompany = '001'
        WHERE o.CodCompany = '001' AND o.CodOrder = @pedido
      )
      SELECT ofs.cod AS orden,
             CAST(l.Description AS varchar(300)) AS articulo,
             l.Quantity AS pedida, l.ReceivedQuantity AS recibida,
             po.OrderDate AS fechaPedido, l.ReceptionDate AS estimada,
             alb.llego, prov.Description AS proveedor
      FROM ofs
      JOIN dbo.PUROrderLine l ON l.IDManufacturingOrder = ofs.id AND l.CodCompany = '001'
      JOIN dbo.PUROrder po ON po.IDOrder = l.IDOrder
      LEFT JOIN dbo.PURSupplier prov ON prov.IDSupplier = po.IDSupplier
      OUTER APPLY (
        SELECT MAX(dn.DeliveryNoteDate) AS llego
        FROM dbo.PURDeliveryNoteLine dl
        JOIN dbo.PURDeliveryNote dn ON dn.IDDeliveryNote = dl.IDDeliveryNote
        -- PURDeliveryNoteLine no tiene índice por IDOrderLine (351 114
        -- filas): buscando solo por ella, 2,5-5 s por pedido. Por
        -- (CodCompany, IDArticle) sí lo tiene. Las compras sin artículo
        -- (lacado, portes) se quedan sin fecha de llegada: «recibido».
        WHERE dl.CodCompany = '001' AND dl.IDArticle = l.IDArticle
          AND dl.IDOrderLine = l.IDOrderLine
      ) alb
      ORDER BY orden, po.OrderDate
    `);

  const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : undefined);
  for (const f of r.recordset) {
    const orden = (f.orden ?? "").trim();
    if (!orden) continue;
    (salida[orden] ??= []).push({
      articulo: (f.articulo ?? "").trim() || "(artículo sin nombre)",
      pedida: Number(f.pedida) || 0,
      recibida: Number(f.recibida) || 0,
      fechaPedido: dia(f.fechaPedido),
      estimada: dia(f.estimada),
      llego: dia(f.llego),
      proveedor: (f.proveedor ?? "").trim() || undefined,
    });
  }
  return salida;
}

/** Qué se vendió en cada OF del pedido: el texto de su línea de venta
 *  (`FACOrderLineSL.Comment`), con medidas y acabados. El mismo que lee el
 *  tablero (ver `detalleVenta` en rps.ts) y con la misma regla: una OF que
 *  cuelga de varias líneas junta los textos distintos, sin repetir. */
async function leerDetallesVentaPedido(pedido: string): Promise<Map<string, string>> {
  const salida = new Map<string, string>();
  if (ES_MOCK) return salida;
  const pool = await getPool();
  const r = await pool
    .request()
    .input("pedido", sql.VarChar(25), pedido)
    .query<{ orden: string | null; detalle: string | null }>(`
      SELECT mo.CodManufacturingOrder AS orden, l.Comment AS detalle
      FROM dbo.FACOrderLineSL l WITH (NOLOCK)
      JOIN dbo.FACOrderSL o WITH (NOLOCK) ON o.IDOrder = l.IDOrder AND o.CodCompany = '001'
      JOIN dbo.CPRManufacturingOrder mo WITH (NOLOCK)
        ON mo.IDManufacturingOrder = l.IDManufacturingOrder AND mo.CodCompany = '001'
      WHERE o.CodOrder = @pedido
    `);
  const textos = new Map<string, Set<string>>();
  for (const f of r.recordset) {
    const orden = (f.orden ?? "").trim();
    const texto = (f.detalle ?? "").replace(/\s+/g, " ").trim();
    if (!orden || !texto) continue;
    textos.set(orden, (textos.get(orden) ?? new Set<string>()).add(texto));
  }
  for (const [orden, suyos] of textos) salida.set(orden, [...suyos].join(" · "));
  return salida;
}

export async function leerHistorialPedido(pedido: string): Promise<HistorialOF[]> {
  if (ES_MOCK) return detalleMock(pedido);
  const nombres = await nombresHistorial();

  const pool = await getPool();
  // Clasificar la TAREA antes de sumar. EXISTS no multiplica las imputaciones
  // cuando RPS tiene varios recursos de máquina asignados a una misma tarea.
  // Materiales y líneas de venta tampoco se unen al minutaje por ese motivo.
  const [r, extrasOF, ventas] = await Promise.all([
    pool.request().input("pedido", pedido).query<FilaTiempoCentro>(`
      WITH Tareas AS (
        SELECT mo.IDManufacturingOrder, mo.CodManufacturingOrder AS orden,
               mo.Description AS descripcion, t.IDMOTask, t.CodMOTask AS tarea,
               t.Description AS descripcionTarea, t.[Order] AS ordenRuta,
               CASE
                 WHEN EXISTS (SELECT 1 FROM dbo.CPRMOResourceMachine rm
                   WHERE rm.IDMOTask = t.IDMOTask
                     AND rm.CodMOResourceMachine IN (${recursosSql(SECCIONES.ot)})) THEN 'ot'
                 WHEN EXISTS (SELECT 1 FROM dbo.CPRMOResourceMachine rm
                   WHERE rm.IDMOTask = t.IDMOTask
                     AND rm.CodMOResourceMachine IN (${recursosSql(SECCIONES.diseno)})) THEN 'diseno'
                 -- Después de Diseño: lo que lleve su mesa sigue siendo suyo.
                 WHEN EXISTS (SELECT 1 FROM dbo.CPRMOResourceMachine rm
                   WHERE rm.IDMOTask = t.IDMOTask
                     AND rm.CodMOResourceMachine IN (${recursosSql(SECCIONES.impresion)})) THEN 'impresion'
                 ELSE 'taller'
               END AS centro
        FROM dbo.CPRManufacturingOrder mo
        LEFT JOIN dbo.CPRMOTask t ON t.IDManufacturingOrder = mo.IDManufacturingOrder
        WHERE mo.CodCompany = '001' AND EXISTS (
          SELECT 1 FROM dbo.FACOrderLineSL l
          JOIN dbo.FACOrderSL o ON o.IDOrder = l.IDOrder AND o.CodCompany = '001'
          WHERE l.IDManufacturingOrder = mo.IDManufacturingOrder AND o.CodOrder = @pedido
        )
      )
      SELECT t.orden, t.descripcion, t.centro, t.tarea, t.descripcionTarea, t.ordenRuta,
             e.CodEmployee AS empleado, e.Description AS nombreEmpleado, SUM(i.ExecutionTime) AS minutos,
             MIN(i.ImputationDate) AS desde, MAX(i.ImputationDate) AS hasta
      FROM Tareas t
      LEFT JOIN dbo.CPRImputationMO i
        ON i.IDMOTask = t.IDMOTask AND i.IDManufacturingOrder = t.IDManufacturingOrder
        AND i.ResourceType = 1
      LEFT JOIN dbo.GENEmployee e ON e.IDEmployee = i.IDEmployeeMachineTool
      GROUP BY t.orden, t.descripcion, t.centro, t.tarea, t.descripcionTarea, t.ordenRuta, e.CodEmployee, e.Description
    `),
    leerMaterialesPedido(pedido),
    // Que falle esto no deja la ficha sin tiempos: sin texto de venta, y ya.
    leerDetallesVentaPedido(pedido).catch(() => new Map<string, string>()),
  ]);

  const filas = r.recordset.map((fila) => ({
    ...fila, centro: centroDeTareaHistorial(fila.centro, fila.descripcionTarea ?? null),
  }));
  const nombresRps = new Map(filas.filter((f) => f.empleado?.trim() && f.nombreEmpleado?.trim())
    .map((f) => [f.empleado!.trim(), f.nombreEmpleado!.trim()]));
  const ofs = agruparTiemposPorCentro(filas, (codigo) => {
    const id = operarioDeEmpleado(codigo);
    return nombres.get(codigo) || (id && nombres.get(id)) || nombreHistorial(nombresRps.get(codigo));
  });
  // Los roles locales se sumaban por OF entera: con dos secciones en una OF,
  // eso atribuiría también el fichaje de Diseño al bloque de OT (y viceversa).
  // Limitar por tarea, no por la sección habitual de quien fichó.
  for (const centro of Object.keys(SECCIONES) as SeccionId[]) {
    const tareas = new Set(filas
      .filter((f) => f.centro === centro && f.orden && f.tarea)
      .map((f) => claveTareaHistorial(f.orden!, f.tarea!)));
    const conRoles = anadirDesgloseRol(ofs.filter((of) => of.centro === centro), tareas, nombres);
    for (const of of conRoles) {
      const index = ofs.findIndex((o) => o.centro === centro && o.codigo === of.codigo);
      // Donde nadie revisa (Diseño, Impresión) no se deducen papeles: con las
      // horas de RPS, quien echó menos tiempo salía de «Revisor», y en Diseño
      // era quien cortó el vinilo (Iván, 27/10/2026, AR.26.05157). Allí cada
      // tarea dice solo quién y cuánto; el autor registrado en Coordina sigue.
      ofs[index] = SECCIONES[centro].sinRevision
        ? of
        : deducirRoles(of, new Map(of.personas?.map((p) => [p.nombre, p.min])));
    }
  }
  for (const of of ofs) {
    const extras = extrasOF.get(of.codigo);
    if (extras?.materiales.length) of.materiales = extras.materiales;
    if (extras?.notas) of.notasProduccion = extras.notas;
    const venta = ventas.get(of.codigo);
    if (venta) of.detalleVenta = venta;
  }
  return ofs;
}

/** Un documento tal y como lo guarda RPS: descripción + ruta al share. La ruta
 *  es de uso interno del servidor y NO se manda al cliente (ver `DocumentoRps`). */
export interface DocumentoRpsCrudo {
  descripcion: string;
  ruta: string;
  /** Qué es, cuando no se puede deducir de la carpeta. Las fotos de una
   *  instalación y las de un mantenimiento están en la MISMA carpeta del share
   *  (SAT\RECIBIDOS\OM); lo que las distingue es el tipo de la asistencia que
   *  las trajo, y eso solo lo sabe quien hace la consulta. */
  clase?: string;
}

/** Documentos que RPS tiene colgados de un pedido y de sus OF, en orden
 *  ESTABLE.
 *
 *  RPS no guarda ficheros en la BD: `GENEntityDocument` es una tabla de
 *  enlaces (entidad → ruta del share). Los del pedido cuelgan de `OrderSL` y
 *  los de la OF de `ManufacturingOrder`, y son cosas distintas: del pedido
 *  salen el planteamiento, el presupuesto, la rotulación y las fotos; de la OF,
 *  su PDF de taller.
 *
 *  El orden estable es un REQUISITO, no un detalle: la URL con la que se sirve
 *  cada fichero es su posición en esta lista, así que el detalle y la descarga
 *  tienen que ver exactamente lo mismo. Por eso ordena por el id del enlace y
 *  por eso la ruta de descarga llama a esta misma función en vez de repetir la
 *  query.
 *
 *  Verificado en vivo (08/2026): 3960 de los 3962 pedidos AR.26 llevan algún
 *  documento; 18 975 ya descontados los repetidos, 4,8 por pedido de media.
 *  La media engaña un poco: los adjuntos de OF son uno POR OF, así que un
 *  pedido de 12 OFs se planta en 12 documentos él solo (AR.26.03453).
 *
 *  GUARDADA UN MINUTO por pedido (12/11/2026, «los documentos son lo más
 *  lento de la web»): cada miniatura y cada documento que se abre resuelve su
 *  índice contra esta lista, así que un pedido con 23 documentos lanzaba 23
 *  veces la misma consulta a la vez. Ahora es una, y las que llegan mientras
 *  está en marcha esperan a esa. Un documento recién colgado en RPS tarda
 *  como mucho un minuto en salir. */
export async function leerDocumentosPedido(pedido: string): Promise<DocumentoRpsCrudo[]> {
  if (ES_MOCK) return [];
  const clave = pedido.trim().toUpperCase();
  const guardada = documentosGuardados.get(clave);
  if (guardada && Date.now() - guardada.at < VIDA_DOCUMENTOS_MS) return guardada.docs;
  let enCurso = documentosEnCurso.get(clave);
  if (!enCurso) {
    enCurso = consultarDocumentosPedido(clave)
      .then((docs) => {
        documentosGuardados.delete(clave);
        documentosGuardados.set(clave, { at: Date.now(), docs });
        if (documentosGuardados.size > MAX_PEDIDOS_DOCUMENTOS) documentosGuardados.delete(documentosGuardados.keys().next().value!);
        return docs;
      })
      .finally(() => documentosEnCurso.delete(clave));
    documentosEnCurso.set(clave, enCurso);
  }
  return enCurso;
}

const VIDA_DOCUMENTOS_MS = 60_000;
const MAX_PEDIDOS_DOCUMENTOS = 300;
const documentosGuardados = new Map<string, { at: number; docs: DocumentoRpsCrudo[] }>();
const documentosEnCurso = new Map<string, Promise<DocumentoRpsCrudo[]>>();

/** Solo para los tests: que uno no herede la lista guardada por otro. */
export function olvidarDocumentosGuardados(): void {
  documentosGuardados.clear();
  documentosEnCurso.clear();
}

async function consultarDocumentosPedido(pedido: string): Promise<DocumentoRpsCrudo[]> {
  const pool = await getPool();
  const r = await pool
    .request()
    // Tipado como la columna (varchar): sin tipo, SQL Server compara en
    // nvarchar y puede dejar de usar el índice (ver parametros-sql-varchar).
    .input("pedido", sql.VarChar(25), pedido)
    .query<{ descripcion: string | null; ruta: string | null; clase: string | null }>(`
      ;WITH Docs AS (
        SELECT 1 AS fuente, CAST(ed.IDEntityDocument AS varchar(50)) AS id,
               ed.Description AS descripcion, ed.Path AS ruta, NULL AS clase
        FROM dbo.FACOrderSL o
        JOIN dbo.GENEntityDocument ed
          ON ed.EntityID = o.IDOrder AND ed.EntityType = 'OrderSL'
        WHERE o.CodCompany = '001' AND o.CodOrder = @pedido
        UNION ALL
        SELECT 1, CAST(ed.IDEntityDocument AS varchar(50)), ed.Description, ed.Path, NULL
        FROM dbo.CPRManufacturingOrder mo
        JOIN dbo.GENEntityDocument ed
          ON ed.EntityID = mo.IDManufacturingOrder AND ed.EntityType = 'ManufacturingOrder'
        WHERE mo.CodCompany = '001' AND EXISTS (
          SELECT 1 FROM dbo.FACOrderLineSL l
          JOIN dbo.FACOrderSL o ON o.IDOrder = l.IDOrder AND o.CodCompany = '001'
          WHERE l.IDManufacturingOrder = mo.IDManufacturingOrder AND o.CodOrder = @pedido)

        -- Las fotos de las órdenes de mantenimiento del pedido. La tabla de
        -- enlaces solo trae las de ALGUNAS: AR.26.03914 enseñaba las seis de
        -- una orden y se dejaba fuera siete de otras dos del mismo pedido.
        UNION ALL
        SELECT 2, '', ISNULL(fo.DescripcionFoto, ''), fo.Foto, NULL
        FROM dbo.TGM_FOTOS_OLANET fo
        WHERE fo.CodCompany = '001' AND fo.Pedido = @pedido

      )
      -- Por fuente y luego por id: primero lo que RPS tiene enlazado (que es lo
      -- que ya se venía viendo, en su orden de siempre) y detrás las fotos.
      SELECT descripcion, ruta, clase FROM Docs ORDER BY fuente, id
    `);

  // Se deduplica por NOMBRE DE FICHERO y no por ruta: la misma foto llega por
  // dos caminos con la ruta escrita distinta —una tabla la guarda como
  // file://\\192.168.0.128\RPS\SAT\… y la otra como http://192.168.0.128/SAT/…—
  // y comparando rutas saldría dos veces. De AR.26 son 3168 fotos repetidas.
  const vistos = new Set<string>();
  const salida: DocumentoRpsCrudo[] = [];
  const anadir = (fila: { descripcion: string | null; ruta: string | null; clase?: string | null }) => {
    const ruta = rutaDeShare((fila.ruta ?? "").trim());
    if (!ruta) return;
    const clave = archivoDeRuta(ruta).toLowerCase();
    if (vistos.has(clave)) return;
    vistos.add(clave);
    salida.push({
      descripcion: (fila.descripcion ?? "").trim(),
      ruta,
      ...(fila.clase ? { clase: fila.clase } : {}),
    });
  };

  for (const fila of r.recordset) anadir(fila);
  // Y al final las de la app de instaladores, que van por su cuenta (ver
  // `fotosDeVisita`). Detrás de lo demás a propósito: son el remate del trabajo,
  // no lo que se viene a buscar al abrir un pedido.
  for (const foto of await fotosDeVisita(pedido)) anadir(foto);
  return salida;
}

/** La ruta del share correspondiente a lo que guarde RPS.
 *
 *  La app de monitorización apunta a la MISMA carpeta por HTTP
 *  (`http://192.168.0.128/SAT/RECIBIDOS/OM/x.jpg`) que el resto de RPS por el
 *  share (`file://\\192.168.0.128\RPS\SAT\RECIBIDOS\OM\x.jpg`): el servidor web
 *  de esa máquina publica el share. Se traduce a la forma de share para que la
 *  foto la sirva la MISMA ruta con las mismas comprobaciones que todo lo demás
 *  —`segmentosEnShare` y su lista de lo que se puede leer— en vez de abrir un
 *  proxy HTTP nuevo, que sería otra puerta que vigilar.
 *
 *  Lo que no sea de esa máquina se deja como viene: ya se rechaza más adelante. */
function rutaDeShare(ruta: string): string {
  const m = /^https?:\/\/192\.168\.0\.128\/(.+)$/i.exec(ruta);
  if (!m) return ruta;
  return `file://\\\\192.168.0.128\\RPS\\${decodeURI(m[1]).replace(/\//g, "\\")}`;
}

/** Los documentos del pedido tal y como los ve el CLIENTE: sin la ruta del
 *  share y con la URL que los sirve.
 *
 *  El índice de la URL es la posición en `leerDocumentosPedido`, que es quien
 *  garantiza el orden estable. Se asigna ANTES de mirar si el documento se
 *  puede servir, para que el número siga cuadrando con la lista del servidor
 *  aunque alguno se quede sin enlace.
 *
 *  Sin URL van los que no son un fichero del archivo (`gdoc://`, discos ajenos):
 *  se quedan en la lista con su descripción, pero no como enlace, para no
 *  enseñar algo que va a dar 404 siempre. */
export function aDocumentosDelCliente(
  pedido: string,
  crudos: DocumentoRpsCrudo[],
): DocumentoRps[] {
  return crudos.map((d, i) => ({
    descripcion: d.descripcion,
    archivo: archivoDeRuta(d.ruta),
    // La que traiga la consulta manda sobre la carpeta: las fotos de una
    // instalación y las de un mantenimiento viven en la misma y solo se
    // distinguen por el aviso que las trajo.
    clase: d.clase ?? claseDeDocumento(d.ruta),
    url: segmentosEnShare(d.ruta)
      ? `/api/historial/${encodeURIComponent(pedido)}/documento/${i}-${huellaDocumento(d.ruta)}`
      : null,
  }));
}

/** Los documentos de un pedido listos para el cliente, sin pasar por el
 *  detalle entero del Historial.
 *
 *  Lo usa la ficha del pedido VIVO: las fotos, la rotulación y el
 *  planteamiento hacen falta MIENTRAS se trabaja el pedido, no solo cuando ya
 *  está cerrado. Antes había que esperar a que llegara al Historial para
 *  verlos, que es justo cuando ya no sirven para trabajar.
 *
 *  Es la MISMA lista y el MISMO orden que el Historial —llama a las mismas dos
 *  funciones—, y eso es un requisito y no una comodidad: la URL de cada
 *  documento es su POSICIÓN en esta lista, así que dos listas distintas
 *  servirían ficheros cruzados. */
export async function documentosDePedido(pedido: string): Promise<DocumentoRps[]> {
  return aDocumentosDelCliente(pedido, await leerDocumentosPedido(pedido));
}

/** El documento nº `indice` del pedido, con su ruta al share, o null si ese
 *  pedido no tiene tantos.
 *
 *  Existe para que la ruta que sirve el fichero resuelva el índice EN EL
 *  SERVIDOR contra la lista real del pedido. El cliente manda un número y nada
 *  más: nunca una ruta, ni un nombre de fichero, ni un trozo de ninguno de los
 *  dos. Así no hay parámetro suyo que pueda acabar dentro de una ruta de disco,
 *  que es de donde salen los path traversal. */
export async function documentoDePedido(
  pedido: string,
  clave: string,
): Promise<DocumentoRpsCrudo | null> {
  if (!CLAVE_DOCUMENTO_RE.test(clave)) return null;
  return elegirDocumento(await leerDocumentosPedido(pedido), clave);
}

/** Huella corta de la ruta de un documento: va en su URL junto a la posición.
 *
 *  La posición sola no basta (19/10/2026): cuando RPS cuelga un documento
 *  nuevo, la lista se corre y la misma URL pasa a ser otro fichero. En
 *  AR.26.04748 la «version 1» del planteamiento entró delante del presupuesto,
 *  y quien ya había abierto el presupuesto en ese sitio veía el presupuesto al
 *  pinchar en el planteamiento. Con la huella, cada URL es de UN fichero. */
export function huellaDocumento(ruta: string): string {
  return createHash("sha1").update(ruta.toLowerCase()).digest("hex").slice(0, 10);
}

/** «3» (direcciones de antes) o «3-a1b2c3d4e5». Nada más: ni rutas ni nombres. */
export const CLAVE_DOCUMENTO_RE = /^(\d{1,3})(?:-([0-9a-f]{10}))?$/;

/** El documento que nombra la clave, o null.
 *
 *  Con huella manda la HUELLA: si en esa posición hay otro fichero (la lista se
 *  ha corrido), se busca el suyo en el resto; si ya no está, null — mejor un
 *  404 que servir otro documento. Sin huella, la posición, como antes. */
export function elegirDocumento<D extends { ruta: string }>(docs: readonly D[], clave: string): D | null {
  const m = CLAVE_DOCUMENTO_RE.exec(clave);
  if (!m) return null;
  const enSuSitio = docs[Number(m[1])] ?? null;
  const huella = m[2];
  if (!huella) return enSuSitio;
  if (enSuSitio && huellaDocumento(enSuSitio.ruta) === huella) return enSuSitio;
  return docs.find((d) => huellaDocumento(d.ruta) === huella) ?? null;
}

/** Deduce quién planteó y quién revisó en los pedidos ANTIGUOS, los cerrados
 *  antes de que CoordinaOT registrara los roles.
 *
 *  RPS solo guarda "esta persona imputó estos minutos a esta OF", sin decir a
 *  qué rol. Pero el reparto lo canta: plantear es el grueso del trabajo y
 *  revisar es un repaso, así que quien más tiempo lleva es el autor y quien
 *  lleva poco es el revisor. El criterio vive en `repartirPorTiempo`, que es
 *  el mismo que usa la lista del historial para su columna de autores.
 *
 *  Es una DEDUCCIÓN, no un dato: puede fallar si dos personas se repartieron
 *  el planteo a partes iguales, o si una revisión se complicó más que el
 *  planteo. Solo se aplica cuando no hay nada mejor — en cuanto el pedido pasa
 *  por CoordinaOT, `anadirDesgloseRol` ya trae los roles de verdad y esta
 *  función no toca nada. */
export function deducirRoles(
  of: HistorialOF,
  minutosPorPersona: Map<string, number> | undefined,
): HistorialOF {
  // Roles reales (fichados en CoordinaOT): mandan siempre.
  if (of.rol) return of;

  const reparto = repartirPorTiempo(minutosPorPersona);
  if (!reparto) return of;
  return {
    ...of,
    rolDeducido: { quienPlanteo: reparto.autores, quienReviso: reparto.revisores },
  };
}

/** Sella el item con la hora a la que se pulsó "pasar a Producción" en
 *  CoordinaOT, si fue desde aquí. Se lee una vez por página; son pocas filas y
 *  vive en SQLite, así que no compensa filtrar por ids. */
function anadirPasadoAt(
  item: HistorialItem,
  paso: Pick<PasoAProduccion, "at" | "operarioId"> | undefined,
  nombres: ReadonlyMap<string, string> = NOMBRE_POR_OPERARIO,
): HistorialItem {
  if (!paso) return item;
  const nombre = paso.operarioId ? nombres.get(paso.operarioId) : undefined;
  return {
    ...item,
    pasadoAt: paso.at,
    ...(paso.operarioId ? { pasadoPor: nombre ?? "Nombre no disponible" } : {}),
  };
}

/** Lleva las fechas de paso de SQLite a SQL Server en un solo parámetro XML.
 *  Conserva también los pasos antiguos, sin el límite de 2100 parámetros. */
function pasadosParaOrden(req: {
  input: (nombre: string, valor: unknown) => unknown;
}, pasos: ReadonlyMap<string, PasoAProduccion>): { cte: string; join: string; columna: string } {
  const pasados = [...pasos];

  if (pasados.length === 0) {
    return { cte: "", join: "", columna: "CAST(NULL AS datetime2)" };
  }

  req.input("pasadosXml", `<pasos>${pasados.map(([pedido, paso]) => `<p pedido="${textoXml(pedido)}" at="${textoXml(paso.at)}"/>`).join("")}</pasos>`);

  return {
    cte: `, Pasados AS (SELECT p.n.value('@pedido','nvarchar(25)') AS pedido,
      CONVERT(datetime2,p.n.value('@at','varchar(40)'),127) AS at
      FROM (SELECT CAST(@pasadosXml AS xml) lista) x CROSS APPLY x.lista.nodes('/pasos/p') p(n))`,
    join: "LEFT JOIN Pasados ps ON ps.pedido = p.pedido",
    columna: "ps.at",
  };
}

/** Una lectura por petición: los pases parciales se ven aunque el índice
 *  o su instantánea sean anteriores al pase. */
function leerPasados(seccion: SeccionId): Map<string, PasoAProduccion> {
  try {
    return leerPedidosPasados(seccion);
  } catch (e) {
    console.error("[historial] no se pudo leer pedido_overlay:", e);
    return new Map();
  }
}

/** Minutos del reloj de Coordina por OF, solo de las tareas dadas
 *  (`claveTareaHistorial`), planteo y revisión juntos. Lee lo mismo que
 *  `anadirDesgloseRol`; si la BD local falla, vacío: la fila se queda con RPS. */
function relojDeLasTareas(tareas: ReadonlySet<string>): Map<string, number> {
  const salida = new Map<string, number>();
  if (tareas.size === 0) return salida;
  try {
    for (const [ofId, t] of agregarPorRol({ intervalos: leerTodosIntervalos() })) {
      const partes = partirOfId(ofId);
      if (!partes || !tareas.has(claveTareaHistorial(partes.of, partes.numope))) continue;
      salida.set(partes.of, (salida.get(partes.of) ?? 0) + t.planteoMin + t.revisionMin);
    }
  } catch (e) {
    console.error("[historial] no se pudo leer el fichaje local para la lista:", e);
  }
  return salida;
}

/** Añade a cada OF el desglose planteo/revisión de lo fichado en CoordinaOT.
 *
 *  RPS agrupa por ORDEN de fabricación y no sabe nada de roles; nuestros
 *  intervalos van por OF+tarea ("orden:codTarea"), así que se suman las tareas
 *  de la misma orden. Las OFs sin intervalos se quedan sin `rol`: no se sabe
 *  el desglose, que no es lo mismo que decir que la revisión fue cero. */
function anadirDesgloseRol(ofs: HistorialOF[], tareas: ReadonlySet<string>, nombres: ReadonlyMap<string, string>): HistorialOF[] {
  if (ofs.length === 0) return ofs;

  let porOfId;
  try {
    porOfId = agregarPorRol({ intervalos: leerTodosIntervalos() });
  } catch (e) {
    // El historial es de solo lectura y vive de RPS: si nuestra BD local falla,
    // se sirve sin desglose antes que devolver un error.
    console.error("[historial] no se pudo leer el fichaje local:", e);
    return ofs;
  }
  if (porOfId.size === 0) return ofs;

  // Una OF de RPS puede tener varias of-tarea, así que aquí se suman: los
  // minutos del rol y los de cada persona dentro de ese rol.
  const porOrden = new Map<
    string,
    {
      planteoMin: number;
      revisionMin: number;
      plantear: Map<string, number>;
      revisar: Map<string, number>;
    }
  >();
  for (const [ofId, t] of porOfId) {
    const partes = partirOfId(ofId);
    if (!partes || !tareas.has(claveTareaHistorial(partes.of, partes.numope))) continue;
    const acc = porOrden.get(partes.of) ?? {
      planteoMin: 0,
      revisionMin: 0,
      plantear: new Map<string, number>(),
      revisar: new Map<string, number>(),
    };
    acc.planteoMin += t.planteoMin;
    acc.revisionMin += t.revisionMin;
    for (const rol of ["plantear", "revisar"] as const) {
      for (const [id, min] of Object.entries(t.operarios[rol]))
        acc[rol].set(id, (acc[rol].get(id) ?? 0) + min);
    }
    porOrden.set(partes.of, acc);
  }

  const nombre = (id: string) => nombres.get(id) ?? "Nombre no disponible";
  // De más tiempo a menos: en un rol repartido, lo primero que se busca es
  // quién lleva el peso.
  const reparto = (m: Map<string, number>) =>
    [...m.entries()]
      .map(([id, min]) => ({ nombre: nombre(id), min }))
      .sort((a, b) => b.min - a.min);
  // Quién consta como autor y revisor de cada OF (el REGISTRO, no el reloj).
  // El overlay va por OF+tarea; aquí se agrupa por orden, que es la unidad de
  // la ficha. Si dos tareas de la misma orden tienen autores distintos, manda
  // la primera: es el caso raro, y enseñar dos nombres de autor para una sola
  // OF confundiría más de lo que aclara.
  const registrado = { autor: new Map<string, string>(), revisor: new Map<string, string>() };
  try {
    const overlay = leerOverlay();
    for (const [ofId, cambio] of overlay.ofs) {
      const partes = partirOfId(ofId);
      // Solo las tareas de ESTE centro, como el reloj de arriba: sin el filtro,
      // el autor de Diseño salía en el bloque de OT de la misma OF y el revisor
      // de OT en el de Diseño (Iván, 27/10/2026, AR.26.05157).
      if (!partes || !tareas.has(claveTareaHistorial(partes.of, partes.numope))) continue;
      if (cambio.autorId && !registrado.autor.has(partes.of))
        registrado.autor.set(partes.of, nombre(cambio.autorId));
      // Solo si se revisó de verdad, no si solo tenía revisor asignado.
      if (cambio.revisada && cambio.revisorId && !registrado.revisor.has(partes.of))
        registrado.revisor.set(partes.of, nombre(cambio.revisorId));
    }
  } catch (e) {
    console.error("[historial] no se pudo leer el reparto registrado:", e);
  }

  return ofs.map((of) => {
    const t = porOrden.get(of.codigo);
    const autor = registrado.autor.get(of.codigo);
    const revisor = registrado.revisor.get(of.codigo);
    if (!t && !autor && !revisor) return of;
    return {
      ...of,
      ...(autor ? { autorRegistrado: autor } : {}),
      ...(revisor && revisor !== autor ? { revisorRegistrado: revisor } : {}),
      ...(t
        ? {
            rol: {
              planteoMin: t.planteoMin,
              revisionMin: t.revisionMin,
              planteo: reparto(t.plantear),
              revision: reparto(t.revisar),
            },
          }
        : {}),
    };
  });
}

/** Detalle completo del pedido: cabecera (cliente, negocio, ciudad, prioridad,
 *  piezas, fecha solicitada/finalización, familias) + OFs con tiempo imputado.
 *  La cabecera sale de 3 queries pequeñas y rápidas contra tablas indexadas
 *  (verificadas en vivo: <200 ms cada una), separadas de `leerHistorialPedido`
 *  para no acoplar cabecera y detalle de OFs. */
export async function leerHistorialPedidoDetalle(
  pedido: string,
  seccion: SeccionId = "ot",
  actual?: Pedido,
): Promise<HistorialPedidoDetalle> {
  const parcial = actual && seleccionarHistorial([actual], leerPasados(seccion)).parciales.get(pedido);
  const deLaFicha = (todas: HistorialOF[]) => (parcial ? todas.filter((of) => parcial.ordenes.has(of.codigo)) : todas);
  if (ES_MOCK) return detalleCabeceraMock(pedido, deLaFicha(await leerHistorialPedido(pedido)), parcial);

  const pool = await getPool();

  // AQUÍ SE PEDÍAN TAMBIÉN los comentarios de línea y el de montaje, en
  // paralelo con los documentos. Se han ido con los dos bloques que los
  // pintaban ("Lo vendido" y "Montaje y envío"): decían lo mismo que el parte
  // escaneado que se está viendo al lado, así que eran una consulta más a RPS
  // en cada apertura de ficha para repetir lo que ya estaba en pantalla.
  //
  // Las cinco lecturas van A LA VEZ: ninguna necesita lo que trae otra, y en
  // fila la ficha esperaba la suma de todas (31/12/2026).
  const leerCabecera = async () => (
    await pool.request().input("pedido", pedido).query<FilaCabecera>(`
      SELECT TOP 1 o.CodOrder AS pedido, cli.Description AS cliente,
             d.Description AS negocio, o.CityDelivery AS ciudad, o.Comment AS comentario,
             (SELECT MIN(l2.ReceptionDemandDate) FROM dbo.FACOrderLineSL l2
                WHERE l2.IDOrder = o.IDOrder AND l2.ReceptionDemandDate > '2000-01-01') AS solicitada,
             NULL AS prioridad, NULL AS piezas
      FROM dbo.FACOrderSL o
      LEFT JOIN dbo.FACCustomer cli ON cli.IDCustomer = o.IDCustomer
      LEFT JOIN dbo.FACCustomerDeliveryAddress d ON d.IDCustomerDeliveryAddress = o.IDCustomerDeliveryAddress
      WHERE o.CodOrder = @pedido AND o.CodCompany = '001'
    `)
  ).recordset[0] ?? null;

  const peticionPiezas = pool.request().input("pedido", sql.VarChar(25), pedido);
  if (parcial) {
    peticionPiezas.input("ordenes", `<ofs>${[...parcial.ordenes].map((of) => `<o>${textoXml(of)}</o>`).join("")}</ofs>`);
  }
  const leerPiezas = async () => (
    await peticionPiezas.query<{ prioridad: number | null; piezas: number | null }>(`
      SELECT MAX(mo.Priority) AS prioridad, SUM(${piezasOfSql("mo", "lin")}) AS piezas
      FROM dbo.CPRManufacturingOrder mo
      OUTER APPLY (SELECT TOP 1 l.IDUnitQuantity, l.Quantity, l.QuantitySecondUnit
                     FROM dbo.FACOrderLineSL l
                    WHERE l.IDManufacturingOrder = mo.IDManufacturingOrder) lin
      WHERE mo.CodCompany = '001'
        ${parcial ? `AND mo.CodManufacturingOrder IN (
          SELECT x.n.value('.','varchar(25)')
          FROM (SELECT CAST(@ordenes AS xml) AS lista) p CROSS APPLY p.lista.nodes('/ofs/o') x(n)
        )` : ""}
        AND EXISTS (SELECT 1 FROM dbo.FACOrderLineSL l JOIN dbo.FACOrderSL o ON o.IDOrder = l.IDOrder AND o.CodCompany='001'
                    WHERE l.IDManufacturingOrder = mo.IDManufacturingOrder AND o.CodOrder = @pedido)
    `)
  ).recordset[0] ?? { prioridad: null, piezas: null };

  const leerFin = async () => parcial ? null : (
    await pool.request().input("pedido", pedido).input("pendientes", "<pedidos/>")
      .query<{ finalizada: Date | null }>(`
      ${ctesFinalizacionHistorial(seccion, "o.CodOrder=@pedido")}
      SELECT finalizada FROM PedFin;
      DROP TABLE #CoordinaHistorialOrdenes;
      DROP TABLE #CoordinaHistorialPedidos;
      DROP TABLE #CoordinaHistorialPendientes;
      DROP TABLE #CoordinaHistorialFinalizados;
    `)
  ).recordset[0]?.finalizada ?? null;

  const [todas, documentos, cab, pp, fin] = await Promise.all([
    leerHistorialPedido(pedido), leerDocumentosPedido(pedido), leerCabecera(), leerPiezas(), leerFin(),
  ]);
  const ofs = deLaFicha(todas);

  const fila: FilaCabecera = cab ?? {
    pedido,
    cliente: null,
    negocio: null,
    ciudad: null,
    comentario: null,
    solicitada: null,
    prioridad: null,
    piezas: null,
  };
  fila.prioridad = pp.prioridad;
  fila.piezas = pp.piezas;

  const familias = [...new Set(ofs.map((of) => familiaDeTexto(of.descripcion, null)))];
  const finalizada = parcial?.at ?? fin?.toISOString() ?? null;
  return cabeceraADetalle(fila, ofs, finalizada, familias, {
    documentos: aDocumentosDelCliente(pedido, documentos),
  });
}

/** Si un pedido sigue sin entregar y cuándo salió el último albarán, para la
 *  confirmación de "Volver a plantear el pedido": un pedido entregado se puede
 *  recuperar igual, pero la confirmación lo dice. Mismas CTE que
 *  `leerHistorialPedidoDetalle` usa para `finalizada`, acotadas a UN pedido —
 *  ver `ctesFinalizacionHistorial`.
 *
 *  Sin fila (RPS no conoce el pedido) se da por NO entregado: es lo prudente,
 *  la confirmación no afirma una entrega que no consta. */
export async function leerEntregaPedido(
  pedido: string,
  seccion: SeccionId,
): Promise<{ pendienteEntrega: boolean; fechaEntregado: string | null }> {
  if (ES_MOCK) return { pendienteEntrega: true, fechaEntregado: null };
  const pool = await getPool();
  const fila = (
    await pool
      .request()
      // Tipado: sin tipo va como nvarchar contra CodOrder varchar y se pierde
      // el índice (ver parametros-sql-varchar en la memoria del proyecto).
      .input("pedido", sql.VarChar(25), pedido)
      .input("pendientes", "<pedidos/>")
      .query<{ pendiente_entrega: number | null; fecha_entregado: Date | null }>(`
      ${ctesFinalizacionHistorial(seccion, "o.CodOrder=@pedido")}
      SELECT pendiente_entrega, fecha_entregado FROM PedFin;
      DROP TABLE #CoordinaHistorialOrdenes;
      DROP TABLE #CoordinaHistorialPedidos;
      DROP TABLE #CoordinaHistorialPendientes;
      DROP TABLE #CoordinaHistorialFinalizados;
    `)
  ).recordset[0];
  return {
    pendienteEntrega: fila ? fila.pendiente_entrega === 1 : true,
    fechaEntregado: fila?.fecha_entregado ? fila.fecha_entregado.toISOString().slice(0, 10) : null,
  };
}

// ── Fallback mock (desarrollo sin BD) ──
// `estaFinalizado` y no el predicado a mano que había aquí copiado: era el
// mismo de antes de que existieran las OF anuladas, así que un pedido con una
// anulada y el resto aprobadas no llegaba nunca al Historial. Por lo mismo, las
// anuladas tampoco cuentan en `nOf`: no son trabajo hecho por OT.
function pedidosFinalizadosMock(): HistorialItem[] {
  return PEDIDOS.filter(estaFinalizado)
    .map((p) => {
      // Quien lo pasó: el revisor que lo aprobó. En RPS ese dato sale del
      // registro real; aquí se deriva para que la columna "pasado por" tenga
      // algo que enseñar en simulación en vez de quedar siempre vacía.
      const revisor = p.ofs.find((o) => o.revisorId)?.revisorId ?? null;
      const nombre = OPERARIOS.find((o) => o.id === revisor)?.nombre;
      // Autores: los registrados en las OFs. En RPS los pedidos viejos se
      // deducen del minutaje (ver `autoresDePagina`), pero en mock no hay
      // imputaciones que repartir, así que manda el dato de la OF. Las anuladas
      // no cuentan, por lo mismo que no cuentan en `nOf`.
      const autores = [
        ...new Set(
          p.ofs
            .filter((o) => o.estado !== "anulada")
            .map((o) => o.autorId)
            .filter((id): id is string => Boolean(id))
            .map((id) => OPERARIOS.find((x) => x.id === id)?.nombre ?? id),
        ),
      ];
      // Familias por el mismo camino que en RPS (`familiaDeTexto` sobre la
      // descripción de la OF), para que la lista mock enseñe los mismos chips.
      const familias = [
        ...new Set(
          p.ofs
            .filter((o) => o.estado !== "anulada")
            .map((o) => familiaDeTexto(o.descripcion, null)),
        ),
      ];
      return {
        pedido: p.codigo,
        cliente: p.cliente,
        finalizada: `${p.fechaPlanificacion}T00:00:00.000Z`,
        nOf: p.ofs.filter((o) => o.estado !== "anulada").length,
        ...(nombre ? { pasadoPor: nombre } : {}),
        ...(autores.length ? { autores } : {}),
        ...(familias.length ? { familias } : {}),
        ...(p.negocio ? { negocio: p.negocio } : {}),
      };
    })
    .sort((a, b) => b.finalizada.localeCompare(a.finalizada) || b.pedido.localeCompare(a.pedido));
}

function paginaMock(
  f: HistorialFiltros,
  pasados: ReadonlyMap<string, PasoAProduccion>,
  parciales: ReadonlyMap<string, HistorialParcial>,
  indiceParcial: IndiceHistorial | undefined,
  tablero: readonly Pedido[],
): { pedidos: HistorialItem[]; hasMore: boolean } {
  let todos = pedidosFinalizadosMock();
  const pendientes = new Set(f.pendientes ?? []);
  todos = todos.filter((p) => !pendientes.has(p.pedido));
  const q = f.q?.trim();
  if (q)
    todos = todos.filter(
      (p) => coincideBusquedaHistorial(q, p.pedido, p.cliente ?? "", PEDIDOS.find((original) => original.codigo === p.pedido)?.ofs ?? []),
    );
  if (f.desde?.trim()) todos = todos.filter((p) => p.finalizada >= f.desde!.trim());
  if (f.hasta?.trim()) todos = todos.filter((p) => p.finalizada < f.hasta!.trim());
  if (f.cliente?.trim()) todos = todos.filter((p) => p.cliente === f.cliente!.trim());
  // Por persona: en el mock no hay imputaciones, así que manda el autor de la OF.
  if (f.operario?.trim()) {
    const nombre = NOMBRE_POR_OPERARIO.get(f.operario.trim());
    todos = todos.filter((p) => nombre !== undefined && (p.autores ?? []).includes(nombre));
  }
  // El mock no tiene pedidos de otros centros: todos tienen trabajo de la sección.
  // El mock no tiene subfamilias de RPS (es data inventada), así que aquí se
  // filtra por la familia que ya lleva cada OF. Contra la base de verdad el
  // filtro pregunta por `CodProductSubFamily`, ver `clausulasDe`.
  const fam = f.familia?.trim();
  if (fam) {
    // `endsWith("/…")` por las familias compuestas ("CAMION/LONASNUEVAS"): el
    // chip filtra por la subfamilia, así que trae las lonas nuevas de todas las
    // familias. Igual que contra la base, que pregunta por
    // `CodProductSubFamily` sin mirar de qué cuelga.
    const coincide = (familia: string) => familia === fam || familia.endsWith(`/${fam}`);
    const pedidosFam = new Set(
      PEDIDOS.filter((p) => p.ofs.some((of) => coincide(of.familia))).map((p) => p.codigo),
    );
    todos = todos.filter((p) => pedidosFam.has(p.pedido));
  }
  if (indiceParcial) {
    // En simulación el filtro por persona usa el autor de la OF.
    const filas = ordenarIndice(indiceParcial, {
      ...f, seccion: seccionDe(f.seccion).id, pendientes: [],
      empleado: f.operario?.trim() ? String(OPERARIOS.findIndex((o) => o.id === f.operario?.trim())) : undefined,
    }, () => null).filas;
    for (const fila of filas) {
      const info = indiceParcial.info.get(fila.pedido);
      const parcial = parciales.get(fila.pedido)!;
      const ofs = tablero.find((p) => p.codigo === fila.pedido)!.ofs.filter((of) => parcial.ordenes.has(of.codigo));
      const autores = [...new Set(ofs.flatMap((of) => of.autorId ? [NOMBRE_POR_OPERARIO.get(of.autorId) ?? of.autorId] : []))];
      todos.push({
        ...filaAItem({
          pedido: fila.pedido, finalizada: new Date(fila.finalizada!), fecha_pedido: null,
          cliente: info?.cliente ?? null, negocio: info?.negocio ?? null, n_of: fila.nOf,
        }),
        autores,
        familias: [...new Set(ofs.map((of) => familiaDeTexto(of.descripcion, null)))],
        minutos: ofs.reduce((total, of) => total + of.tiempoPlanteoMin + of.tiempoRevisionMin, 0),
      });
    }
    todos.sort((a, b) => b.finalizada.localeCompare(a.finalizada) || b.pedido.localeCompare(a.pedido));
  }
  const off = Math.max(0, f.page) * PAGE_SIZE;
  const pagina = todos.slice(off, off + PAGE_SIZE + 1);
  return {
    pedidos: pagina.slice(0, PAGE_SIZE)
      .map((item) => anadirPasadoAt(item, parciales.get(item.pedido) ?? pasados.get(item.pedido))),
    hasMore: pagina.length > PAGE_SIZE,
  };
}

function detalleMock(pedido: string): HistorialOF[] {
  const p = PEDIDOS.find((x) => x.codigo === pedido);
  if (!p) return [];
  const reparto = (id: string | null, min: number) =>
    id ? [{ nombre: NOMBRE_POR_OPERARIO.get(id) ?? id, min }] : [];
  return p.ofs.map((of) => ({
    codigo: of.codigo,
    centro: "ot",
    personas: [...new Set([of.autorId, of.revisorId])].filter((id): id is string => Boolean(id)).map((id) => ({
      nombre: NOMBRE_POR_OPERARIO.get(id) ?? id,
      min: (of.autorId === id ? of.tiempoPlanteoMin : 0) + (of.revisorId === id ? of.tiempoRevisionMin : 0),
    })),
    descripcion: of.descripcion,
    tiempoImputadoMin: of.tiempoPlanteoMin + of.tiempoRevisionMin,
    quien: [],
    // Material del mock: lo único que la OF simulada tiene es `reservasDetalle`,
    // que en el tablero YA son reservas, así que van marcadas como apartadas.
    // No se inventa material apuntado: en mock no existe ese dato y enseñarlo
    // como si existiera sería mentir en desarrollo. Las OF sin reservas se
    // quedan sin materiales, igual que en RPS.
    ...(of.reservasDetalle?.length
      ? { materiales: of.reservasDetalle.map((texto) => ({ texto, apartado: true })) }
      : {}),
    rol: {
      planteoMin: of.tiempoPlanteoMin,
      revisionMin: of.tiempoRevisionMin,
      planteo: reparto(of.autorId, of.tiempoPlanteoMin),
      revision: reparto(of.revisorId, of.tiempoRevisionMin),
    },
  }));
}

function detalleCabeceraMock(pedido: string, ofs: HistorialOF[], parcial?: HistorialParcial): HistorialPedidoDetalle {
  const p = PEDIDOS.find((x) => x.codigo === pedido);
  const familias = [...new Set(ofs.map((of) => familiaDeTexto(of.descripcion, null)))];
  return cabeceraADetalle(
    {
      pedido,
      cliente: p?.cliente ?? null,
      negocio: p?.negocio ?? null,
      ciudad: p?.ciudadEntrega ?? null,
      comentario: p?.comentarioVenta ?? null,
      solicitada: p ? p.fechaSolicitud : null,
      prioridad: p?.prioridad ?? null,
      piezas: p ? p.ofs.filter((o) => !parcial || parcial.ordenes.has(o.codigo)).reduce((n, o) => n + o.piezas, 0) : null,
    },
    ofs,
    parcial?.at ?? (p ? `${p.fechaPlanificacion}T00:00:00.000Z` : null),
    familias,
  );
}
