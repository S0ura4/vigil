/**
 * CVE feed: NVD 2.0 (full records), CISA KEV (exploited in the wild), FIRST EPSS (exploit probability).
 * Shared by the worker (scheduled sync) and the web app (on-demand fetch of a single CVE).
 * All sources are free and need no key. Set NVD_API_KEY to raise the NVD rate limit (5 -> 50 requests / 30s).
 */
import { sql } from "drizzle-orm";
import { cves, feedState, type CveReference } from "./schema";
import type { Db } from "./index";

const UA = "vigil-cve-sync/1.0";
const NVD = "https://services.nvd.nist.gov/rest/json/cves/2.0";
const KEV = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";
const EPSS = "https://api.first.org/data/v1/epss";

export const CVE_ID = /^CVE-\d{4}-\d{4,}$/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nvdGap = () => (process.env.NVD_API_KEY ? 700 : 6500); // stay under NVD's public rate limit

async function getJson(url: string, timeoutMs = 60_000): Promise<any> {
  const headers: Record<string, string> = { "user-agent": UA, accept: "application/json" };
  if (url.startsWith(NVD) && process.env.NVD_API_KEY) headers.apiKey = process.env.NVD_API_KEY;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} from ${new URL(url).host}`);
  return res.json();
}

// ---------------------------------------------------------------- NVD parsing (pure)

type CveRow = typeof cves.$inferInsert;

/** "cpe:2.3:a:nginx:nginx:1.25.0:..." -> "nginx nginx" */
function cpeToAffected(criteria: string): string | null {
  const p = criteria.split(":");
  if (p.length < 5) return null;
  return `${p[3]} ${p[4]}`.replace(/_/g, " ").replace(/\\/g, "").toLowerCase();
}

export function parseNvdCve(c: any): CveRow {
  const m = c?.metrics ?? {};
  // Prefer newest CVSS version; within a version prefer the NVD "Primary" score.
  const pick = (arr: any[] | undefined) => arr?.find((x) => x.type === "Primary") ?? arr?.[0];
  const metric = pick(m.cvssMetricV40) ?? pick(m.cvssMetricV31) ?? pick(m.cvssMetricV30) ?? pick(m.cvssMetricV2);
  const data = metric?.cvssData;

  const affected = new Set<string>();
  for (const cfg of c?.configurations ?? [])
    for (const node of cfg?.nodes ?? [])
      for (const match of node?.cpeMatch ?? []) {
        const a = match?.criteria && cpeToAffected(match.criteria);
        if (a) affected.add(a);
      }

  const cwes = new Set<string>();
  for (const w of c?.weaknesses ?? []) for (const d of w?.description ?? []) if (/^CWE-\d+$/.test(d.value)) cwes.add(d.value);

  const refs: CveReference[] = (c?.references ?? []).map((r: any) => ({ url: r.url, source: r.source, tags: r.tags ?? [] }));
  const kev = Boolean(c?.cisaExploitAdd);

  return {
    id: c.id,
    published: c.published ? new Date(c.published + (c.published.endsWith("Z") ? "" : "Z")) : null,
    lastModified: c.lastModified ? new Date(c.lastModified + (c.lastModified.endsWith("Z") ? "" : "Z")) : null,
    vulnStatus: c.vulnStatus ?? null,
    title: c.cisaVulnerabilityName ?? null,
    description: (c.descriptions ?? []).find((d: any) => d.lang === "en")?.value ?? "",
    cvssScore: data?.baseScore ?? null,
    cvssSeverity: (data?.baseSeverity ?? metric?.baseSeverity ?? null)?.toUpperCase() ?? null,
    cvssVersion: data?.version ?? null,
    cvssVector: data?.vectorString ?? null,
    cwes: [...cwes],
    affected: [...affected].slice(0, 200),
    references: refs.slice(0, 300),
    ...(kev ? { kev: true, kevAdded: c.cisaExploitAdd, kevDue: c.cisaActionDue ?? null, kevAction: c.cisaRequiredAction ?? null } : {}),
    nvdFetched: true,
    updatedAt: new Date(),
  };
}

async function upsertNvd(db: Db, rows: CveRow[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    await db.insert(cves).values(chunk).onConflictDoUpdate({
      target: cves.id,
      set: {
        published: sql`excluded.published`, lastModified: sql`excluded.last_modified`, vulnStatus: sql`excluded.vuln_status`,
        title: sql`coalesce(excluded.title, ${cves.title})`, description: sql`excluded.description`,
        cvssScore: sql`excluded.cvss_score`, cvssSeverity: sql`excluded.cvss_severity`, cvssVersion: sql`excluded.cvss_version`,
        cvssVector: sql`excluded.cvss_vector`, cwes: sql`excluded.cwes`,
        affected: sql`(SELECT coalesce(array_agg(DISTINCT x), '{}') FROM unnest(excluded.affected || ${cves.affected}) x)`,
        references: sql`excluded.references`,
        kev: sql`${cves.kev} OR excluded.kev`, kevAdded: sql`coalesce(excluded.kev_added, ${cves.kevAdded})`,
        kevDue: sql`coalesce(excluded.kev_due, ${cves.kevDue})`, kevAction: sql`coalesce(excluded.kev_action, ${cves.kevAction})`,
        nvdFetched: sql`true`, updatedAt: sql`now()`,
      },
    });
  }
}

// ---------------------------------------------------------------- feed state helpers

export async function getState(db: Db, key: string): Promise<string | null> {
  const r = (await db.execute(sql`SELECT value FROM feed_state WHERE key = ${key}`)) as unknown as Array<{ value: string | null }>;
  return r[0]?.value ?? null;
}
export async function setState(db: Db, key: string, value: string) {
  await db.insert(feedState).values({ key, value }).onConflictDoUpdate({ target: feedState.key, set: { value, updatedAt: new Date() } });
}

// ---------------------------------------------------------------- NVD sync

const iso = (d: Date) => d.toISOString().replace("Z", "+00:00");

async function nvdRange(db: Db, param: "pub" | "lastMod", from: Date, to: Date, log: (m: string) => void) {
  let start = 0, total = 0, saved = 0;
  do {
    const u = new URL(NVD);
    u.searchParams.set(`${param}StartDate`, iso(from));
    u.searchParams.set(`${param}EndDate`, iso(to));
    u.searchParams.set("resultsPerPage", "2000");
    u.searchParams.set("startIndex", String(start));
    const j = await getJson(u.toString(), 120_000);
    total = j.totalResults ?? 0;
    const rows = (j.vulnerabilities ?? []).map((v: any) => parseNvdCve(v.cve)).filter((r: CveRow) => r.id);
    await upsertNvd(db, rows);
    saved += rows.length;
    start += j.resultsPerPage ?? 2000;
    log(`nvd ${param} ${from.toISOString().slice(0, 10)}..${to.toISOString().slice(0, 10)}: ${saved}/${total}`);
    if (start < total) await sleep(nvdGap());
  } while (start < total);
  return saved;
}

/**
 * First run: everything *published* in the last CVE_BACKFILL_DAYS (default 30).
 * Later runs: everything *modified* since the last successful run (NVD caps one window at 120 days).
 */
export async function syncNvd(db: Db, log: (m: string) => void = () => {}) {
  const now = new Date();
  const cursor = await getState(db, "nvd_cursor");
  let saved = 0;
  if (!cursor) {
    const days = Number(process.env.CVE_BACKFILL_DAYS ?? 30);
    let from = new Date(now.getTime() - days * 86_400_000);
    while (from < now) {
      const to = new Date(Math.min(now.getTime(), from.getTime() + 119 * 86_400_000));
      saved += await nvdRange(db, "pub", from, to, log);
      from = to;
      if (from < now) await sleep(nvdGap());
    }
  } else {
    const from = new Date(Math.max(new Date(cursor).getTime() - 10 * 60_000, now.getTime() - 119 * 86_400_000));
    saved += await nvdRange(db, "lastMod", from, now, log);
  }
  await refreshCveFlags(db);
  await setState(db, "nvd_cursor", now.toISOString());
  await setState(db, "nvd_last_sync", JSON.stringify({ at: now.toISOString(), saved }));
  return saved;
}

/** Fetch one CVE straight from NVD and store it. Used by the web app when you open/search a CVE we don't have yet. */
export async function fetchCveFromNvd(db: Db, id: string): Promise<boolean> {
  if (!CVE_ID.test(id)) return false;
  const j = await getJson(`${NVD}?cveId=${encodeURIComponent(id.toUpperCase())}`, 30_000);
  const v = j.vulnerabilities?.[0]?.cve;
  if (!v) return false;
  await upsertNvd(db, [parseNvdCve(v)]);
  await refreshEpss(db, [v.id]).catch(() => {});
  await refreshCveFlags(db, [v.id]);
  return true;
}

// ---------------------------------------------------------------- CISA KEV

export async function syncKev(db: Db, log: (m: string) => void = () => {}) {
  const j = await getJson(KEV, 120_000);
  const list: any[] = j.vulnerabilities ?? [];
  const rows: CveRow[] = list.map((k) => ({
    id: k.cveID,
    title: k.vulnerabilityName ?? null,
    description: k.shortDescription ?? "",
    affected: [`${k.vendorProject ?? ""} ${k.product ?? ""}`.trim().toLowerCase()].filter(Boolean),
    cwes: (k.cwes ?? []).filter((x: string) => /^CWE-\d+$/.test(x)),
    kev: true,
    kevAdded: k.dateAdded ?? null,
    kevDue: k.dueDate ?? null,
    kevAction: k.requiredAction ?? null,
    kevRansomware: k.knownRansomwareCampaignUse ?? null,
    published: k.dateAdded ? new Date(k.dateAdded) : null, // replaced by NVD's date once the full record is fetched
    updatedAt: new Date(),
  }));
  for (let i = 0; i < rows.length; i += 500) {
    await db.insert(cves).values(rows.slice(i, i + 500)).onConflictDoUpdate({
      target: cves.id,
      set: {
        kev: sql`true`, kevAdded: sql`excluded.kev_added`, kevDue: sql`excluded.kev_due`, kevAction: sql`excluded.kev_action`,
        kevRansomware: sql`excluded.kev_ransomware`, title: sql`excluded.title`,
        // keep NVD's richer description/date when we already have the full record
        description: sql`CASE WHEN ${cves.nvdFetched} THEN ${cves.description} ELSE excluded.description END`,
        published: sql`CASE WHEN ${cves.nvdFetched} THEN ${cves.published} ELSE excluded.published END`,
        affected: sql`(SELECT coalesce(array_agg(DISTINCT x), '{}') FROM unnest(excluded.affected || ${cves.affected}) x)`,
        updatedAt: sql`now()`,
      },
    });
  }
  await refreshCveFlags(db);
  await setState(db, "kev_last_sync", JSON.stringify({ at: new Date().toISOString(), saved: rows.length, catalogVersion: j.catalogVersion }));
  log(`kev: ${rows.length} entries (catalog ${j.catalogVersion})`);
  return rows.length;
}

// ---------------------------------------------------------------- FIRST EPSS

async function refreshEpss(db: Db, ids: string[]) {
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    const j = await getJson(`${EPSS}?cve=${batch.join(",")}&limit=100`, 30_000);
    const found = new Map<string, { epss: number; pct: number }>();
    for (const d of j.data ?? []) found.set(d.cve, { epss: Number(d.epss), pct: Number(d.percentile) });
    for (const id of batch) {
      const f = found.get(id);
      await db.execute(sql`UPDATE cves SET epss = ${f?.epss ?? null}, epss_percentile = ${f?.pct ?? null}, epss_updated = now() WHERE id = ${id}`);
    }
    if (i + 100 < ids.length) await sleep(400);
  }
}

/** Score the CVEs with the oldest (or no) EPSS value; KEV first. Up to `limit` per run. */
export async function syncEpss(db: Db, limit = 3000, log: (m: string) => void = () => {}) {
  const rows = (await db.execute(sql`
    SELECT id FROM cves
    WHERE epss_updated IS NULL OR epss_updated < now() - interval '1 day'
    ORDER BY (epss_updated IS NULL) DESC, kev DESC, published DESC NULLS LAST
    LIMIT ${limit}
  `)) as unknown as Array<{ id: string }>;
  await refreshEpss(db, rows.map((r) => r.id));
  await refreshCveFlags(db, rows.map((r) => r.id));
  await setState(db, "epss_last_sync", JSON.stringify({ at: new Date().toISOString(), saved: rows.length }));
  log(`epss: scored ${rows.length}`);
  return rows.length;
}

// ---------------------------------------------------------------- precomputed flags (search text, watchlist, priority)

/**
 * Recompute search text, sort date, watchlist matches and priority. The expensive word-regex runs here, once per
 * sync or watchlist change, never per page view. `ids` limits it to some CVEs; omit it to refresh everything (~3s).
 * Only rows whose values change are written, so repeated runs don't bloat the table.
 */
export async function refreshCveFlags(db: Db, ids?: string[]) {
  if (ids && !ids.length) return 0;
  const only = ids ? sql`WHERE c.id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})` : sql``;
  const res = await db.execute(sql`
    WITH w AS (
      SELECT term, '\\m' || regexp_replace(term, '([.+*?^$()\\[\\]{}|\\\\])', '\\\\\\1', 'g') || '\\M' AS re FROM cve_watchlist
    ), calc AS (
      SELECT c.id,
             lower(c.id || ' ' || coalesce(c.title, '') || ' ' || c.description || ' ' || array_to_string(c.affected, ' ') || ' ' || array_to_string(c.cwes, ' ')) AS s,
             coalesce(c.published, c.kev_added::timestamptz) AS sd,
             (c.kev OR coalesce(c.cvss_score, 0) >= 9 OR coalesce(c.epss, 0) >= 0.1) AS hot
      FROM cves c ${only}
    ), m AS (
      SELECT calc.*, coalesce((SELECT array_agg(w.term ORDER BY w.term) FROM w WHERE calc.s ~ w.re), '{}') AS terms FROM calc
    )
    UPDATE cves c SET search = m.s, sort_date = m.sd, watch_terms = m.terms, priority = (cardinality(m.terms) > 0 AND m.hot)
    FROM m
    WHERE c.id = m.id AND (c.search IS DISTINCT FROM m.s OR c.sort_date IS DISTINCT FROM m.sd
      OR c.watch_terms IS DISTINCT FROM m.terms OR c.priority IS DISTINCT FROM (cardinality(m.terms) > 0 AND m.hot))
  `);
  return (res as unknown as { count?: number }).count ?? 0;
}

const HOT = sql`(cves.kev OR coalesce(cves.cvss_score, 0) >= 9 OR coalesce(cves.epss, 0) >= 0.1)`;

/** Add one watchlist term: tag only the CVEs that mention it (one regex; the trigram index narrows the scan). */
export async function applyWatchTermAdded(db: Db, term: string) {
  await db.execute(sql`
    UPDATE cves SET
      watch_terms = (SELECT array_agg(DISTINCT t ORDER BY t) FROM unnest(cves.watch_terms || ARRAY[${term}]::text[]) t),
      priority = ${HOT}
    WHERE cves.search ~ ('\\m' || regexp_replace(${term}::text, '([.+*?^$()\\[\\]{}|\\\\])', '\\\\\\1', 'g') || '\\M')
      AND NOT (${term} = ANY (cves.watch_terms))
  `);
}

/** Remove one watchlist term: untag only the CVEs that carry it (GIN index on watch_terms). */
export async function applyWatchTermRemoved(db: Db, term: string) {
  await db.execute(sql`
    UPDATE cves SET
      watch_terms = array_remove(cves.watch_terms, ${term}),
      priority = cardinality(array_remove(cves.watch_terms, ${term})) > 0 AND ${HOT}
    WHERE ${term} = ANY (cves.watch_terms)
  `);
}

/** On the watchlist (precomputed). */
export const watchMatchSql = sql`(cardinality(cves.watch_terms) > 0)`;
/** Watched AND (actively exploited OR CVSS >= 9 OR EPSS >= 10%) (precomputed). */
export const prioritySql = sql`cves.priority`;

/** Pull every CVE id out of free text (an article, an advisory, a list). Upper-cased, de-duplicated, in order. */
export function extractCveIds(text: string): string[] {
  return [...new Set((text.match(/CVE-\d{4}-\d{4,7}/gi) ?? []).map((x) => x.toUpperCase()))];
}

export const DEFAULT_WATCHLIST = [
  "nginx", "openssh", "openssl", "postgresql", "mysql", "redis", "docker", "containerd", "linux kernel",
  "node.js", "next.js", "react", "php", "wordpress", "woocommerce", "elementor", "openvpn", "cloudflare", "ubuntu",
];
