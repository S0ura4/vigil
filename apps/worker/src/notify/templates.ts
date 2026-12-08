import type { CheckCategory } from "@vigil/db";

export const CATEGORY_LABEL: Record<CheckCategory, string> = {
  healthy: "Healthy",
  slow: "Slow",
  client_error: "Client error (4xx)",
  server_error: "Server error (5xx)",
  cf_edge: "Cloudflare edge error (52x)",
  timeout: "Timeout",
  dns: "DNS failure",
  connection: "Connection failure",
  tls: "TLS / certificate",
  unexpected: "Unexpected response",
  not_found: "Not found (404)",
  forbidden: "Forbidden (403)",
  bot_challenge: "Bot protection challenge",
  auth_required: "Login required (401)",
  rate_limited: "Rate limited (429)",
  unavailable: "Unavailable (503)",
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function fmtDuration(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

/**
 * Table-based, inline-styled HTML. Outlook desktop renders with Word's engine:
 * no flexbox, no grid, no external CSS, no rgba — tables + bgcolor only.
 */
export function emailHtml(opts: {
  accent: string;          // hex
  badge: string;           // DOWN / RECOVERED / ...
  title: string;
  rows: Array<[string, string]>;
  link?: string;
  footer?: string;
}): string {
  const rows = opts.rows
    .map(
      ([k, v]) => `<tr>
  <td style="padding:6px 12px 6px 0;font:13px Segoe UI,Arial,sans-serif;color:#6b7280;white-space:nowrap;vertical-align:top">${esc(k)}</td>
  <td style="padding:6px 0;font:13px Segoe UI,Arial,sans-serif;color:#111827">${esc(v)}</td>
</tr>`,
    )
    .join("");
  const button = opts.link
    ? `<tr><td style="padding-top:18px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td bgcolor="#111827" style="padding:10px 18px"><a href="${esc(opts.link)}" style="font:600 13px Segoe UI,Arial,sans-serif;color:#ffffff;text-decoration:none">Open in Vigil</a></td>
</tr></table></td></tr>`
    : "";
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f3f4f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f3f4f6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="border:1px solid #e5e7eb">
<tr><td bgcolor="${opts.accent}" height="4" style="font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:24px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="font:700 11px Segoe UI,Arial,sans-serif;letter-spacing:1px;color:${opts.accent}">${esc(opts.badge)}</td></tr>
<tr><td style="padding:6px 0 16px;font:600 20px Segoe UI,Arial,sans-serif;color:#111827">${esc(opts.title)}</td></tr>
<tr><td><table role="presentation" cellpadding="0" cellspacing="0">${rows}</table></td></tr>
${button}
</table></td></tr>
<tr><td style="padding:14px 28px;border-top:1px solid #e5e7eb;font:12px Segoe UI,Arial,sans-serif;color:#9ca3af">${esc(opts.footer ?? "Vigil uptime monitor")}</td></tr>
</table></td></tr></table></body></html>`;
}

export const COLORS = { down: "#dc2626", recovered: "#16a34a", reminder: "#d97706", upstream: "#7c3aed" } as const;
