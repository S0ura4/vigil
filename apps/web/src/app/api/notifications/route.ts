import { NextResponse } from "next/server";
import { getSql } from "@vigil/db";
import { currentUser } from "@/lib/auth";
import { notificationsFor } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const me = await currentUser(req.headers);
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await notificationsFor(me), { headers: { "cache-control": "no-store" } });
}

/** Mark everything read. */
export async function POST(req: Request) {
  const me = await currentUser(req.headers);
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await getSql()`UPDATE users SET notifications_seen_at = now() WHERE id = ${me.id}`;
  return NextResponse.json({ ok: true });
}
