import type { CheckCategory } from "./schema";
import { CATEGORY_LABEL, explain, statusLine, type CheckDetail } from "./explain";

/*
 * Alert emails. Shared by the worker (real alerts, test sends) and the web app (preview), so what you
 * preview is byte-for-byte what gets sent.
 * Outlook desktop renders with Word: tables, bgcolor and inline styles only. No flex/grid/rgba/external CSS.
 */

export type AlertKind = "down" | "recovered" | "reminder";
export type EmailCheck = { category: CheckCategory; statusCode: number | null; latencyMs: number; error: string | null; detail: CheckDetail | null };
export type AlertEmailInput = {
  kind: AlertKind;
  monitor: { id: string; name: string; url: string };
  check: EmailCheck;              // the check that triggered this email
  cause?: EmailCheck | null;      // recovered: what it was down with
  since?: Date | null;            // incident start
  now: Date;
  recent?: Array<{ ok: boolean; category: CheckCategory }>; // oldest -> newest
  timeoutMs?: number;
  baseUrl: string;
  tz: string;
  test?: boolean;
  meme?: { title: string; from: string | null; gif: string; page: string } | null;
};
export type BuiltEmail = { subject: string; html: string; text: string; telegram: string };

const THEME = {
  down: { accent: "#dc2626", soft: "#fef2f2", ink: "#991b1b", badge: "DOWN" },
  reminder: { accent: "#d97706", soft: "#fffbeb", ink: "#92400e", badge: "STILL DOWN" },
  recovered: { accent: "#16a34a", soft: "#f0fdf4", ink: "#166534", badge: "BACK UP" },
} as const;

const SANS = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "Consolas,'SFMono-Regular',Menlo,monospace";
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const font = (size: number, color: string, weight = 400, family = SANS) => `font-family:${family};font-size:${size}px;line-height:1.5;color:${color};font-weight:${weight};`;

export function fmtDuration(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

export function fmtTime(d: Date, tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "short" }).format(d);
  } catch {
    return d.toUTCString();
  }
}

export function hostOf(u: string) {
  try { return new URL(u).host; } catch { return u; }
}

const CELL = (ok: boolean, c: CheckCategory) => (ok ? (c === "slow" ? "#f59e0b" : "#22c55e") : c === "bot_challenge" || c === "rate_limited" ? "#d97706" : "#ef4444");

/** Rows for the "What we saw" box. */
function evidence(c: EmailCheck): Array<[string, string]> {
  const d = c.detail ?? {};
  const rows: Array<[string, string]> = [["Result", `${statusLine(c)} · ${CATEGORY_LABEL[c.category]}`]];
  if (d.server) rows.push(["Server", d.server]);
  if (d.cfRay) rows.push(["Cloudflare Ray ID", d.cfRay]);
  if (d.via) rows.push(["Via", d.via]);
  if (d.title) rows.push(["Page title", d.title]);
  if (d.excerpt) rows.push(["Page said", d.excerpt.length > 220 ? `${d.excerpt.slice(0, 220)}…` : d.excerpt]);
  if (d.errorCode || d.errorMessage) rows.push(["Network error", [d.errorCode, d.errorMessage?.replace(`${d.errorCode}: `, "")].filter(Boolean).join(" · ")]);
  if (d.finalUrl) rows.push(["Redirected to", d.finalUrl]);
  if (d.retryAfter) rows.push(["Retry-After", d.retryAfter]);
  if (!d.title && !d.excerpt && !d.errorCode && c.error && !c.error.startsWith("HTTP ")) rows.push(["Error", c.error]);
  rows.push(["Response time", `${c.latencyMs} ms`]);
  return rows;
}

