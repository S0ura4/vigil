"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ago, categoryLabel, duration } from "@/lib/format";
import { diskPct, memPct, type Outside, type Probe, type Report, type Verdict } from "@vigil/db/checkup";

type Full = { id: string; kind: string; at: string; outside: Outside; verdict: Verdict; data: Report };
type Data = {
  server: { id: string; name: string; lastSeenAt: string | null; waiting: boolean } | null;
  report: Full | null;
  history: Array<{ id: string; kind: string; at: string; tone: Verdict["tone"]; title: string }>;
};

const KIND: Record<string, string> = { auto: "latest", checkup: "checkup", down: "when it went down" };
const gb = (n: number) => `${(n / 1024 ** 3).toFixed(n > 100 * 1024 ** 3 ? 0 : 1)} GB`;
const tone = (p: number, warn: number, bad: number) => (p >= bad ? "bad" : p >= warn ? "warn" : "");
const time = (d: string) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });

function ProbeRow({ label, hint, p }: { label: string; hint: string; p: Probe | null }) {
  if (!p) return null;
  const ok = p.code !== null && p.code < 500;
  return (
    <div className="srv-probe">
      <span className={`dot ${ok ? "up" : "down"}`} />
      <span><b>{label}</b> <span className="dim">{hint}</span></span>
      <span className="mono">{p.code ?? (p.error || "no answer")} · {p.ms} ms</span>
    </div>
  );
}

