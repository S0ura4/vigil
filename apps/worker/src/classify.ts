import type { CheckCategory } from "@vigil/db";

/** Parse "200-399,401,418" into a matcher. Invalid parts are ignored; empty -> 200-399. */
export function parseExpected(spec: string): (code: number) => boolean {
  const ranges: Array<[number, number]> = [];
  for (const part of spec.split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d{3})(?:\s*-\s*(\d{3}))?$/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    ranges.push([Math.min(a, b), Math.max(a, b)]);
  }
  if (ranges.length === 0) ranges.push([200, 399]);
  return (code) => ranges.some(([a, b]) => code >= a && code <= b);
}

const TLS_CODES = /^(CERT_|ERR_TLS|ERR_SSL|UNABLE_TO_|DEPTH_ZERO|SELF_SIGNED|HOSTNAME_MISMATCH|ERR_CERT)/;

/** Map a low-level network error code to a category. */
export function categorizeError(code: string | undefined, name?: string): CheckCategory {
  if (name === "TimeoutError" || name === "AbortError") return "timeout";
  switch (code) {
    case "ETIMEDOUT":
    case "UND_ERR_CONNECT_TIMEOUT":
    case "UND_ERR_HEADERS_TIMEOUT":
    case "UND_ERR_BODY_TIMEOUT":
      return "timeout";
    case "ENOTFOUND":
    case "EAI_AGAIN":
    case "EAI_NODATA":
    case "EAI_NONAME":
      return "dns";
    case "ECONNREFUSED":
    case "ECONNRESET":
    case "EHOSTUNREACH":
    case "ENETUNREACH":
    case "EPIPE":
    case "UND_ERR_SOCKET":
    case "UND_ERR_CLOSED":
      return "connection";
  }
  if (code && TLS_CODES.test(code)) return "tls";
  return "connection";
}

export type ClassifyInput =
  | { kind: "response"; statusCode: number; latencyMs: number; keywordMissing?: boolean }
  | { kind: "error"; code?: string; name?: string };

export type Classification = { ok: boolean; category: CheckCategory };

export function classify(input: ClassifyInput, expected: string, slowMs: number): Classification {
  if (input.kind === "error") return { ok: false, category: categorizeError(input.code, input.name) };

  const { statusCode, latencyMs } = input;
  if (parseExpected(expected)(statusCode)) {
    if (input.keywordMissing) return { ok: false, category: "unexpected" };
    return { ok: true, category: latencyMs > slowMs ? "slow" : "healthy" };
  }
  if ((statusCode >= 520 && statusCode <= 526) || statusCode === 530) return { ok: false, category: "cf_edge" };
  if (statusCode === 503) return { ok: false, category: "unavailable" };
  if (statusCode >= 500) return { ok: false, category: "server_error" };
  if (statusCode === 404 || statusCode === 410) return { ok: false, category: "not_found" };
  if (statusCode === 401 || statusCode === 407) return { ok: false, category: "auth_required" };
  if (statusCode === 403) return { ok: false, category: "forbidden" };
  if (statusCode === 429) return { ok: false, category: "rate_limited" };
  if (statusCode >= 400) return { ok: false, category: "client_error" };
  return { ok: false, category: "unexpected" };
}
