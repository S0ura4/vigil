import type { Metadata } from "next";
import { headers } from "next/headers";
import { listUsers } from "@/lib/users";
import { H_USER, ROLE_INFO, ROLES } from "@/lib/auth";
import { UsersAdmin } from "@/components/UsersAdmin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Users · Vigil" };

export default async function UsersPage() {
  const [users, h] = await Promise.all([listUsers(), headers()]);
  return (
    <>
      <div className="head">
        <div>
          <h1>Users</h1>
          <p>Create accounts and choose what each person can do.</p>
        </div>
      </div>
      <div className="card section" style={{ marginBottom: 16, fontSize: 13 }}>
        <h2>Account types</h2>
        <div className="role-legend">
          {ROLES.map((r) => <div key={r}><span className={`pill role-${r}`}>{r}</span> <span className="dim">{ROLE_INFO[r]}</span></div>)}
        </div>
      </div>
      <UsersAdmin users={users} meId={h.get(H_USER) ?? ""} />
    </>
  );
}
