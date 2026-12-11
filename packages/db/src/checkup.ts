/*
 * Server checkups: the shape of a report, cleaning what an agent sends, and the plain-English verdict.
 * Pure functions (no database), shared by the API, the pages and the tests.
 */
export type Probe = { code: number | null; ms: number; error: string | null; port?: number };
export type Part = { kind: string; name: string; status: string; detail: string; restarts: number; started: string; oom: boolean; sibling: boolean; exit: number | null; port: number | null; cpu: string; mem: string };
export type Disk = { path: string; total: number; used: number; inodesPct: number };
export type ServerInfo = { hostname: string; cpus: number; load: number[]; memTotal: number; memAvail: number; swapTotal: number; swapFree: number; uptimeSec: number; disks: Disk[]; failedUnits: string[]; rebootNeeded: boolean; oomKills: string[] };
export type Issue = { source: string; count: number; line: string; level: "error" | "warning" };
export type Top = { name: string; n: number };
export type Access = { file: string; own: boolean; total: number; minutes: number; codes: Record<string, number>; topPaths: Top[]; topErrors: Top[]; topIps: Top[] };
export type Report = {
  agent: string; host: string; error: string | null; tookMs: number;
  probes: { app: Probe | null; nginx: Probe | null; public: Probe | null };
  parts: Part[]; server: ServerInfo; access: Access | null; issues: Issue[];
  logs: Array<{ source: string; lines: string[]; note: string | null }>;
};
export type Outside = { status: string | null; category: string | null; latencyMs: number | null };
export type Verdict = { tone: "ok" | "warn" | "bad"; title: string; detail: string };

// ---------------------------------------------------------------- cleaning
// A connected server could be hacked one day, so nothing it sends is trusted: every field is forced to its type and size.
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown, max = 200) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, max).replace(/[\u0000-\u0008\u000b-\u001f\u007f\ud800-\udfff]/gu, "") : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const arr = <T>(v: unknown, max: number, f: (x: unknown) => T): T[] => (Array.isArray(v) ? v.slice(0, max).map((x) => f(x)) : []);

const probe = (v: unknown): Probe | null => {
  if (!v) return null;
  const o = obj(v);
  return { code: num(o.code) || null, ms: num(o.ms), error: str(o.error) || null, port: num(o.port) || undefined };
};
const top = (v: unknown) => arr(v, 5, (x) => ({ name: str(obj(x).name, 160), n: num(obj(x).n) }));

export function cleanServer(v: unknown): ServerInfo {
  const o = obj(v);
  return {
    hostname: str(o.hostname), cpus: Math.max(1, num(o.cpus)), load: arr(o.load, 3, num), memTotal: num(o.memTotal), memAvail: num(o.memAvail),
    swapTotal: num(o.swapTotal), swapFree: num(o.swapFree), uptimeSec: num(o.uptimeSec),
    disks: arr(o.disks, 6, (d) => ({ path: str(obj(d).path), total: num(obj(d).total), used: num(obj(d).used), inodesPct: num(obj(d).inodesPct) })),
    failedUnits: arr(o.failedUnits, 10, (x) => str(x)), rebootNeeded: o.rebootNeeded === true, oomKills: arr(o.oomKills, 5, (x) => str(x, 420)),
  };
}

export type FoundSite = { host: string; ports: number[]; php: boolean };
export const cleanSites = (v: unknown): FoundSite[] =>
  arr(v, 200, (x) => ({ host: str(obj(x).host, 253).toLowerCase(), ports: arr(obj(x).ports, 5, num), php: obj(x).php === true })).filter((s) => /^[a-z0-9.-]+$/.test(s.host));

export function cleanReport(v: unknown): Report {
  const o = obj(v), p = obj(o.probes), a = o.access ? obj(o.access) : null;
  return {
    agent: str(o.agent, 20), host: str(o.host, 253), error: str(o.error) || null, tookMs: num(o.tookMs),
    probes: { app: probe(p.app), nginx: probe(p.nginx), public: probe(p.public) },
    parts: arr(o.parts, 16, (x) => {
      const q = obj(x);
      return {
        kind: str(q.kind, 20), name: str(q.name), status: str(q.status, 40), detail: str(q.detail, 40), restarts: num(q.restarts), started: str(q.started, 60), oom: q.oom === true,
        sibling: q.sibling === true, exit: typeof q.exit === "number" ? q.exit : null, port: num(q.port) || null, cpu: str(q.cpu, 20), mem: str(q.mem, 40),
      };
    }),
    server: cleanServer(o.server),
    access: a && {
      file: str(a.file), own: a.own === true, total: num(a.total), minutes: num(a.minutes),
      codes: Object.fromEntries(Object.entries(obj(a.codes)).filter(([k]) => /^[1-5]xx$/.test(k)).map(([k, n]) => [k, num(n)])),
      topPaths: top(a.topPaths), topErrors: top(a.topErrors), topIps: top(a.topIps),
    },
    issues: arr(o.issues, 40, (x) => ({ source: str(obj(x).source), count: num(obj(x).count), line: str(obj(x).line, 420), level: obj(x).level === "warning" ? "warning" as const : "error" as const })),
    logs: arr(o.logs, 6, (x) => ({ source: str(obj(x).source), lines: arr(obj(x).lines, 80, (l) => str(l, 420)), note: str(obj(x).note) || null })),
  };
}