/** The site as its own server sees it: verdict, local tests, containers, problems found in the logs, and the raw lines. */
export function ServerPanel({ id }: { id: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [tab, setTab] = useState(0);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/monitors/${id}/server${pick ? `?report=${pick}` : ""}`, { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setD(await r.json()); setErr("");
    } catch (e) { setErr(`Couldn't load the server view (${(e as Error).message}).`); }
  }, [id, pick]);

  const waiting = d?.server?.waiting ?? false;
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => void load(), waiting ? 2_000 : 30_000);
    return () => clearInterval(t);
  }, [load, waiting]);

  async function run() {
    setErr(""); setPick(null);
    const r = await fetch(`/api/monitors/${id}/server`, { method: "POST" });
    if (!r.ok) { setErr((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`); return; }
    setD((x) => (x?.server ? { ...x, server: { ...x.server, waiting: true } } : x));
  }

  if (!d) return <p className="dim" style={{ fontSize: 13 }}>{err || "Loading…"}</p>;
  if (!d.server && !d.report) {
    return <p className="dim" style={{ fontSize: 13, margin: 0 }}>Not connected yet. Connect the server this site runs on, on the <Link href="/servers" className="link">Servers</Link> page, to see its logs and health here.</p>;
  }
  const quiet = d.server && (!d.server.lastSeenAt || Date.now() - new Date(d.server.lastSeenAt).getTime() > 90_000);
  const r = d.report, s = r?.data.server, a = r?.data.access;
  const log = r?.data.logs[Math.min(tab, r.data.logs.length - 1)];

  return (
    <div className="srv">
      <div className="srv-top">
        <span className="dim">{d.server ? <>On <b>{d.server.name}</b> · server last seen {ago(d.server.lastSeenAt)}</> : "Server disconnected. These are older checkups."}</span>
        {d.server && <button className="btn tiny primary" onClick={run} disabled={waiting}>{waiting ? "Checking…" : "Run checkup"}</button>}
      </div>
      {quiet && <div className="srv-verdict warn"><b>The server has gone quiet.</b><span>It has not checked in for over a minute. It may be down, or the agent has stopped: <code className="mono">systemctl status vigil-agent</code></span></div>}
      {err && <p className="bad" style={{ fontSize: 13 }}>{err}</p>}
      {!r || !s ? <p className="dim" style={{ fontSize: 13 }}>Waiting for the first checkup…</p> : (
        <>
          {d.history.length > 1 && (
            <label className="srv-pick dim">Checkup
              <select className="select" value={r.id} onChange={(e) => setPick(e.target.value === d.history[0].id ? null : e.target.value)}>
                {d.history.map((h) => <option key={h.id} value={h.id}>{time(h.at)} · {KIND[h.kind] ?? h.kind} · {h.title}</option>)}
              </select>
            </label>
          )}
          <div className={`srv-verdict ${r.verdict.tone}`}>
            <b>{r.verdict.title}</b>
            <span>{r.verdict.detail}</span>
            <small className="dim">{time(r.at)} · Vigil saw from outside: {r.outside.status ?? "unknown"}{r.outside.category ? ` (${categoryLabel(r.outside.category)})` : ""}{r.outside.latencyMs ? `, ${r.outside.latencyMs} ms` : ""}</small>
          </div>

          <div className="srv-cols">
            <section>
              <h3 className="sub-h">Tested from the server itself</h3>
              <ProbeRow label="App" hint={r.data.probes.app?.port ? `straight to port ${r.data.probes.app.port}` : ""} p={r.data.probes.app} />
              <ProbeRow label="nginx" hint="on this server, no network" p={r.data.probes.nginx} />
              <ProbeRow label="Public address" hint="the way visitors come in" p={r.data.probes.public} />
              <h3 className="sub-h">What runs it</h3>
              {r.data.parts.map((p) => {
                const good = ["running", "active"].includes(p.status) && p.detail !== "unhealthy";
                const finished = p.sibling && p.status === "exited" && !p.exit;
                return (
                  <div key={p.kind + p.name} className="srv-probe">
                    <span className={`dot ${good ? "up" : finished ? "unknown" : "down"}`} />
                    <span><b className="mono">{p.name}</b> <span className="dim">{p.sibling ? "same stack" : p.kind}</span></span>
                    <span className="mono">{finished ? "finished" : p.status}{p.detail && p.detail !== p.status ? ` (${p.detail})` : ""}{p.restarts ? ` · ${p.restarts} restarts` : ""}{p.oom ? " · out of memory" : ""}{p.cpu ? ` · CPU ${p.cpu}` : ""}{p.mem ? ` · ${p.mem.split("/")[0].trim()}` : ""}</span>
                  </div>
                );
              })}
            </section>
            <section>
              <h3 className="sub-h">Server</h3>
              <dl className="srv-facts">
                <dt>Memory</dt><dd className={tone(memPct(s), 85, 93)}>{memPct(s)}% of {gb(s.memTotal)}</dd>
                {s.disks.map((x) => <div key={x.path} style={{ display: "contents" }}><dt>Disk {x.path}</dt><dd className={tone(diskPct(x), 80, 90)}>{diskPct(x)}% of {gb(x.total)}</dd></div>)}
                <dt>Load</dt><dd className={tone(s.load[1] ?? 0, s.cpus, s.cpus * 1.5)}>{s.load.join(" / ")} <span className="dim">on {s.cpus} cores</span></dd>
                <dt>Running for</dt><dd>{duration(new Date(new Date(r.at).getTime() - s.uptimeSec * 1000), r.at)}{s.rebootNeeded ? <span className="dim"> · restart needed for updates</span> : null}</dd>
                {s.failedUnits.length > 0 && <><dt>Failed services</dt><dd className="warn">{s.failedUnits.join(", ")}</dd></>}
              </dl>
              {a && (
                <>
                  <h3 className="sub-h">Requests, last {a.minutes < 55 ? `${a.minutes} min` : "hour"}</h3>
                  <p className="srv-codes">{a.total} total{Object.entries(a.codes).sort().map(([k, n]) => <span key={k} className={`pill ${k === "5xx" ? "bad" : ""}`}>{k} {n}</span>)}</p>
                  {!a.own && <p className="dim" style={{ fontSize: 12, margin: "0 0 8px" }}>All sites on this server share one access log, so these numbers are for all of them.</p>}
                  <details className="srv-more"><summary>Busiest paths and visitors</summary>
                    <div className="srv-tops">
                      <ul>{a.topPaths.map((x) => <li key={x.name}><span className="mono">{x.name}</span><b>{x.n}</b></li>)}</ul>
                      <ul>{a.topIps.map((x) => <li key={x.name}><span className="mono">{x.name}</span><b>{x.n}</b></li>)}</ul>
                    </div>
                  </details>
                  {a.topErrors.length > 0 && <ul className="srv-list">{a.topErrors.map((x) => <li key={x.name}><span className="mono bad">{x.name}</span><b>{x.n}</b></li>)}</ul>}
                </>
              )}
            </section>
          </div>

          <h3 className="sub-h">Problems found in the logs</h3>
          {r.data.issues.length === 0 ? <p className="dim" style={{ fontSize: 13 }}>No errors or warnings in the recent lines.</p> : (
            <div className="srv-issues">
              {r.data.issues.map((i, n) => (
                <div key={n} className={i.level}>
                  <span className={`pill ${i.level === "error" ? "bad" : "warn"}`}>{i.level}{i.count > 1 ? ` ×${i.count}` : ""}</span>
                  <span><code className="mono">{i.line}</code><small className="dim">{i.source}</small></span>
                </div>
              ))}
            </div>
          )}

          {r.data.logs.length > 0 && log && (
            <>
              <h3 className="sub-h">Last log lines</h3>
              <div className="tabs">{r.data.logs.map((l, n) => <button key={l.source} className={`tab${l === log ? " on" : ""}`} onClick={() => setTab(n)}>{l.source} <span className="n">{l.lines.length}</span></button>)}</div>
              <pre className="srv-log mono">{log.note ?? (log.lines.join("\n") || "Nothing here.")}</pre>
              <p className="dim" style={{ fontSize: 12, margin: "8px 0 0" }}>Passwords, tokens and cookies are hidden on the server before anything is sent.</p>
            </>
          )}
        </>
      )}
    </div>
  );
}
