import { NextResponse } from "next/server";
import { getSql } from "@vigil/db";
import { currentUser } from "@/lib/auth";
import { deny, monitorAccess, NO_ACCESS } from "@/lib/access";

/*
 * Who a site is shared with. Owner or admin only.
 * People are added by exact username (no user directory is exposed to non-admins).
 * GET -> [{ userId, username, role, canEdit }]   POST { username, canEdit }   PATCH { userId, canEdit }   DELETE ?userId=
 */
type Ctx = { params: Promise<{ id: string }> };

async function guard(req: Request, id: string) {
  const me = await currentUser(req.headers);
  const no = deny(me ? await monitorAccess(me, id) : NO_ACCESS, "manage");
  return { me, no };
}

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { no } = await guard(req, id);
  if (no) return no;
  const rows = await getSql()`
    SELECT s.user_id AS "userId", u.username, u.role, s.can_edit AS "canEdit", s.co_owner AS "coOwner"
    FROM monitor_shares s JOIN users u ON u.id = s.user_id WHERE s.monitor_id = ${id} ORDER BY u.username`;
  return NextResponse.json(rows);
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { me, no } = await guard(req, id);
  if (no) return no;
  const b = await req.json().catch(() => ({}));
  const username = String(b.username ?? "").trim().toLowerCase();
  const canEdit = b.canEdit === true;
  const [u] = await getSql()<Array<{ id: string; role: string; disabled: boolean }>>`SELECT id, role, disabled FROM users WHERE username = ${username}`;
  if (!u || u.disabled) return NextResponse.json({ error: `No active user called "${username}".` }, { status: 404 });
  const [m] = await getSql()<Array<{ owner_id: string | null }>>`SELECT owner_id FROM monitors WHERE id = ${id}`;
  if (u.id === m?.owner_id) return NextResponse.json({ error: "That's the owner." }, { status: 400 });
  if (u.role === "admin") return NextResponse.json({ error: "Admins already see every site." }, { status: 400 });
  await getSql()`
    INSERT INTO monitor_shares (monitor_id, user_id, can_edit) VALUES (${id}, ${u.id}, ${canEdit})
    ON CONFLICT (monitor_id, user_id) DO UPDATE SET can_edit = EXCLUDED.can_edit`;
  console.log(`[audit] ${new Date().toISOString()} share monitor=${id} with=${username} edit=${canEdit} by=${me!.username}`);
  return NextResponse.json({ ok: true, note: canEdit && u.role === "viewer" ? `${username} is a viewer account, so they can only view.` : undefined }, { status: 201 });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { no } = await guard(req, id);
  if (no) return no;
  const b = await req.json().catch(() => ({}));
  if (typeof b.userId !== "string" || typeof b.canEdit !== "boolean") return NextResponse.json({ error: "userId and canEdit required" }, { status: 400 });
  await getSql()`UPDATE monitor_shares SET can_edit = ${b.canEdit} WHERE monitor_id = ${id} AND user_id = ${b.userId}`;
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { me, no } = await guard(req, id);
  if (no) return no;
  const userId = new URL(req.url).searchParams.get("userId") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return NextResponse.json({ error: "userId required" }, { status: 400 });
  await getSql()`DELETE FROM monitor_shares WHERE monitor_id = ${id} AND user_id = ${userId}`;
  console.log(`[audit] ${new Date().toISOString()} unshare monitor=${id} user=${userId} by=${me!.username}`);
  return NextResponse.json({ ok: true });
}
