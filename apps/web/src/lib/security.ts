import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { type Cve } from "@vigil/db";
import { db } from "./db";

/*
 * Every query here reads precomputed columns (search, watch_terms, priority, sort_date) that the worker refreshes
 * after each sync. Nothing runs a regex per request, and `search` has a trigram index, so pages stay fast.
 * Header numbers and watchlist counts only change when a sync runs, so they're cached in memory for 60s.
 */

export type Tab = "foryou" | "exploited" | "critical" | "all";
export type CveFilters = { q?: string; tab?: Tab; sev?: string; sort?: string; page?: number; days?: number };
export type CveListRow = Pick<Cve, "id" | "title" | "description" | "cvssScore" | "cvssSeverity" | "kev" | "epss" | "affected" | "priority"> & {
  published: string | null; watchTerms: string[];
};

export const PAGE_SIZE = 40;

// ---------------------------------------------------------------- tiny TTL cache
const cache = new Map<string, { at: number; v: unknown }>();
async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const v = await fn();
  cache.set(key, { at: Date.now(), v });
  return v;
}
/** Call after anything that changes counts (watchlist edit, live fetch). */
export const invalidateCveCache = () => cache.clear();

// ---------------------------------------------------------------- list / search
export async function searchCves(f: CveFilters) {
  const where: SQL[] = [sql`true`];
  const q = f.q?.trim().toLowerCase();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
    where.push(sql`cves.search LIKE ${like}`);
  }
  const tab = f.tab ?? "all";
  if (tab === "foryou") where.push(sql`cardinality(cves.watch_terms) > 0`);
  if (tab === "exploited") where.push(sql`cves.kev`);
  if (tab === "critical") where.push(sql`cves.cvss_score >= 9`);
  if (f.sev && ["CRITICAL", "HIGH", "MEDIUM", "LOW"].includes(f.sev)) where.push(sql`cves.cvss_severity = ${f.sev}`);
  if (f.days) where.push(sql`cves.sort_date > now() - make_interval(days => ${f.days})`);

  const order =
    f.sort === "cvss" ? sql`cves.cvss_score DESC NULLS LAST, cves.sort_date DESC NULLS LAST`
    : f.sort === "epss" ? sql`cves.epss DESC NULLS LAST, cves.sort_date DESC NULLS LAST`
    : tab === "exploited" ? sql`cves.kev_added DESC NULLS LAST`
    : tab === "foryou" ? sql`cves.priority DESC, cves.sort_date DESC NULLS LAST` // priority items first
    : sql`cves.sort_date DESC NULLS LAST`;
  const exactFirst = q && /^cve-\d{4}-\d+$/.test(q) ? sql`(lower(cves.id) = ${q}) DESC, ` : sql``;

  const page = Math.max(1, f.page ?? 1);
  const cond = sql.join(where, sql` AND `);
  const [rows, [{ n }]] = await Promise.all([
    db().execute(sql`
      SELECT id, title, left(description, 300) AS description, cvss_score AS "cvssScore", cvss_severity AS "cvssSeverity",
             kev, epss, affected[1:4] AS affected, priority, watch_terms AS "watchTerms", sort_date AS published
      FROM cves WHERE ${cond}
      ORDER BY ${exactFirst}${order}
      LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}
    `) as unknown as Promise<CveListRow[]>,
    cached(`count:${JSON.stringify({ ...f, page: 0, sort: 0 })}`, 60_000, () =>
      db().execute(sql`SELECT count(*)::int AS n FROM cves WHERE ${cond}`) as unknown as Promise<Array<{ n: number }>>),
  ]);
  return { rows, total: n, page };
}

// ---------------------------------------------------------------- header numbers (cached)
export function cveStats() {
  return cached("stats", 60_000, async () => {
    const [[s], state] = await Promise.all([
      db().execute(sql`
        SELECT count(*)::int AS total,
               (count(*) FILTER (WHERE kev))::int AS kev,
               (count(*) FILTER (WHERE cvss_score >= 9))::int AS critical,
               (count(*) FILTER (WHERE cvss_score >= 9 AND sort_date > now() - interval '7 days'))::int AS crit7,
               (count(*) FILTER (WHERE cardinality(watch_terms) > 0))::int AS watched,
               (count(*) FILTER (WHERE priority))::int AS priority
        FROM cves
      `) as unknown as Promise<Array<{ total: number; kev: number; critical: number; crit7: number; watched: number; priority: number }>>,
      db().execute(sql`SELECT key, value FROM feed_state`) as unknown as Promise<Array<{ key: string; value: string }>>,
    ]);
    const parse = (k: string) => {
      const r = state.find((x) => x.key === k);
      try { return r?.value ? JSON.parse(r.value) : null; } catch { return null; }
    };
    return { ...s, nvd: parse("nvd_last_sync"), kevSync: parse("kev_last_sync"), epssSync: parse("epss_last_sync"), lastError: parse("cve_last_error") };
  });
}

export function watchlist() {
  return cached("watchlist", 60_000, () =>
    db().execute(sql`
      SELECT w.term, count(c.id)::int AS n
      FROM cve_watchlist w LEFT JOIN cves c ON w.term = ANY (c.watch_terms)
      GROUP BY w.term ORDER BY w.term
    `) as unknown as Promise<Array<{ term: string; n: number }>>);
}

// ---------------------------------------------------------------- one CVE
export async function getCve(id: string) {
  const rows = (await db().execute(sql`SELECT * FROM cves WHERE id = ${id.toUpperCase()}`)) as unknown as any[];
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id as string, title: r.title as string | null, description: r.description as string,
    published: r.published as string | null, lastModified: r.last_modified as string | null, vulnStatus: r.vuln_status as string | null,
    cvssScore: r.cvss_score as number | null, cvssSeverity: r.cvss_severity as string | null, cvssVersion: r.cvss_version as string | null, cvssVector: r.cvss_vector as string | null,
    cwes: r.cwes as string[], affected: r.affected as string[], references: r.references as Array<{ url: string; source?: string; tags?: string[] }>,
    kev: r.kev as boolean, kevAdded: r.kev_added as string | null, kevDue: r.kev_due as string | null, kevAction: r.kev_action as string | null, kevRansomware: r.kev_ransomware as string | null,
    epss: r.epss as number | null, epssPercentile: r.epss_percentile as number | null, nvdFetched: r.nvd_fetched as boolean, updatedAt: r.updated_at as string,
    watched: (r.watch_terms as string[]).length > 0, priority: r.priority as boolean, matchedTerms: r.watch_terms as string[],
  };
}

/** Which of these ids we already have (for the fetch box). */
export async function knownCves(ids: string[]) {
  if (!ids.length) return [];
  return (await db().execute(sql`
    SELECT id, title, left(description, 160) AS description, cvss_score AS "cvssScore", cvss_severity AS "cvssSeverity", kev, nvd_fetched AS "nvdFetched"
    FROM cves WHERE id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})
  `)) as unknown as Array<{ id: string; title: string | null; description: string; cvssScore: number | null; cvssSeverity: string | null; kev: boolean; nvdFetched: boolean }>;
}
