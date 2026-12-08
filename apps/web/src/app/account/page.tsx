import type { Metadata } from "next";
import { headers } from "next/headers";
import { currentUser, ROLE_INFO } from "@/lib/auth";
import { ChangePassword } from "@/components/ChangePassword";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Account · Vigil" };

export default async function AccountPage() {
  const me = await currentUser(await headers());
  if (!me) return null;
  return (
    <>
      <div className="head"><div><h1>Your account</h1><p>{me.name ?? me.username}</p></div></div>
      <div style={{ display: "grid", gap: 16, maxWidth: 520 }}>
        <div className="card section" style={{ fontSize: 13, lineHeight: 1.8 }}>
          <h2>Details</h2>
          Username: <b>{me.username}</b><br />
          Account type: <span className={`pill role-${me.role}`}>{me.role}</span> <span className="dim">{ROLE_INFO[me.role]}</span>
        </div>
        <div className="card section">
          <h2>Change password</h2>
          <ChangePassword />
        </div>
      </div>
    </>
  );
}
