"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** Inline tag editor on a monitor page. Comma or Enter separates tags; saved via PATCH /api/monitors/:id. */
export function TagEditor({ id, tags }: { id: string; tags: string[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(tags.join(", "));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setErr(null);
    const next = [...new Set(text.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 10);
    const res = await fetch(`/api/monitors/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tags: next }),
    });
    setBusy(false);
    if (!res.ok) return setErr((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
    setEditing(false);
    router.refresh();
  }

  if (!editing) {
    return (
      <div className="tags">
        {tags.length ? tags.map((t) => <span key={t} className="chip">#{t}</span>) : <span style={{ color: "var(--text-3)", fontSize: 12 }}>No tags</span>}
        <button className="btn tiny" onClick={() => { setText(tags.join(", ")); setEditing(true); }}>Edit tags</button>
      </div>
    );
  }
  return (
    <div className="tags">
      <input
        className="input"
        style={{ maxWidth: 360, height: 30 }}
        autoFocus
        placeholder="client, prod, wordpress"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEditing(false); }}
      />
      <button className="btn tiny primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      <button className="btn tiny" onClick={() => setEditing(false)}>Cancel</button>
      {err && <span className="err">{err}</span>}
    </div>
  );
}
