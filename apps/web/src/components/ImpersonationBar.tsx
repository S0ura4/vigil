"use client";
import { useState } from "react";

/** Always-visible strip while an admin is viewing as someone else. */
export function ImpersonationBar({ actor, username, role }: { actor: string; username: string; role: string }) {
  const [busy, setBusy] = useState(false);
  async function stop() {
    setBusy(true);
    await fetch("/api/auth/impersonate", { method: "DELETE" });
    window.location.href = "/users";
  }
  return (
    <div className="imp-bar" role="status">
      <span>
        Viewing as <b>{username}</b> <span className={`pill role-${role}`}>{role}</span>
        <span className="dim"> · you are {actor} · changes you make happen as {username}</span>
      </span>
      <button className="btn tiny" disabled={busy} onClick={stop}>Stop viewing as {username}</button>
    </div>
  );
}

export function ViewAsButton({ userId, username }: { userId: string; username: string }) {
  const [err, setErr] = useState<string | null>(null);
  async function start() {
    const r = await fetch("/api/auth/impersonate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId }) });
    if (!r.ok) return setErr((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`);
    window.location.href = "/";
  }
  return (
    <>
      <button className="btn tiny" onClick={start} title={`See Vigil exactly as ${username} does`}>View as</button>
      {err && <span className="err" style={{ fontSize: 12 }}> {err}</span>}
    </>
  );
}
