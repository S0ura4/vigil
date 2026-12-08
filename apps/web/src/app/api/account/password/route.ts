import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@vigil/db";
import { hashPassword, passwordProblem, verifyPassword } from "@vigil/db/password";
import { currentUser, forgetUser, H_ACTOR } from "@/lib/auth";
import { SESSION_COOKIE, cookieOptions, createSession } from "@/lib/session";

/** Change your own password. Signs out your other sessions; this browser gets a fresh cookie. */
export async function POST(req: NextRequest) {
  const me = await currentUser(req.headers);
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (req.headers.get(H_ACTOR)) return NextResponse.json({ error: "Not while viewing as someone else." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const current = String(b.current ?? "");
  const next = String(b.next ?? "");

  const [row] = await getSql()<Array<{ password_hash: string }>>`SELECT password_hash FROM users WHERE id = ${me.id}`;
  if (!row || !(await verifyPassword(current, row.password_hash))) return NextResponse.json({ error: "Current password is wrong." }, { status: 400 });
  const p = passwordProblem(next);
  if (p) return NextResponse.json({ error: p }, { status: 400 });
  if (next === current) return NextResponse.json({ error: "New password must be different." }, { status: 400 });

  const [{ v }] = await getSql()<Array<{ v: number }>>`
    UPDATE users SET password_hash = ${await hashPassword(next)}, session_version = session_version + 1
    WHERE id = ${me.id} RETURNING session_version AS v`;
  forgetUser(me.id);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSession(me.id, v), cookieOptions());
  return res;
}
