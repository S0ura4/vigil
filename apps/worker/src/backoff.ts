import type { CheckCategory } from "@vigil/db";

/*
 * How long to wait before re-checking a site that is failing. Goals:
 *  - confirm an outage at full speed (the first `failThreshold` failures use the normal interval),
 *  - then stop piling load onto a struggling server: double the wait per failure, up to a cap,
 *  - obey Retry-After on 429 / 503, within reason (max 1 h),
 *  - return to the normal interval on the first success (the caller passes ok=true).
 * Returns null when the normal interval applies.
 */
const CAP: Partial<Record<CheckCategory, number>> = {
  // overloaded / unreachable: recover detection within 5 minutes
  timeout: 300, connection: 300, server_error: 300, cf_edge: 300, unavailable: 300, unexpected: 300,
  // won't fix itself quickly, and hammering a WAF can get the checker banned
  not_found: 600, forbidden: 600, auth_required: 600, client_error: 600, dns: 600, tls: 600,
  rate_limited: 900, bot_challenge: 900,
};

export function retryAfterSec(v: string | undefined, now = Date.now()): number | null {
  if (!v) return null;
  if (/^\d+$/.test(v.trim())) return Number(v.trim());
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : Math.max(0, Math.round((t - now) / 1000));
}

export function backoffSec(o: { ok: boolean; category: CheckCategory; consecutiveFails: number; failThreshold: number; intervalSec: number; retryAfter?: string }): number | null {
  if (o.ok) return null;
  const ra = (o.category === "rate_limited" || o.category === "unavailable" || o.category === "bot_challenge") ? retryAfterSec(o.retryAfter) : null;
  if (o.consecutiveFails < o.failThreshold) return ra && ra > o.intervalSec ? Math.min(ra, 3600) : null;
  const n = o.consecutiveFails - o.failThreshold + 1;          // 1 on the confirming failure
  const cap = Math.max(o.intervalSec, CAP[o.category] ?? 300);
  let wait = Math.min(cap, o.intervalSec * 2 ** n);
  if (ra) wait = Math.max(wait, Math.min(ra, 3600));
  return wait > o.intervalSec ? wait : null;
}
