import type { CheckCategory } from "./schema";

/** What a failed check looked like. Stored on failed checks, incidents and the current state. */
export type CheckDetail = {
  statusText?: string;   // "Bad Gateway"
  server?: string;       // Server header
  cfRay?: string;        // Cloudflare request id: quote it to Cloudflare / your host
  via?: string;
  contentType?: string;
  title?: string;        // <title> of the error page
  excerpt?: string;      // first visible text of the error page
  finalUrl?: string;     // where redirects ended, when different from the monitored URL
  retryAfter?: string;
  errorCode?: string;    // network-level: ECONNREFUSED, CERT_HAS_EXPIRED, ...
  errorMessage?: string;
  keyword?: string;
};

export const CATEGORY_LABEL: Record<CheckCategory, string> = {
  healthy: "Healthy",
  slow: "Slow",
  client_error: "Client error (4xx)",
  server_error: "Server error (5xx)",
  cf_edge: "Cloudflare edge error",
  timeout: "Timeout",
  dns: "DNS failure",
  connection: "Connection failure",
  tls: "TLS / certificate problem",
  unexpected: "Unexpected response",
  not_found: "Not found (404)",
  forbidden: "Forbidden (403)",
  bot_challenge: "Bot protection challenge",
  auth_required: "Login required (401)",
  rate_limited: "Rate limited (429)",
  unavailable: "Unavailable (503)",
};

const REASON: Record<number, string> = {
  400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 408: "Request Timeout",
  410: "Gone", 429: "Too Many Requests", 500: "Internal Server Error", 501: "Not Implemented", 502: "Bad Gateway",
  503: "Service Unavailable", 504: "Gateway Timeout", 520: "Web Server Returned an Unknown Error", 521: "Web Server Is Down",
  522: "Connection Timed Out", 523: "Origin Is Unreachable", 524: "A Timeout Occurred", 525: "SSL Handshake Failed",
  526: "Invalid SSL Certificate", 530: "Origin DNS Error",
};

const HTTP: Record<number, string> = {
  401: "The site asked for a login (401), so the page is behind authentication.",
  403: "The site refused the request (403). A firewall, WAF or bot protection may be blocking the monitor.",
  404: "The page was not found (404). The URL may have moved or been deleted.",
  410: "The page is gone (410).",
  429: "The site is rate-limiting requests (429).",
  500: "The site's application threw an error while building the page (500).",
  502: "A proxy or load balancer in front of the site got no valid answer from the app behind it (502). Usually the app is stopped, restarting or crashing.",
  503: "The server says it is temporarily unavailable (503): overloaded, restarting or in maintenance mode.",
  504: "A proxy gave up waiting for the app behind it (504). The app is hung or very slow.",
  520: "Cloudflare got an empty or invalid reply from the origin server (520).",
  521: "The origin web server refused Cloudflare's connection (521). The web server is most likely down.",
  522: "Cloudflare timed out connecting to the origin server (522). The server may be overloaded or firewalled.",
  523: "Cloudflare could not reach the origin server (523). Check the origin IP / DNS record.",
  524: "The origin accepted the connection but took more than 100 s to answer (524).",
  525: "The TLS handshake between Cloudflare and the origin failed (525).",
  526: "The origin's TLS certificate is invalid, so Cloudflare refused it (526).",
  530: "Cloudflare could not route to the origin (530), often a DNS or tunnel problem.",
};

const NET: Record<string, string> = {
  ECONNREFUSED: "Nothing is accepting connections on the server's port. The web server is probably stopped.",
  ECONNRESET: "The server dropped the connection in the middle of the request.",
  EHOSTUNREACH: "The server's network can't be reached.",
  ENETUNREACH: "The server's network can't be reached.",
  ENOTFOUND: "The domain name doesn't resolve. DNS records may be missing or the domain may have expired.",
  EAI_AGAIN: "The DNS lookup failed temporarily.",
  CERT_HAS_EXPIRED: "The site's TLS certificate has expired.",
  ERR_TLS_CERT_ALTNAME_INVALID: "The TLS certificate doesn't cover this domain name.",
  DEPTH_ZERO_SELF_SIGNED_CERT: "The site uses a self-signed certificate.",
  SELF_SIGNED_CERT_IN_CHAIN: "The certificate chain contains a self-signed certificate.",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "The certificate chain is incomplete (a missing intermediate certificate).",
  UND_ERR_CONNECT_TIMEOUT: "Connecting to the server timed out.",
  UND_ERR_HEADERS_TIMEOUT: "The server accepted the connection but never started answering.",
  UND_ERR_SOCKET: "The connection broke unexpectedly.",
};

export const reasonPhrase = (code: number) => REASON[code] ?? "";

/** "502 Bad Gateway", "ECONNREFUSED", "Timeout" */
export function statusLine(c: { category: CheckCategory; statusCode: number | null; detail?: CheckDetail | null }): string {
  if (c.statusCode) return `${c.statusCode} ${c.detail?.statusText || reasonPhrase(c.statusCode)}`.trim();
  return c.detail?.errorCode ?? CATEGORY_LABEL[c.category];
}

/** One plain-English sentence on what went wrong. */
export function explain(c: { category: CheckCategory; statusCode: number | null; error?: string | null; detail?: CheckDetail | null }, timeoutMs?: number): string {
  const d = c.detail ?? {};
  if (c.category === "healthy") return "The site answered normally.";
  if (c.category === "slow") return "The site answered, but slower than its slow threshold.";
  if (c.category === "unexpected" && (d.keyword || c.error?.startsWith("keyword"))) {
    return `The page loaded, but the text it should contain${d.keyword ? ` ("${d.keyword}")` : ""} was missing.`;
  }
  if (c.category === "bot_challenge") {
    return "A bot-protection page answered instead of the site (for example Cloudflare's \"Just a moment...\"). People can probably still use the site, but automated checks are being blocked: allow Vigil's IP address in the firewall or WAF.";
  }
  if (c.category === "rate_limited" || (c.category === "unavailable" && d.retryAfter)) {
    const base = c.category === "rate_limited" ? "The site is rate-limiting requests (429)." : HTTP[503];
    return `${base}${d.retryAfter ? ` It asked us to wait ${/^\d+$/.test(d.retryAfter) ? `${d.retryAfter} s` : `until ${d.retryAfter}`}, and Vigil does.` : " Vigil checks less often until it recovers."}`;
  }
  if (c.statusCode) {
    return HTTP[c.statusCode] ?? (c.statusCode >= 500 ? `The server returned an error (${c.statusCode}).` : c.statusCode >= 400 ? `The site rejected the request (${c.statusCode}).` : `Unexpected HTTP status ${c.statusCode}.`);
  }
  if (c.category === "timeout") return `No answer within ${timeoutMs ? `${Math.round(timeoutMs / 1000)} s` : "the time limit"}. The server is overloaded, hung or unreachable.`;
  const code = d.errorCode ?? c.error?.match(/^([A-Z_]+):/)?.[1];
  if (code && NET[code]) return NET[code];
  if (code && /CERT|TLS|SSL/.test(code)) return "The site's TLS certificate could not be verified.";
  if (c.category === "dns") return "The domain name could not be resolved.";
  if (c.category === "tls") return "The secure (TLS) connection to the site failed.";
  return "The monitor could not connect to the site.";
}
