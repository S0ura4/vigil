import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@vigil/db";
import { hashPassword, passwordProblem } from "@vigil/db/password";
import { currentUser, forgetUser } from "@/lib/auth";
import { isRole, wouldOrphanAdmins } from "@/lib/users";

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

// Admin-only (enforced in proxy.ts). Body: { role?, disabled?, name?, password? }
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID.test(id)) return bad("Bad id");
  const b = await req.json().catch(() => ({}));
  const me = await currentUser(req.headers);
  const sql = getSql();

  if (b.role !== undefined && !isRole(b.role)) return bad("Unknown account type.");
  if (b.disabled !== undefined && typeof b.disabled !== "boolean") return bad("disabled must be true/false");
  if (b.disabled === true && me?.id === id) return bad("You can't disable your own account.");
  if (await wouldOrphanAdmins(id, { role: b.role, disabled: b.disabled })) return bad("That would leave no active admin. Make someone else admin first.");

  let hash: string | null = null;
  if (b.password !== undefined) {
    const p = passwordProblem(String(b.password));
    if (p) return bad(p);
    hash = await hashPassword(String(b.password));
  }

  const name = b.name === undefined ? undefined : String(b.name).trim().slice(0, 100) || null;
  // Password reset or disable => bump session_version, which signs them out everywhere.
  const signOut = hash !== null || b.disabled === true;
  const rows = await sql`
    UPDATE users SET
      role = COALESCE(${b.role ?? null}::user_role, role),
      disabled = COALESCE(${b.disabled ?? null}::boolean, disabled),
      name = CASE WHEN ${name !== undefined} THEN ${name ?? null} ELSE name END,
      password_hash = COALESCE(${hash}, password_hash),
      session_version = session_version + ${signOut ? 1 : 0}
    WHERE id = ${id} RETURNING id`;
  forgetUser(id);
  if (!rows.length) return bad("Not found", 404);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID.test(id)) return bad("Bad id");
  const me = await currentUser(req.headers);
  if (me?.id === id) return bad("You can't delete your own account.");
  if (await wouldOrphanAdmins(id, { deleted: true })) return bad("That would leave no active admin.");
  await getSql()`DELETE FROM users WHERE id = ${id}`;
  forgetUser(id);
  return NextResponse.json({ ok: true });
}
