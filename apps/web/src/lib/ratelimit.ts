import "server-only";
import { createHash } from "node:crypto";
import { getSql } from "@vigil/db";

/*
 * Database-backed limiter for public endpoints: survives restarts and redeploys.
 * Visitors are identified by a salted SHA-256 of their IP (Cloudflare's cf-connecting-ip first).
 */
export type Limit = { max: number; seconds: number; label: string };

export function visitorId(h: Headers): string {
  const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? "unknown";
  return createHash("sha256").update(`vigil-rl:${process.env.SESSION_SECRET ?? ""}:${ip}`).digest("hex").slice(0, 32);
}

/**
 * Records one hit and reports whether it is allowed. Per-visitor limits are checked against this
 * visitor's hits; `globalLimits` against everyone's. A refused request is not counted.
 */
export async function hit(bucket: string, who: string, limits: Limit[], globalLimits: Limit[] = []):
  Promise<{ ok: true } | { ok: false; retryAfter: number; reason: string }> {
  const q = getSql();
  const longest = Math.max(...[...limits, ...globalLimits].map((l) => l.seconds));
  const rows = await q<Array<{ who: string; age: number }>>`
    SELECT who, EXTRACT(EPOCH FROM now() - at)::float AS age FROM rate_hits
    WHERE bucket = ${bucket} AND at > now() - make_interval(secs => ${longest})`;
  const check = (l: Limit, mine: boolean) => {
    const ages = rows.filter((r) => !mine || r.who === who).map((r) => r.age).filter((a) => a < l.seconds).sort((a, b) => b - a);
    if (ages.length < l.max) return null;
    return { retryAfter: Math.max(1, Math.ceil(l.seconds - ages[ages.length - l.max])), reason: l.label };
  };
  for (const l of limits) { const r = check(l, true); if (r) return { ok: false, ...r }; }
  for (const l of globalLimits) { const r = check(l, false); if (r) return { ok: false, ...r }; }
  await q`INSERT INTO rate_hits (bucket, who) VALUES (${bucket}, ${who})`;
  if (Math.random() < 0.02) await q`DELETE FROM rate_hits WHERE at < now() - interval '2 days'`; // light cleanup
  return { ok: true };
}
