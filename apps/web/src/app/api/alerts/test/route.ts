import { NextResponse } from "next/server";
import { getSql } from "@vigil/db";
import { currentUser } from "@/lib/auth";
import { monitorAccess } from "@/lib/access";
import { isKind } from "@/lib/alerts";

export const dynamic = "force-dynamic";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PER_HOUR = 10;

/**
 * Queue a test email. The worker holds the mail credentials and sends it through the real path
 * (it's woken instantly with NOTIFY). Body: { kind, monitorId?, target: "mine" | "address", address? }
 */
export async function POST(req: Request) {
  const me = await currentUser(req.headers);
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  if (!isKind(b.kind)) return NextResponse.json({ error: "Pick an email type." }, { status: 400 });
  const monitorId = typeof b.monitorId === "string" && b.monitorId ? b.monitorId : null;
  if (monitorId && !(await monitorAccess(me, monitorId)).view) return NextResponse.json({ error: "Site not found" }, { status: 404 });

  const q = getSql();
  const [{ n }] = await q<Array<{ n: number }>>`SELECT count(*)::int AS n FROM email_tests WHERE requested_by = ${me.id} AND created_at > now() - interval '1 hour'`;
  if (n >= PER_HOUR) return NextResponse.json({ error: `Limit is ${PER_HOUR} test emails an hour. Try again later.` }, { status: 429 });

  let to: string[];
  if (b.target === "address") {
    const a = String(b.address ?? "").trim().toLowerCase();
    if (!EMAIL.test(a)) return NextResponse.json({ error: "That email address doesn't look right." }, { status: 400 });
    to = [a];
  } else {
    to = (await q<Array<{ email: string }>>`SELECT email FROM recipients WHERE owner_id = ${me.id} AND active ORDER BY email`).map((r) => r.email);
    if (!to.length) return NextResponse.json({ error: "Your recipient list is empty. Add someone on the Recipients page, or send to an address." }, { status: 400 });
  }
  const [row] = await q<Array<{ id: string }>>`
    INSERT INTO email_tests (requested_by, kind, monitor_id, "to") VALUES (${me.id}, ${b.kind}, ${monitorId}, ${to}) RETURNING id`;
  await q`SELECT pg_notify('email_test', ${row.id})`;
  return NextResponse.json({ id: row.id, to }, { status: 202 });
}

/** Poll a test send's result. */
export async function GET(req: Request) {
  const me = await currentUser(req.headers);
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "id required" }, { status: 400 });
  const [row] = await getSql()`SELECT status, error, info, "to", sent_at FROM email_tests WHERE id = ${id} AND requested_by = ${me.id}`;
  return row ? NextResponse.json(row) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