export function buildAlertEmail(i: AlertEmailInput): BuiltEmail {
  const t = THEME[i.kind];
  const host = hostOf(i.monitor.url);
  const failing = i.kind === "recovered" ? i.cause ?? null : i.check;
  const status = failing ? statusLine(failing) : "";
  const downFor = i.since ? fmtDuration(i.now.getTime() - i.since.getTime()) : null;
  const link = `${i.baseUrl.replace(/\/$/, "")}/monitors/${i.monitor.id}`;
  const pre = i.test ? "[TEST] " : "";

  const subject =
    i.kind === "down" ? `${pre}[DOWN] ${host}: ${status}`
    : i.kind === "reminder" ? `${pre}[STILL DOWN] ${host}: ${downFor ?? "ongoing"}, ${status}`
    : `${pre}[BACK UP] ${host} is responding again${downFor ? ` after ${downFor}` : ""}`;

  const headline = i.kind === "down" ? `${host} is down` : i.kind === "reminder" ? `${host} is still down` : `${host} is back up`;
  const lead =
    i.kind === "recovered"
      ? `It answered normally again${downFor ? ` after being down for ${downFor}` : ""}.${failing ? ` The problem was: ${explain(failing, i.timeoutMs)}` : ""}`
      : explain(i.check, i.timeoutMs);

  const facts: Array<[string, string]> =
    i.kind === "recovered"
      ? [
          ["Was down for", downFor ?? "—"],
          ["Back up at", fmtTime(i.now, i.tz)],
          ["Went down at", i.since ? fmtTime(i.since, i.tz) : "—"],
          ["Now", `${i.check.statusCode ?? "OK"} · ${i.check.latencyMs} ms`],
        ]
      : [
          ["Status", status],
          [i.kind === "reminder" ? "Down for" : "Response time", i.kind === "reminder" ? downFor ?? "—" : `${i.check.latencyMs} ms`],
          ["Down since", i.since ? fmtTime(i.since, i.tz) : fmtTime(i.now, i.tz)],
          ["Detected", fmtTime(i.now, i.tz)],
        ];

  const factCell = ([k, v]: [string, string]) =>
    `<td width="50%" valign="top" align="left" bgcolor="#f9fafb" style="padding:12px 14px;border:1px solid #eef0f3">
<div style="${font(11, "#6b7280", 600)}letter-spacing:.04em;text-transform:uppercase">${esc(k)}</div>
<div style="${font(15, "#111827", 600)}padding-top:2px">${esc(v)}</div></td>`;
  const factsHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="margin:0 -6px">
<tr>${factCell(facts[0])}${factCell(facts[1])}</tr><tr>${factCell(facts[2])}${factCell(facts[3])}</tr></table>`;

  const recent = (i.recent ?? []).slice(-30);
  const strip = recent.length
    ? `<tr><td style="padding:18px 28px 0">
<div style="${font(11, "#6b7280", 600)}letter-spacing:.04em;text-transform:uppercase;padding-bottom:8px">Last ${recent.length} checks</div>
<table role="presentation" cellpadding="0" cellspacing="0"><tr>${recent
        .map((r) => `<td width="12" height="22" bgcolor="${CELL(r.ok, r.category)}" style="font-size:0;line-height:0">&nbsp;</td><td width="3" style="font-size:0">&nbsp;</td>`)
        .join("")}</tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="left" style="${font(11, "#9ca3af")}padding-top:4px">older</td><td align="right" style="${font(11, "#9ca3af")}padding-top:4px">now</td></tr></table>
</td></tr>`
    : "";

  const ev = failing ? evidence(failing) : [];
  const evidenceHtml = ev.length
    ? `<tr><td style="padding:20px 28px 0">
<div style="${font(11, "#6b7280", 600)}letter-spacing:.04em;text-transform:uppercase;padding-bottom:8px">${i.kind === "recovered" ? "What the failure looked like" : "What we saw"}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f9fafb" style="border:1px solid #eef0f3;border-left:3px solid ${t.accent}">
${ev.map(([k, v]) => `<tr><td valign="top" align="left" style="${font(12, "#6b7280")}padding:7px 10px 7px 14px;white-space:nowrap">${esc(k)}</td><td align="left" style="${font(12, "#111827", 400, MONO)}padding:7px 14px 7px 0;word-break:break-word">${esc(v)}</td></tr>`).join("")}
</table></td></tr>`
    : "";

  const meme = i.meme ?? null;
  const memeHtml = meme
    ? `<tr><td style="padding:18px 28px 0" align="left">
<a href="${esc(meme.page)}" style="text-decoration:none"><img src="${esc(meme.gif)}" width="280" alt="${esc(meme.title)}" style="display:block;width:280px;max-width:100%;height:auto;border:0;border-radius:8px"></a>
<div style="${font(11, "#9ca3af")}padding-top:6px">&ldquo;${esc(meme.title)}&rdquo;${meme.from ? ` &middot; ${esc(meme.from)}` : ""} &middot; via <a href="${esc(meme.page)}" style="color:#9ca3af">Vlipsy</a></div>
</td></tr>`
    : "";

  const testBanner = i.test
    ? `<tr><td bgcolor="#fef9c3" style="${font(13, "#854d0e", 600)}padding:10px 28px">Test email: sample data, nothing is actually down.</td></tr>`
    : "";

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(lead)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f3f4f6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" bgcolor="#ffffff" align="center" style="width:100%;max-width:600px;border:1px solid #e5e7eb;border-radius:10px;text-align:left">
${testBanner}
<tr><td bgcolor="${t.accent}" height="5" style="font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:22px 28px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td align="left" style="${font(12, "#6b7280", 700)}letter-spacing:.12em">VIGIL</td>
<td align="right"><table role="presentation" align="right" cellpadding="0" cellspacing="0"><tr><td bgcolor="${t.soft}" style="${font(11, t.ink, 700)}letter-spacing:.08em;padding:4px 10px;border:1px solid ${t.accent};border-radius:999px">${t.badge}</td></tr></table></td>
</tr></table></td></tr>
<tr><td style="padding:14px 28px 0">
<div style="${font(24, "#111827", 650)}line-height:1.25">${esc(headline)}</div>
<div style="${font(15, "#374151")}padding-top:8px">${esc(lead)}</div>
</td></tr>
${memeHtml}
<tr><td style="padding:18px 28px 0">${factsHtml}</td></tr>
${strip}
${evidenceHtml}
<tr><td style="padding:24px 28px 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td bgcolor="#111827" style="border-radius:8px"><a href="${esc(link)}" style="display:inline-block;padding:11px 20px;${font(14, "#ffffff", 600)}text-decoration:none">Open ${esc(host)} in Vigil</a></td>
</tr></table></td></tr>
<tr><td style="padding:14px 28px 24px;${font(13, "#6b7280")}">Monitored URL: <a href="${esc(i.monitor.url)}" style="color:#374151">${esc(i.monitor.url)}</a></td></tr>
<tr><td style="padding:14px 28px;border-top:1px solid #eef0f3;${font(12, "#9ca3af")}">
You get this because you're on the alert list for ${esc(i.monitor.name)}. Times are ${esc(i.tz)}.<br>Vigil uptime monitor · ${esc(hostOf(i.baseUrl))}
</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    i.test ? "TEST EMAIL: sample data, nothing is actually down.\n" : "",
    headline.toUpperCase(),
    lead,
    "",
    ...facts.map(([k, v]) => `${k}: ${v}`),
    ...(recent.length ? ["", `Last ${recent.length} checks (older -> now): ${recent.map((r) => (r.ok ? (r.category === "slow" ? "s" : ".") : "X")).join("")}`] : []),
    ...(ev.length ? ["", i.kind === "recovered" ? "What the failure looked like:" : "What we saw:", ...ev.map(([k, v]) => `  ${k}: ${v}`)] : []),
    "",
    ...(meme ? ["", `Reaction: "${meme.title}"${meme.from ? ` (${meme.from})` : ""} ${meme.page}`] : []),
    `Open in Vigil: ${link}`,
    `Monitored URL: ${i.monitor.url}`,
  ].join("\n");

  const telegram = `<b>${t.badge}</b> ${esc(host)}\n${esc(i.kind === "recovered" ? `back after ${downFor ?? "?"}` : status)}\n${esc(lead).slice(0, 300)}`;
  return { subject, html, text, telegram };
}

