import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { getSql } from "@vigil/db";
import { cleanServer, cleanSites, type FoundSite, type ServerInfo } from "@vigil/db/checkup";
import { currentUser } from "./auth";

/*
 * Connected servers. The agent on a server calls /api/agent/* with its own token; admins manage servers on /servers.
 * Tokens and codes are random 128+ bit values, so a plain SHA-256 is enough to store them safely.
 */
export const CODE_MINUTES = 30;
export const AUTO_MINUTES = 5;
export const POLL_SEC = 15;
const MAX_BODY = 600_000;

export const newSecret = (bytes = 32) => randomBytes(bytes).toString("hex");
export const hashSecret = (s: string) => createHash("sha256").update(s).digest("hex");
export const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
export const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "");
/** Timestamps come back from raw queries as Postgres text; browsers want ISO. */
export const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
export const audit = (msg: string) => console.log(`[audit] ${new Date().toISOString()} ${msg}`);

export async function agentFrom(req: Request): Promise<{ id: string; name: string } | null> {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const [a] = await getSql()<Array<{ id: string; name: string }>>`SELECT id, name FROM agents WHERE token_hash = ${hashSecret(m[1])}`;
  return a ?? null;
}

export async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return null;
  const t = await req.text();
  if (t.length > MAX_BODY) return null;
  try {
    const v = JSON.parse(t);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** The signed-in admin, or the response to send instead. (proxy.ts already blocks /servers; this is the second lock.) */
export async function adminOnly(req: Request) {
  const me = await currentUser(req.headers);
  return me?.role === "admin" ? { me, no: null } : { me: null, no: Response.json({ error: "Only an admin can do that." }, { status: 403 }) };
}

/** A fresh one-time code for this server. The plain code is shown once and never stored. */
export async function issueCode(agentId: string): Promise<string | null> {
  const code = newSecret(16);
  const r = await getSql()`
    UPDATE agents SET enroll_hash = ${hashSecret(code)}, enroll_expires_at = now() + make_interval(mins => ${CODE_MINUTES}) WHERE id = ${agentId}`;
  return r.count ? code : null;
}

export type SiteMatch = FoundSite & { monitorId: string | null; monitorName: string | null; linked: boolean; linkedElsewhere: string | null };
export type ServerRow = { id: string; name: string; hostname: string | null; version: string | null; connected: boolean; lastSeenAt: string | null; server: ServerInfo | null; checker: boolean; checkerReady: boolean; sites: SiteMatch[] };

export async function listServers(): Promise<ServerRow[]> {
  const q = getSql();
  const [rows, mons, links] = await Promise.all([
    q<Array<{ id: string; name: string; hostname: string | null; version: string | null; connected: boolean; last_seen_at: string | null; server: unknown; sites: unknown; checker: boolean; checker_ready: boolean }>>`
      SELECT id, checker, checker_ready, name, hostname, version, token_hash IS NOT NULL AS connected, last_seen_at, server, sites FROM agents ORDER BY created_at`,
    q<Array<{ id: string; name: string; url: string }>>`SELECT id, name, url FROM monitors ORDER BY length(url)`,
    q<Array<{ monitor_id: string; agent_id: string; agent: string }>>`SELECT l.monitor_id, l.agent_id, a.name AS agent FROM agent_links l JOIN agents a ON a.id = l.agent_id`,
  ]);
  const byHost = new Map<string, { id: string; name: string }>();
  for (const m of mons) {
    try {
      const h = bareHost(new URL(m.url).hostname);
      if (!byHost.has(h)) byHost.set(h, m);
    } catch { /* not a URL */ }
  }
  const linkOf = new Map(links.map((l) => [l.monitor_id, l]));
  return rows.map((r) => ({
    id: r.id, name: r.name, hostname: r.hostname, version: r.version, connected: r.connected, lastSeenAt: iso(r.last_seen_at),
    server: r.server ? cleanServer(r.server) : null, checker: r.checker, checkerReady: r.checker_ready,
    sites: cleanSites(r.sites).map((s) => {
      const m = byHost.get(s.host);
      const l = m && linkOf.get(m.id);
      return { ...s, monitorId: m?.id ?? null, monitorName: m?.name ?? null, linked: l?.agent_id === r.id, linkedElsewhere: l && l.agent_id !== r.id ? l.agent : null };
    }),
  }));
}
