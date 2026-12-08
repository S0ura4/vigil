import type { Monitor } from "@vigil/db";
import { classify, type Classification } from "./classify";

export type CheckResult = Classification & {
  statusCode: number | null;
  latencyMs: number;
  finalUrl: string | null;
  error: string | null;
};

const UA = "VigilMonitor/0.1 (+uptime check)";

/** Walk an error's cause chain for a Node/undici error code (fetch wraps everything in TypeError). */
function errorCode(err: unknown): { code?: string; name?: string; message: string } {
  let e: any = err;
  const name = e?.name;
  for (let i = 0; e && i < 5; i++) {
    if (typeof e.code === "string") return { code: e.code, name, message: `${e.code}: ${e.message ?? ""}`.trim() };
    e = e.cause;
  }
  return { name, message: String((err as any)?.message ?? err) };
}

export async function runCheck(m: Pick<Monitor, "url" | "method" | "timeoutMs" | "expectedCodes" | "slowMs" | "keyword">): Promise<CheckResult> {
  const started = performance.now();
  try {
    const res = await fetch(m.url, {
      method: m.method === "HEAD" ? "HEAD" : "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(m.timeoutMs),
      headers: { "user-agent": UA, accept: "*/*", "cache-control": "no-cache" },
    });
    let keywordMissing = false;
    if (m.keyword && m.method !== "HEAD") {
      const body = await res.text();
      keywordMissing = !body.includes(m.keyword);
    } else {
      await res.body?.cancel();
    }
    const latencyMs = Math.round(performance.now() - started);
    const c = classify({ kind: "response", statusCode: res.status, latencyMs, keywordMissing }, m.expectedCodes, m.slowMs);
    return {
      ...c,
      statusCode: res.status,
      latencyMs,
      finalUrl: res.url || null,
      error: keywordMissing ? `keyword not found: ${m.keyword}` : null,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    const { code, name, message } = errorCode(err);
    const c = classify({ kind: "error", code, name }, m.expectedCodes, m.slowMs);
    return { ...c, statusCode: null, latencyMs, finalUrl: null, error: message.slice(0, 500) };
  }
}
