import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { recipients } from "@vigil/db";
import { db } from "@/lib/db";
import { listRecipients } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const me = await currentUser(req.headers);
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await listRecipients(me));
}

export async function POST(req: Request) {
  const me = await currentUser(req.headers);
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const email = String(b.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Invalid email" }, { status: 400 });
  const name = String(b.name ?? "").trim() || email.split("@")[0];
  const [row] = await db().insert(recipients).values({ name, email, ownerId: me.id }).onConflictDoNothing().returning();
  if (!row) return NextResponse.json({ error: "Already on your list" }, { status: 409 });
  return NextResponse.json(row, { status: 201 });
}
