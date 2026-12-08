"use client";
import { useState } from "react";

export function ChangePassword() {
  const [f, setF] = useState({ current: "", next: "", again: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (f.next !== f.again) return setMsg({ err: "New passwords don't match." });
    setBusy(true); setMsg({});
    const r = await fetch("/api/account/password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ current: f.current, next: f.next }) });
    setBusy(false);
    if (!r.ok) return setMsg({ err: (await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}` });
    setF({ current: "", next: "", again: "" });
    setMsg({ ok: "Password changed. Your other sessions were signed out." });
  }

  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
      <div className="field"><label>Current password</label>
        <input className="input" type="password" autoComplete="current-password" required value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></div>
      <div className="field"><label>New password</label>
        <input className="input" type="password" autoComplete="new-password" required minLength={10} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
        <small>At least 10 characters.</small></div>
      <div className="field"><label>Repeat new password</label>
        <input className="input" type="password" autoComplete="new-password" required value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} /></div>
      <div><button className="btn primary" disabled={busy} type="submit">Change password</button></div>
      {msg.err && <div className="err">{msg.err}</div>}
      {msg.ok && <div className="ok-msg">{msg.ok}</div>}
    </form>
  );
}