/** Realistic sample data for previews and test sends when a site has never failed. */
export function sampleFailure(): EmailCheck {
  return {
    category: "server_error",
    statusCode: 502,
    latencyMs: 412,
    error: "HTTP 502 Bad Gateway",
    detail: { statusText: "Bad Gateway", server: "nginx/1.24.0", title: "502 Bad Gateway", excerpt: "502 Bad Gateway nginx/1.24.0" },
  };
}

/**
 * The email a test send / preview shows: real template, the site's last real failure when it has one
 * (so you see your actual error details), otherwise sample data. Used by both the web preview and the
 * worker's test sender, so the preview is exactly what arrives.
 */
export function buildSampleEmail(o: {
  kind: AlertKind;
  monitor: { id: string; name: string; url: string; timeoutMs?: number } | null;
  lastFailure: EmailCheck | null;
  baseUrl: string;
  tz: string;
  now?: Date;
  meme?: AlertEmailInput["meme"];
}): BuiltEmail {
  const now = o.now ?? new Date();
  const monitor = o.monitor ?? { id: "00000000-0000-0000-0000-000000000000", name: "example.com", url: "https://example.com/", timeoutMs: 10_000 };
  const failure = o.lastFailure ?? sampleFailure();
  const since = new Date(now.getTime() - (o.kind === "down" ? 90_000 : 34 * 60_000));
  const recent = Array.from({ length: 30 }, (_, i) =>
    o.kind === "recovered" ? { ok: i < 14 || i > 26, category: "healthy" as const } : { ok: i < 26, category: "healthy" as const });
  return buildAlertEmail({
    kind: o.kind,
    monitor: { id: monitor.id, name: monitor.name, url: monitor.url },
    check: o.kind === "recovered" ? { category: "healthy", statusCode: 200, latencyMs: 640, error: null, detail: null } : failure,
    cause: o.kind === "recovered" ? failure : null,
    since,
    now,
    recent,
    timeoutMs: monitor.timeoutMs,
    baseUrl: o.baseUrl,
    tz: o.tz,
    test: true,
    meme: o.meme,
  });
}

export const ALERT_KINDS: Array<{ kind: AlertKind; label: string }> = [
  { kind: "down", label: "Site down" },
  { kind: "reminder", label: "Still down (reminder)" },
  { kind: "recovered", label: "Back up" },
];
