"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** "Add domains" dialog. Paste one per line; optional "Name | https://url". Opens with N or the button. */
export function AddMonitors() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [interval, setInterval_] = useState(30);
  const [tags, setTags] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key.toLowerCase() === "n" && !open && tag !== "INPUT" && tag !== "TEXTAREA" && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setOpen(true);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function submit() {
    setBusy(true);
    setErr(null);
    setNote(null);
    const res = await fetch("/api/monitors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        lines: text.split("\n").map((l) => l.trim()).filter(Boolean),
        intervalSec: interval,
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      }),
    });
    setBusy(false);
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return setErr(j.error ?? `HTTP ${res.status}`);
    setText("");
    router.refresh();
    const cleaned: { from: string; to: string }[] = j.cleaned ?? [];
    const skipped: { line: string; reason: string }[] = j.skipped ?? [];
    // Keep the dialog open to show what was fixed or skipped, so nothing silently differs from what you pasted.
    if (cleaned.length || skipped.length) {
      return setNote([
        `Added ${j.created}.`,
        cleaned.length ? `Cleaned up: ${cleaned.map((c) => `${c.from} → ${c.to}`).join(", ")}.` : "",
        skipped.length ? `Skipped ${skipped.length}: ${skipped.map((x) => `${x.line} (${x.reason})`).join("; ")}.` : "",
      ].filter(Boolean).join(" "));
    }
    setOpen(false);
  }

  return (
    <>
      <button className="btn primary" onClick={() => setOpen(true)}>
        + Add domains <span className="kbd" style={{ borderColor: "#0003", color: "#0008" }}>N</span>
      </button>
      {open && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="dialog card" role="dialog" aria-modal>
            <h2>Add domains</h2>
            <div className="field">
              <label>One per line</label>
              <textarea
                className="textarea"
                autoFocus
                placeholder={"example.com\nAPI | https://api.example.com/health\nhttps://shop.example.com   # notes after # are ignored\n\nSites already monitored are skipped."}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <small>Bare domains get https:// added. Use “Name | URL” to set a display name.</small>
            </div>
            <div className="row3 row-1-2">
              <div className="field">
                <label>Interval</label>
                <select className="select" value={interval} onChange={(e) => setInterval_(Number(e.target.value))}>
                  {[30, 60, 120, 300].map((s) => <option key={s} value={s}>{s < 60 ? `${s}s` : `${s / 60}m`}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Tags</label>
                <input className="input" placeholder="client, prod" value={tags} onChange={(e) => setTags(e.target.value)} />
              </div>
            </div>
            {err && <div className="err">{err}</div>}
            {note && <div className="note">{note}</div>}
            <div className="actions">
              <button className="btn" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn primary" disabled={busy || !text.trim()} onClick={submit}>
                {busy ? "Adding…" : `Add ${text.split("\n").filter((l) => l.trim()).length || ""}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