// ---------------------------------------------------------------- verdict
export const diskPct = (d: Disk) => (d.total ? Math.round((100 * d.used) / d.total) : 0);
export const memPct = (s: ServerInfo) => (s.memTotal ? Math.round(100 * (1 - s.memAvail / s.memTotal)) : 0);

/** Signs that the whole server is short of something. Empty = comfortable. */
export function serverPressure(s: ServerInfo): string[] {
  const out: string[] = [];
  // TODO(human): tune these limits to your own servers. They work as they are.
  for (const d of s.disks) {
    if (diskPct(d) >= 90) out.push(`disk ${d.path} is ${diskPct(d)}% full`);
    if (d.inodesPct >= 90) out.push(`disk ${d.path} is almost out of file slots (${d.inodesPct}%)`);
  }
  if (memPct(s) >= 93) out.push(`memory is ${memPct(s)}% used`);
  if ((s.load[1] ?? 0) > s.cpus * 1.5) out.push(`the CPU is overloaded (load ${s.load[1]} on ${s.cpus} cores)`);
  if (s.oomKills.length) out.push("Linux killed a program for using too much memory in the last 24 hours");
  return out;
}

const works = (p: Probe | null) => !!p && p.code !== null && p.code < 500;
const said = (p: Probe | null) => (p?.code ? `HTTP ${p.code}` : p?.error || "no answer");
const SLOW_MS = 2000;

/** Compare the view from inside the server with what Vigil sees from outside, and name the most likely culprit. */
export function verdict(r: Report, out: Outside): Verdict {
  if (r.error) return { tone: "warn", title: "Site not found on this server", detail: r.error };
  const { app, nginx, public: pub } = r.probes;
  const local = nginx?.ms ?? 0;
  const pressure = serverPressure(r.server);
  const also = pressure.length ? ` Also: ${pressure.join("; ")}.` : "";
  const down = out.status === "down" || out.status === "pending";
  const dead = r.parts.find((p) => p.port && !p.sibling && !["running", "active"].includes(p.status));
  const helper = r.parts.find((p) => p.sibling && (p.status === "restarting" || (p.status === "exited" && p.exit)));

  if (!works(nginx)) {
    if (dead) return { tone: "bad", title: "The app is not running", detail: `${dead.name}: ${dead.status}. Visitors get an error. Look at its log below.${also}` };
    if (works(app)) return { tone: "bad", title: "The app works, but nginx does not pass it on", detail: `The app itself answers ${said(app)}; nginx answers ${said(nginx)}. Look at the nginx error log.${also}` };
    return { tone: "bad", title: "The site is failing on its own server", detail: `Even a request from the server to itself fails (${said(nginx)}). ${helper ? `${helper.name} is "${helper.status}", which may be why. ` : ""}Look at the errors below.${also}` };
  }
  if (down) {
    const net = ["timeout", "connection", "cf_edge", "dns", "tls"].includes(out.category ?? "");
    if (net && pub && !works(pub)) return { tone: "bad", title: "The server is fine, the public address is not", detail: `The site works locally (${said(nginx)} in ${local} ms) but not through its public address, even from its own server. Check DNS, Cloudflare and the firewall.${also}` };
    if (net && local < SLOW_MS) return { tone: "warn", title: "The site works; the route from Vigil to it is the problem", detail: `On its own server it answers in ${local} ms${pub ? `, and through its public address in ${pub.ms} ms` : ""}, but Vigil could not reach it from where it runs. Visitors elsewhere may not notice.${also}` };
    if (!net) return { tone: "warn", title: "The site works on its server, but Vigil gets an error", detail: `Locally: ${said(nginx)}. A firewall, bot protection or Cloudflare rule may be answering instead, or the site has just recovered.${also}` };
  }
  if (local >= SLOW_MS) return { tone: "warn", title: "The site is slow on its own server", detail: `It needs ${(local / 1000).toFixed(1)} s even with no network in between, so the cause is the app, its database or the server.${also}` };
  if (dead) return { tone: "warn", title: "The site answers, but part of it is not running", detail: `${dead.name}: ${dead.status}.${also}` };
  if (helper) return { tone: "warn", title: "The site answers, but a helper service has stopped", detail: `${helper.name}: ${helper.status}.${also}` };
  if (pressure.length) return { tone: "warn", title: "The site works, but the server needs attention", detail: `${pressure.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()) };
  return { tone: "ok", title: "Healthy on its own server", detail: `Answers in ${local} ms locally, and the server has room to spare.` };
}
