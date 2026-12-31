// Conexión a la base de datos. Con BD_URL usa un servidor PostgreSQL; sin ella usa PGlite,
// que es PostgreSQL dentro del proceso de Node, para poder ejecutar la aplicación sin instalar nada.

import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

export interface BaseDatos {
  query(sql: string, valores?: unknown[]): Promise<{ rows: any[] }>;
}
export interface Conexion extends BaseDatos {
  readonly motor: string;
  /** Ejecuta varias sentencias sin parámetros (migraciones). */
  ejecutar(sql: string): Promise<unknown>;
  cerrar(): Promise<void>;
}

export interface OpcionesBD { url?: string; carpeta?: string }

export async function conectar({ url, carpeta }: OpcionesBD): Promise<Conexion> {
  const bd = url ? conectarServidor(url) : await conectarIntegrada(carpeta);
  await migrar(bd);
  return bd;
}

function conectarServidor(url: string): Conexion {
  const pool = new pg.Pool({ connectionString: url, max: 12 });
  return {
    motor: "PostgreSQL",
    query: (sql, valores) => pool.query(sql, valores),
    ejecutar: (sql) => pool.query(sql),
    cerrar: () => pool.end(),
  };
}

/** Sin carpeta, los datos viven en memoria (pruebas). */
async function conectarIntegrada(carpeta?: string): Promise<Conexion> {
  if (carpeta) mkdirSync(carpeta, { recursive: true });
  const lite = await PGlite.create(carpeta);
  return {
    motor: "PostgreSQL integrado (PGlite)",
    query: (sql, valores) => lite.query(sql, valores),
    ejecutar: (sql) => lite.exec(sql),
    cerrar: () => lite.close(),
  };
}

const MIGRACIONES = resolve(import.meta.dirname, "../../bd/migraciones");

/** Aplica en orden las migraciones que falten. */
export async function migrar(bd: Pick<Conexion, "query" | "ejecutar">): Promise<void> {
  await bd.ejecutar("CREATE TABLE IF NOT EXISTS migraciones (archivo text PRIMARY KEY)");
  const hechas = new Set((await bd.query("SELECT archivo FROM migraciones")).rows.map((f) => f.archivo));
  for (const archivo of readdirSync(MIGRACIONES).sort()) {
    if (hechas.has(archivo)) continue;
    await bd.ejecutar(readFileSync(join(MIGRACIONES, archivo), "utf8"));
    await bd.query("INSERT INTO migraciones VALUES ($1)", [archivo]);
  }
}
