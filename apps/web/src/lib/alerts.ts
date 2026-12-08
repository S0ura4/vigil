import "server-only";
import { pickMeme } from "@vigil/db/memes";
import { getSql } from "@vigil/db";
import { buildSampleEmail, type AlertKind, type EmailCheck } from "@vigil/db/email";
import type { CheckDetail } from "@vigil/db/explain";

export const KINDS: AlertKind[] = ["down", "reminder", "recovered"];
export const isKind = (k: unknown): k is AlertKind => typeof k === "string" && (KINDS as string[]).includes(k);
export const alertTz = () => process.env.ALERT_TZ || "UTC";
export const baseUrl = () => process.env.PUBLIC_BASE_URL || "http://localhost:3000";

/** Same inputs the worker uses for a test send, so the preview matches what arrives. */
export async function sampleFor(kind: AlertKind, monitorId: string | null) {
  const q = getSql();
  const [m] = monitorId ? await q<Array<{ id: string; name: string; url: string; timeout_ms: number }>>`SELECT id, name, url, timeout_ms FROM monitors WHERE id = ${monitorId}` : [];
  const [f] = m
    ? await q<Array<{ category: EmailCheck["category"]; status_code: number | null; latency_ms: number; error: string | null; detail: CheckDetail | null }>>`
        SELECT category, status_code, latency_ms, error, detail FROM checks WHERE monitor_id = ${m.id} AND NOT ok ORDER BY checked_at DESC LIMIT 1`
    : [];
  return buildSampleEmail({
    kind,
    monitor: m ? { id: m.id, name: m.name, url: m.url, timeoutMs: m.timeout_ms } : null,
    lastFailure: f ? { category: f.category, statusCode: f.status_code, latencyMs: f.latency_ms, error: f.error, detail: f.detail } : null,
    baseUrl: baseUrl(),
    tz: alertTz(),
    meme: await pickMeme(kind),
  });
}
