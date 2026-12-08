import { NextResponse } from "next/server";
import { recipients } from "@vigil/db";
import { db } from "@/lib/db";
import { listRecipients } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await listRecipients());
}

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const email = String(b.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Invalid email" }, { status: 400 });
  const name = String(b.name ?? "").trim() || email.split("@")[0];
  const [row] = await db().insert(recipients).values({ name, email }).onConflictDoNothing().returning();
  if (!row) return NextResponse.json({ error: "Already added" }, { status: 409 });
  return NextResponse.json(row, { status: 201 });
}
