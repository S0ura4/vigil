import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { getDb, getSql } from "./index";
import { seedProviders } from "./seed";
import { cveWatchlist } from "./schema";
import { DEFAULT_WATCHLIST, refreshCveFlags } from "./cve";

const here = path.dirname(fileURLToPath(import.meta.url));
const db = getDb();

await migrate(db, { migrationsFolder: path.join(here, "..", "migrations") });
await seedProviders(db);
// Seed the CVE watchlist once (only when empty, so removed terms stay removed).
if (!(await db.select().from(cveWatchlist).limit(1)).length) {
  await db.insert(cveWatchlist).values(DEFAULT_WATCHLIST.map((term) => ({ term }))).onConflictDoNothing();
}
// Fill precomputed CVE columns (search / watchlist / priority); no-op when nothing changed.
console.log(`[migrate] cve flags refreshed: ${await refreshCveFlags(db)} rows`);
console.log("[migrate] done");
await getSql().end();
