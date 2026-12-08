import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { getDb, getSql } from "./index";
import { seedProviders } from "./seed";
import { cveWatchlist, users } from "./schema";
import { hashPassword } from "./password";
import { DEFAULT_WATCHLIST, refreshCveFlags } from "./cve";

const here = path.dirname(fileURLToPath(import.meta.url));
const db = getDb();

await migrate(db, { migrationsFolder: path.join(here, "..", "migrations") });
await seedProviders(db);
// Seed the CVE watchlist once (only when empty, so removed terms stay removed).
if (!(await db.select().from(cveWatchlist).limit(1)).length) {
  await db.insert(cveWatchlist).values(DEFAULT_WATCHLIST.map((term) => ({ term }))).onConflictDoNothing();
}
// First admin account: created once from ADMIN_USER / ADMIN_PASS when the users table is empty.
// After that the env values are not used for login; manage people on the Users page.
if (!(await db.select({ id: users.id }).from(users).limit(1)).length) {
  const u = process.env.ADMIN_USER?.trim().toLowerCase();
  const p = process.env.ADMIN_PASS;
  if (u && p) {
    await db.insert(users).values({ username: u, name: "Administrator", role: "admin", passwordHash: await hashPassword(p) }).onConflictDoNothing();
    console.log(`[migrate] created first admin account "${u}" from ADMIN_USER/ADMIN_PASS`);
  } else {
    console.warn("[migrate] no users and ADMIN_USER/ADMIN_PASS not set: nobody can sign in");
  }
}
// Fill precomputed CVE columns (search / watchlist / priority); no-op when nothing changed.
console.log(`[migrate] cve flags refreshed: ${await refreshCveFlags(db)} rows`);
console.log("[migrate] done");
await getSql().end();
