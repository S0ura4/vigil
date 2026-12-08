"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

type R = { id: string; name: string; email: string; active: boolean };

export function RecipientsEditor({ initial }: { initial: R[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function add() {
    setErr(null);
    const res = await fetch("/api/recipients", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, email }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return setErr(j.error ?? `HTTP ${res.status}`);
    setName(""); setEmail("");
    router.refresh();
  }
  async function patch(id: string, body: object) {
    await fetch(`/api/recipients/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    router.refresh();
  }
  async function remove(id: string) {
    await fetch(`/api/recipients/${id}`, { method: "DELETE" });
    router.refresh();
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="card section" style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr auto", gap: 10, alignItems: "end" }}>
        <div className="field"><label>Name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ops on-call" /></div>
        <div className="field"><label>Email</label><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ops@milologic.com" onKeyDown={(e) => e.key === "Enter" && add()} /></div>
        <button className="btn primary" onClick={add} disabled={!email}>Add</button>
        {err && <div className="err" style={{ gridColumn: "1 / -1" }}>{err}</div>}
      </div>
      <div className="card">
        <table className="table">
          <thead><tr><th>Name</th><th>Email</th><th>Alerts</th><th></th></tr></thead>
          <tbody>
            {initial.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td className="mono">{r.email}</td>
                <td>
                  <button className={`pill ${r.active ? "ok" : ""}`} style={{ background: "none", cursor: "pointer" }} onClick={() => patch(r.id, { active: !r.active })}>
                    {r.active ? "on" : "off"}
                  </button>
                </td>
                <td style={{ textAlign: "right" }}><button className="btn danger" onClick={() => remove(r.id)}>Remove</button></td>
              </tr>
            ))}
            {initial.length === 0 && <tr><td colSpan={4} className="empty">No recipients yet — alerts have nowhere to go.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
