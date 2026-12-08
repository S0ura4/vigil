import type { Monitor } from "@vigil/db";
import { reasonPhrase, type CheckDetail } from "@vigil/db/explain";
import { classify, type Classification } from "./classify";

export type CheckResult = Classification & {
  statusCode: number | null;
  latencyMs: number;
  finalUrl: string | null;
  error: string | null;
  detail: CheckDetail | null;
};

/** Read at most `max` bytes of the body, then hang up. Error pages are small; never download a whole site. */
async function readSnippet(res: Response, max = 16_384): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  try {
    while (n < max) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      n += value.length;
    }
  } catch { /* partial body is fine */ } finally {
    reader.cancel().catch(() => {});
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks).subarray(0, max));
}

const ENT: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'" };
const decode = (s: string) => s.replace(/&(nbsp|amp|lt|gt|quot|apos|#39);/g, (m) => ENT[m] ?? m);

/** Title + first visible text of an error page. */
function pageInfo(body: string, contentType: string): { title?: string; excerpt?: string } {
  if (!body) return {};
  if (!/html|text|json|xml/i.test(contentType)) return {};
  const title = decode(body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim().slice(0, 160) || undefined;
  let text = decode(
    body.replace(/<head[\s\S]*?<\/head>/i, " ").replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ").trim();
  if (title && text.startsWith(title)) text = text.slice(title.length).trim();
  return { title, excerpt: text.slice(0, 280) || undefined };
}

const UA = "VigilMonitor/0.1 (+uptime check)";

/** Walk an error's cause chain for a Node/undici error code (fetch wraps everything in TypeError). */
function errorCode(err: unknown): { code?: string; name?: string; message: string } {
  let e: any = err;
  const name = e?.name;
  for (let i = 0; e && i < 5; i++) {
    if (typeof e.code === "string") return { code: e.code, name, message: `${e.code}: ${e.message ?? ""}`.trim() };
    // Node tries IPv4 and IPv6 in parallel; a refused connection arrives as AggregateError { errors: [...] }.
    const inner = Array.isArray(e.errors) ? e.errors.find((x: any) => typeof x?.code === "string") : null;
    if (inner) return { code: inner.code, name, message: `${inner.code}: ${inner.message ?? ""}`.trim() };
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
    const latencyMs = Math.round(performance.now() - started); // time to first response, not to full download
    let keywordMissing = false;
    let body: string | null = null;
    if (m.keyword && m.method !== "HEAD") {
      body = await res.text();
      keywordMissing = !body.includes(m.keyword);
    }
    const c = classify({ kind: "response", statusCode: res.status, latencyMs, keywordMissing }, m.expectedCodes, m.slowMs);
    if (c.ok) {
      if (body === null) await res.body?.cancel();
      return { ...c, statusCode: res.status, latencyMs, finalUrl: res.url || null, error: null, detail: null };
    }
    // Failed: keep what the server said so the alert can explain it.
    const h = res.headers;
    const contentType = h.get("content-type") ?? "";
    const page = pageInfo(body ?? (m.method === "HEAD" ? "" : await readSnippet(res)), contentType);
    const statusText = res.statusText || reasonPhrase(res.status) || undefined;
    const detail: CheckDetail = {
      statusText,
      server: h.get("server") ?? undefined,
      cfRay: h.get("cf-ray") ?? undefined,
      via: h.get("via") ?? undefined,
      contentType: contentType || undefined,
      retryAfter: h.get("retry-after") ?? undefined,
      finalUrl: res.url && res.url !== m.url ? res.url : undefined,
      keyword: keywordMissing ? m.keyword ?? undefined : undefined,
      ...page,
    };
    const challenge = [403, 429, 503].includes(res.status) &&
      (h.get("cf-mitigated") === "challenge" || /just a moment|attention required|checking your browser|ddos-guard|are you a robot|captcha/i.test(page.title ?? ""));
    if (challenge) c.category = "bot_challenge";
    const error = keywordMissing
      ? `keyword not found: ${m.keyword}`
      : `HTTP ${res.status}${statusText ? ` ${statusText}` : ""}${page.title && page.title !== `${res.status} ${statusText}` ? ` · ${page.title}` : ""}`.slice(0, 500);
    return { ...c, statusCode: res.status, latencyMs, finalUrl: res.url || null, error, detail };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    const { code, name, message } = errorCode(err);
    const c = classify({ kind: "error", code, name }, m.expectedCodes, m.slowMs);
    const timedOut = name === "TimeoutError" || name === "AbortError";
    const detail: CheckDetail = {
      errorCode: code ?? (timedOut ? "TIMEOUT" : undefined),
      errorMessage: timedOut ? `no response within ${Math.round(m.timeoutMs / 1000)} s` : message.slice(0, 300),
    };
    return { ...c, statusCode: null, latencyMs, finalUrl: null, error: (timedOut ? `timeout after ${Math.round(m.timeoutMs / 1000)} s` : message).slice(0, 500), detail };
  }
}
