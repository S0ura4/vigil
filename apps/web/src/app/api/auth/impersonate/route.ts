import { NextResponse, type NextRequest } from "next/server";
import { currentUser, loadUser } from "@/lib/auth";
import { IMP_COOKIE, IMP_TTL_MS, createImpersonation } from "@/lib/session";

/*
 * Admin "view as". The proxy always passes the REAL signed-in user here (never the impersonated one).
 * POST { userId } starts viewing as that user for up to 1 hour; DELETE stops. Both are logged to stdout (docker logs web).
 */
const opts = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" };

export async function POST(req: NextRequest) {
  const admin = await currentUser(req.headers);
  if (!admin || admin.role !== "admin") return NextResponse.json({ error: "Only admins can view as another user." }, { status: 403 });
  const { userId } = await req.json().catch(() => ({}));
  const target = typeof userId === "string" && /^[0-9a-f-]{36}$/i.test(userId) ? await loadUser(userId) : null;
  if (!target) return NextResponse.json({ error: "User not found." }, { status: 404 });
  if (target.id === admin.id) return NextResponse.json({ error: "That's you." }, { status: 400 });
  if (target.role === "admin") return NextResponse.json({ error: "Admins can't view as other admins." }, { status: 400 });
  if (target.disabled) return NextResponse.json({ error: "That account is disabled." }, { status: 400 });

  console.log(`[audit] ${new Date().toISOString()} impersonate start admin=${admin.username} target=${target.username}`);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(IMP_COOKIE, await createImpersonation(target.id, admin.id), { ...opts, maxAge: IMP_TTL_MS / 1000 });
  return res;
}

export async function DELETE(req: NextRequest) {
  const admin = await currentUser(req.headers);
  console.log(`[audit] ${new Date().toISOString()} impersonate stop admin=${admin?.username ?? "?"}`);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(IMP_COOKIE, "", { ...opts, maxAge: 0 });
  return res;
}
