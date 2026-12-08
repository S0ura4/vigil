"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { UserRow } from "@/lib/users";
import { ViewAsButton } from "./ImpersonationBar";

type Role = UserRow["role"];
const ROLES: Role[] = ["admin", "editor", "viewer"];

async function call(url: string, method: string, body?: unknown) {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`);
}

export function UsersAdmin({ users, meId }: { users: UserRow[]; meId: string }) {
  const router = useRouter();
  const [form, setForm] = useState({ username: "", name: "", password: "", role: "viewer" as Role });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});

  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true); setMsg({});
    try { await fn(); setMsg({ ok }); router.refresh(); }
    catch (e) { setMsg({ err: (e as Error).message }); }
    finally { setBusy(false); }
  }

  const create = () => run(async () => {
    await call("/api/users", "POST", form);
    setForm({ username: "", name: "", password: "", role: "viewer" });
  }, `Created ${form.username}.`);

  const resetPw = (u: UserRow) => {
    const pw = prompt(`New password for ${u.username} (min 10 chars). They will be signed out.`);
    if (pw) run(() => call(`/api/users/${u.id}`, "PATCH", { password: pw }), `Password changed for ${u.username}.`);
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="card section">
        <h2>Create account</h2>
        <form className="user-form" onSubmit={(e) => { e.preventDefault(); create(); }}>
          <div className="field"><label>Username</label>
            <input className="input" required value={form.username} autoComplete="off" onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="e.g. sita" /></div>
          <div className="field"><label>Display name</label>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="optional" /></div>
          <div className="field"><label>Password</label>
            <input className="input" required type="password" autoComplete="new-password" minLength={10} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="min 10 characters" /></div>
          <div className="field"><label>Account type</label>
            <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select></div>
          <button className="btn primary" disabled={busy} type="submit">Create</button>
        </form>
        {msg.err && <div className="err" style={{ marginTop: 8 }}>{msg.err}</div>}
        {msg.ok && <div className="ok-msg" style={{ marginTop: 8 }}>{msg.ok}</div>}
      </div>

      <div className="card">
        <table className="table">
          <thead><tr><th>User</th><th>Type</th><th>Status</th><th>Last sign-in</th><th /></tr></thead>
          <tbody>
            {users.map((u) => {
              const me = u.id === meId;
              return (
                <tr key={u.id} style={u.disabled ? { opacity: 0.55 } : undefined}>
                  <td><b>{u.username}</b>{me && <span className="dim"> (you)</span>}{u.name && <div className="dim" style={{ fontSize: 12 }}>{u.name}</div>}
                    {u.sites.length > 0 ? (
                      <details className="user-sites">
                        <summary>{u.sites.length} site{u.sites.length === 1 ? "" : "s"}{u.sites.some((s) => s.status === "down" && !s.paused) ? <span className="pill bad">{u.sites.filter((s) => s.status === "down" && !s.paused).length} down</span> : null}</summary>
                        <div className="user-site-list">
                          {u.sites.map((s) => (
                            <a key={s.id} href={`/monitors/${s.id}`} className="user-site">
                              <span className={`dot ${s.paused ? "paused" : s.status}`} />{s.name}{s.co && <span className="dim"> · co-owner</span>}
                            </a>
                          ))}
                        </div>
                      </details>
                    ) : <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>no sites</div>}
                  </td>
                  <td>
                    <select className="select" style={{ width: 110, height: 30, padding: "2px 8px" }} value={u.role} disabled={busy}
                      onChange={(e) => run(() => call(`/api/users/${u.id}`, "PATCH", { role: e.target.value }), `${u.username} is now ${e.target.value}.`)}>
                      {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </td>
                  <td>{u.disabled && !u.lastLoginAt ? <span className="pill warn">awaiting approval</span> : u.disabled ? <span className="pill">disabled</span> : <span className="pill ok">active</span>}</td>
                  <td className="dim mono" style={{ fontSize: 12 }}>{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString("en-GB") : "never"}</td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    {!me && u.role !== "admin" && !u.disabled && <><ViewAsButton userId={u.id} username={u.username} />{" "}</>}
                    <button className="btn tiny" disabled={busy} onClick={() => resetPw(u)}>Reset password</button>{" "}
                    {!me && <button className="btn tiny" disabled={busy}
                      onClick={() => run(() => call(`/api/users/${u.id}`, "PATCH", { disabled: !u.disabled }), `${u.username} ${u.disabled ? "enabled" : "disabled"}.`)}>
                      {u.disabled ? (u.lastLoginAt ? "Enable" : "Approve") : "Disable"}</button>}{" "}
                    {!me && <button className="btn tiny danger" disabled={busy}
                      onClick={() => confirm(`Delete ${u.username}? This can't be undone.`) && run(() => call(`/api/users/${u.id}`, "DELETE"), `Deleted ${u.username}.`)}>
                      Delete</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
