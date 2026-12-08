import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export * from "./schema";
export { schema };

const url = process.env.DATABASE_URL;

// Reuse one pool per process (Next.js dev hot-reload would otherwise leak connections).
const g = globalThis as unknown as { __vigilSql?: ReturnType<typeof postgres> };

export function getSql() {
  if (!url) throw new Error("DATABASE_URL is not set");
  g.__vigilSql ??= postgres(url, { max: Number(process.env.DB_POOL_MAX ?? 10) });
  return g.__vigilSql;
}

export function getDb() {
  return drizzle(getSql(), { schema });
}

export type Db = ReturnType<typeof getDb>;
