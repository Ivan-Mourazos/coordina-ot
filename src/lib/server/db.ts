import sql from "mssql";
import { medirConsultas } from "./medir-consultas.js";

// Cada consulta a RPS y OLANET queda apuntada con su tiempo en logs/consultas-sql
// (petición de IT, 20/11/2026). Informe: `pnpm consultas-sql`.
medirConsultas({ web: "CoordinaOT", dir: "logs/consultas-sql" });

// ─── Pool de conexión a SQL Server (RPS) ─────────────────────────────────────
// SOLO servidor (API routes / Server Components). Nunca importar desde código
// cliente. Credenciales en .env.local (plantilla en .env.example).

function req(name: string): string {
  const v = process.env[name];
  if (!v) {
    // El mensaje nombra el servidor que de verdad falta. Decía "las
    // credenciales de RPS" pasara lo que pasara, y un fallo de OLANET —que es
    // otra máquina, con otro usuario— mandaba a mirar el sitio equivocado. Le
    // costó a IT media tarde de búsqueda: el fichaje llevaba días sin escribir
    // nada porque faltaba OLANET_DB_HOST, y el error decía RPS.
    const servidor = name.startsWith("OLANET") ? "OLANET" : "RPS";
    throw new Error(
      `Falta ${name} en .env.local (copia .env.example y rellena las credenciales de ${servidor})`,
    );
  }
  return v;
}

/** Config a partir de un prefijo de variables de entorno ({PREFIJO}_DB_HOST…).
 *  Hay dos servidores distintos en juego: RPS (lectura de la vista de OT) y
 *  OLANET (escritura del fichaje). Mismo código, credenciales separadas: el
 *  usuario de lectura no debe poder escribir. */
function config(prefijo: string): sql.config {
  const v = (nombre: string) => process.env[`${prefijo}_DB_${nombre}`];
  // Instancia con nombre (SQLExpress y compañía). Dos formas de llegar, y hay
  // que elegir UNA:
  //
  //  · Por PUERTO fijo (lo que usaba OLANET en el .113: 54325). Es lo preferible: va directo
  //    y no depende de ningún servicio más.
  //  · Por NOMBRE de instancia, que obliga a preguntarle al SQL Server Browser
  //    por UDP 1434 para que diga en qué puerto escucha. Si ese servicio está
  //    parado o el 1434 cerrado, no conecta.
  //
  // Lo que NO funciona es meter `host\instancia` en `_DB_HOST`: el driver toma
  // la cadena entera como nombre de máquina y no resuelve nada. Es el error
  // natural al ver una instancia con nombre, así que aquí se separa explícito.
  const instancia = v("INSTANCE")?.trim();
  return {
    server: req(`${prefijo}_DB_HOST`),
    // Puerto e instancia son excluyentes: con los dos puestos, tedious falla.
    ...(instancia ? {} : { port: Number(v("PORT") ?? 1433) }),
    database: req(`${prefijo}_DB_DATABASE`),
    user: req(`${prefijo}_DB_USER`),
    password: req(`${prefijo}_DB_PASSWORD`),
    options: {
      encrypt: v("ENCRYPT") !== "false",
      trustServerCertificate: v("TRUST_SERVER_CERTIFICATE") !== "false",
      ...(instancia ? { instanceName: instancia } : {}),
      // Así IT ve en SQL Server (program_name) qué conexiones son nuestras.
      appName: "CoordinaOT",
    },
    pool: { max: 5, min: 0, idleTimeoutMillis: 30_000 },
    connectionTimeout: 10_000,
    // La vista TGM_PENDIENTE_OT tarda 7-15 s según la hora del día.
    requestTimeout: Number(v("REQUEST_TIMEOUT") ?? 60_000),
  };
}

const pools = new Map<string, Promise<sql.ConnectionPool>>();

function poolDe(prefijo: string): Promise<sql.ConnectionPool> {
  const existente = pools.get(prefijo);
  if (existente) return existente;
  const nuevo = new sql.ConnectionPool(config(prefijo))
    .connect()
    .catch((e) => {
      pools.delete(prefijo); // se resetea para poder reintentar
      throw e;
    });
  pools.set(prefijo, nuevo);
  return nuevo;
}

/** Pool de RPS (lectura). */
export function getPool(): Promise<sql.ConnectionPool> {
  return poolDe("RPS");
}

/** Pool de OLANET (escritura del fichaje). Credenciales aparte: ver
 *  .env.example. Solo se abre si el fichaje está en modo "activo". */
export function getPoolOlanet(): Promise<sql.ConnectionPool> {
  return poolDe("OLANET");
}

/** El OLANET del Parque Empresarial (STINKOR, el .113), SOLO LECTURA. Hay dos
 *  OLANET y cada taller apunta en el suyo; RPS junta los dos, y nosotros
 *  también al leer unidades. Base y usuario, los de OLANET_DB_*: IT solo
 *  autoriza `coordina` en ese servidor. Sin configurar → null.
 *  Plazos cortos: si no contesta, la ficha no puede esperarlo. */
export function getPoolOlanetPoligono(): Promise<sql.ConnectionPool> | null {
  const host = process.env.OLANET_POLIGONO_DB_HOST?.trim();
  if (!host) return null;
  const clave = "OLANET_POLIGONO";
  const existente = pools.get(clave);
  if (existente) return existente;
  const { options, ...base } = config("OLANET");
  const nuevo = new sql.ConnectionPool({
    ...base,
    server: host,
    // Siempre por puerto: el nombre de instancia de OLANET_DB_* no es el suyo.
    port: Number(process.env.OLANET_POLIGONO_DB_PORT ?? 54325),
    options: { encrypt: options?.encrypt, trustServerCertificate: options?.trustServerCertificate, appName: "CoordinaOT" },
    pool: { max: 2, min: 0, idleTimeoutMillis: 30_000 },
    connectionTimeout: 3_000,
    requestTimeout: 3_000,
  })
    .connect()
    .catch((e) => {
      pools.delete(clave);
      throw e;
    });
  pools.set(clave, nuevo);
  return nuevo;
}
