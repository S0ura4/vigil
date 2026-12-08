"use client";
import { useCallback, useEffect, useState } from "react";

type Share = { userId: string; username: string; role: string; canEdit: boolean; coOwner?: boolean };

/** Owner/admin: share this site with other users by username, view-only or with edit rights. */
export function SharePanel({ id }: { id: string }) {
  const [rows, setRows] = useState<Share[] | null>(null);
  const [username, setUsername] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});

  const load = useCallback(async () => {
    const r = await fetch(`/api/monitors/${id}/shares`);
    if (r.ok) setRows(await r.json());
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function call(method: string, body?: unknown, qs = "") {
    setBusy(true); setMsg({});
    const r = await fetch(`/api/monitors/${id}/shares${qs}`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg({ err: j.error ?? `HTTP ${r.status}` }), false;
    if (j.note) setMsg({ ok: j.note });
    await load();
    return true;
  }

  return (
    <div className="card section" style={{ marginBottom: 16 }}>
      <p className="dim" style={{ fontSize: 13, margin: "0 0 12px" }}>Only you and admins can see this site unless you share it.</p>
      <form className="share-form" onSubmit={async (e) => { e.preventDefault(); if (await call("POST", { username, canEdit })) setUsername(""); }}>
        <input className="input" placeholder="Username to share with" value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="off" />
        <label className="share-check"><input type="checkbox" checked={canEdit} onChange={(e) => setCanEdit(e.target.checked)} /> can edit</label>
        <button className="btn" disabled={busy || !username.trim()} type="submit">Share</button>
      </form>
      {msg.err && <div className="err" style={{ marginTop: 8 }}>{msg.err}</div>}
      {msg.ok && <div className="ok-msg" style={{ marginTop: 8 }}>{msg.ok}</div>}
      {rows && rows.length > 0 && (
        <div className="share-list">
          {rows.map((s) => (
            <div key={s.userId} className="share-row">
              <b>{s.username}</b> <span className={`pill role-${s.role}`}>{s.role}</span>{s.coOwner && <span className="pill ok">co-owner</span>}
              <select className="select" style={{ width: 130, height: 30, padding: "2px 8px", marginLeft: "auto" }} value={s.canEdit ? "edit" : "view"} disabled={busy}
                onChange={(e) => call("PATCH", { userId: s.userId, canEdit: e.target.value === "edit" })}>
                <option value="view">can view</option>
                <option value="edit">can edit</option>
              </select>
              <button className="btn tiny danger" disabled={busy} onClick={() => call("DELETE", undefined, `?userId=${s.userId}`)}>Remove</button>
            </div>
          ))}
        </div>
      )}
      {rows && rows.length === 0 && <div className="dim" style={{ fontSize: 13, marginTop: 10 }}>Not shared with anyone.</div>}
    </div>
  );
}
