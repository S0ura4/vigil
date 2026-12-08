import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@vigil/db";
import { hashPassword, passwordProblem } from "@vigil/db/password";
import { isRole, listUsers, USERNAME_RE } from "@/lib/users";

// Admin-only (enforced in proxy.ts).
export async function GET() {
  return NextResponse.json(await listUsers());
}

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}));
  const username = String(b.username ?? "").trim().toLowerCase();
  const name = String(b.name ?? "").trim().slice(0, 100) || null;
  const password = String(b.password ?? "");
  const role = b.role ?? "viewer";

  if (!USERNAME_RE.test(username)) return NextResponse.json({ error: "Username: 2-64 chars, letters, digits, . _ @ -" }, { status: 400 });
  if (!isRole(role)) return NextResponse.json({ error: "Unknown account type." }, { status: 400 });
  const bad = passwordProblem(password);
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });

  const rows = await getSql()`
    INSERT INTO users (username, name, role, password_hash)
    VALUES (${username}, ${name}, ${role}, ${await hashPassword(password)})
    ON CONFLICT (username) DO NOTHING RETURNING id`;
  if (!rows.length) return NextResponse.json({ error: `"${username}" already exists.` }, { status: 409 });
  return NextResponse.json({ id: rows[0].id }, { status: 201 });
}
