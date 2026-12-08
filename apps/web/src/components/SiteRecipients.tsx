"use client";
import { useCallback, useEffect, useState } from "react";

type Row = { email: string; names: string[]; lists: string[]; muted: boolean };

/** Everyone who would get this site's alert emails, each with an on/off switch for this site only. */
export function SiteRecipients({ id, showLists }: { id: string; showLists: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const r = await fetch(`/api/monitors/${id}/recipients`, { cache: "no-store" });
    if (r.ok) setRows(await r.json()); else setErr(`Couldn't load recipients (HTTP ${r.status})`);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function toggle(row: Row) {
    setBusy(row.email); setErr("");
    setRows((rs) => rs?.map((x) => (x.email === row.email ? { ...x, muted: !row.muted } : x)) ?? rs); // optimistic
    const r = await fetch(`/api/monitors/${id}/recipients`, {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: row.email, muted: !row.muted }),
    });
    if (!r.ok) { setErr("Couldn't save that change."); await load(); }
    setBusy(null);
  }

  if (!rows) return <p className="dim" style={{ fontSize: 13 }}>{err || "Loading…"}</p>;
  const on = rows.filter((r) => !r.muted).length;
  return (
    <div className="site-recips">
      <p className="dim" style={{ fontSize: 13, margin: "0 0 10px" }}>
        {rows.length === 0
          ? <>No one is on the alert list yet. Add people on the <a href="/recipients">Recipients</a> page.</>
          : <>{on} of {rows.length} get emails for this site. Switching someone off only affects this site.</>}
      </p>
      <div className="recip-list">
        {rows.map((r) => (
          <label key={r.email} className={`recip-row${r.muted ? " off" : ""}`}>
            <span className="recip-who">
              <b>{r.names[0] || r.email}</b>
              <span className="dim">{r.email}{showLists && r.lists.length ? ` · ${r.lists.join(", ")}'s list` : ""}</span>
            </span>
            <span className="recip-state dim">{r.muted ? "off for this site" : "gets emails"}</span>
            <input type="checkbox" className="switch" checked={!r.muted} disabled={busy === r.email} onChange={() => toggle(r)} aria-label={`Send alerts for this site to ${r.email}`} />
          </label>
        ))}
      </div>
      {err && <p className="bad" style={{ fontSize: 13 }}>{err}</p>}
    </div>
  );
}
