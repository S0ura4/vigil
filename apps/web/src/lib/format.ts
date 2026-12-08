export type Category =
  | "healthy" | "slow" | "client_error" | "server_error" | "cf_edge"
  | "timeout" | "dns" | "connection" | "tls" | "unexpected";

export const CATEGORIES: Array<{ id: Category; label: string; tone: "ok" | "warn" | "bad" }> = [
  { id: "healthy", label: "Healthy", tone: "ok" },
  { id: "slow", label: "Slow", tone: "warn" },
  { id: "client_error", label: "4xx", tone: "bad" },
  { id: "server_error", label: "5xx", tone: "bad" },
  { id: "cf_edge", label: "Cloudflare 52x", tone: "bad" },
  { id: "timeout", label: "Timeout", tone: "bad" },
  { id: "dns", label: "DNS", tone: "bad" },
  { id: "connection", label: "Connection", tone: "bad" },
  { id: "tls", label: "TLS", tone: "bad" },
  { id: "unexpected", label: "Unexpected", tone: "warn" },
];

export const categoryLabel = (c: string | null | undefined) => CATEGORIES.find((x) => x.id === c)?.label ?? "—";
export const categoryTone = (c: string | null | undefined) => CATEGORIES.find((x) => x.id === c)?.tone ?? "muted";

export function ago(d: Date | string | null | undefined): string {
  if (!d) return "never";
  const s = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function duration(from: Date | string | null | undefined, to: Date | string = new Date()): string {
  if (!from) return "—";
  const m = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000));
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export const host = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

export const pct = (n: number | null) => (n === null ? "—" : `${n >= 99.995 ? "100" : n.toFixed(2)}%`);
