"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ago } from "@/lib/format";
import { diskPct, memPct } from "@vigil/db/checkup";
import type { ServerRow } from "@/lib/agents";

async function call(url: string, method: string, body?: unknown) {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

export function ServersAdmin({ servers }: { servers: ServerRow[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [setup, setSetup] = useState<{ id: string; cmd: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState<string | null>(null); // server waiting for a second click on "Disconnect"

  async function run(fn: () => Promise<void>) {
    setBusy(true); setErr("");
    try { await fn(); router.refresh(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const show = (r: { id: string; code: string }) => {
    const o = window.location.origin;
    setSetup({ id: r.id, cmd: `curl -fsSL ${o}/agent/install.sh | sudo bash -s -- --url ${o} --code ${r.code}` }); setCopied(false);
  };
  const add = () => run(async () => { show(await call("/api/servers", "POST", { name })); setName(""); });
  const done = setup && servers.find((s) => s.id === setup.id)?.lastSeenAt;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="card section">
        <h2>Connect a server</h2>
        <form className="srv-form" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <input className="input" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. polydock" aria-label="Server name" />
          <button className="btn primary" disabled={busy} type="submit">Get install command</button>
        </form>
        <p className="dim" style={{ fontSize: 13, margin: "10px 0 0" }}>The script only reads: logs, containers, disk and memory. It opens no port, stores no SSH key here, and Vigil can&apos;t run commands through it. Needs Linux with systemd, nginx and Python 3.</p>
        {err && <div className="err" style={{ marginTop: 8 }}>{err}</div>}
        {setup && (
          <div className="srv-cmd">
            <b>{done ? "Connected." : "Run this on the server"}</b>
            {!done && <>
              <code className="mono">{setup.cmd}</code>
              <div><button className="btn tiny" onClick={() => void navigator.clipboard.writeText(setup.cmd).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
                <span className="dim"> The code works once, for 30 minutes.</span></div>
            </>}
          </div>
        )}
      </div>

      {servers.map((s) => {
        const live = !!s.lastSeenAt && Date.now() - new Date(s.lastSeenAt).getTime() < 90_000;
        return (
          <div key={s.id} className="card section">
            <div className="srv-top">
              <h2 style={{ margin: 0, display: "flex", gap: 8, alignItems: "center" }}><span className={`dot ${live ? "up" : s.lastSeenAt ? "down" : "unknown"}`} /> {s.name}</h2>
              <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {s.connected && <button className="btn tiny" disabled={busy} onClick={() => run(async () => { await call(`/api/servers/${s.id}`, "PATCH", { checker: !s.checker }); })}>{s.checker ? "Stop second checks" : "Use as second checker"}</button>}
                <button className="btn tiny" disabled={busy} onClick={() => run(async () => show(await call(`/api/servers/${s.id}`, "POST")))}>{s.connected ? "Reconnect" : "New code"}</button>
                <button className="btn tiny danger" disabled={busy} onBlur={() => setAsking(null)}
                  onClick={() => (asking === s.id ? run(async () => { await call(`/api/servers/${s.id}`, "DELETE"); setAsking(null); }) : setAsking(s.id))}>{asking === s.id ? "Click again to disconnect" : "Disconnect"}</button>
              </span>
            </div>
            <p className="dim" style={{ fontSize: 13, margin: "6px 0 12px" }} suppressHydrationWarning>
              {!s.connected ? "Waiting for the install command to be run." : <>Last seen {ago(s.lastSeenAt)}
                {s.server && <> · memory {memPct(s.server)}% · disk {Math.max(0, ...s.server.disks.map(diskPct))}% · load {s.server.load[0]} on {s.server.cpus} cores</>} · script {s.version}</>}
            </p>
            {s.checker && (
              <p style={{ fontSize: 13, margin: "0 0 12px" }}>
                <span className={`pill ${s.checkerReady && live ? "ok" : "warn"}`}>Second checker</span>{" "}
                {s.checkerReady ? <span className="dim">A site is only marked down when it fails from this server too.</span>
                  : <span className="dim">One step left. Run on the server: <code className="mono">sudo python3 /usr/local/lib/vigil-agent/vigil-agent.py checker on</code></span>}
              </p>
            )}
            {s.sites.length > 0 && (
              <table className="table compact srv-sites">
                <thead><tr><th>Site on this server</th><th>In Vigil</th><th /></tr></thead>
                <tbody>
                  {s.sites.map((x) => (
                    <tr key={x.host}>
                      <td className="mono">{x.host}</td>
                      <td>{x.monitorId ? <Link href={`/monitors/${x.monitorId}`} className="link">{x.monitorName}</Link> : <span className="dim">not monitored</span>}{x.linkedElsewhere ? <span className="dim"> · linked to {x.linkedElsewhere}</span> : null}</td>
                      <td style={{ textAlign: "right" }}>{x.monitorId && <button className={`btn tiny${x.linked ? "" : " primary"}`} disabled={busy} onClick={() => run(async () => { await call(`/api/servers/${s.id}/links`, "PUT", { monitorId: x.monitorId, on: !x.linked }); })}>{x.linked ? "Unlink" : "Link"}</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
    </div>
  );
}
