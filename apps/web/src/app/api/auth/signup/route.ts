import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@vigil/db";
import { hashPassword, passwordProblem } from "@vigil/db/password";
import { USERNAME_RE } from "@/lib/users";

/*
 * Self sign-up. New accounts are editors (they can add their OWN private sites) and start DISABLED ("awaiting approval"): an admin approves them
 * on the Users page. That keeps a public sign-up form from exposing monitoring/security data to strangers.
 * Brake: 5 sign-ups per IP per hour.
 */
const WINDOW_MS = 60 * 60 * 1000;
const MAX = 5;
const hits = new Map<string, { n: number; since: number }>();

function back(req: NextRequest, path: string) {
  const host = req.headers.get("host") ?? "localhost";
  const proto = req.headers.get("x-forwarded-proto") ?? "http";
  return NextResponse.redirect(new URL(path, `${proto}://${host}`), 303);
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rec = hits.get(ip);
  const cur = rec && Date.now() - rec.since < WINDOW_MS ? rec : { n: 0, since: Date.now() };
  if (cur.n >= MAX) return back(req, "/signup?error=limit");

  const form = await req.formData();
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const name = String(form.get("name") ?? "").trim().slice(0, 100) || null;
  const password = String(form.get("password") ?? "");
  const again = String(form.get("again") ?? "");

  if (!USERNAME_RE.test(username)) return back(req, "/signup?error=username");
  if (password !== again) return back(req, "/signup?error=match");
  if (passwordProblem(password)) return back(req, "/signup?error=password");

  hits.set(ip, { n: cur.n + 1, since: cur.since });
  const rows = await getSql()`
    INSERT INTO users (username, name, role, disabled, password_hash)
    VALUES (${username}, ${name}, 'editor', true, ${await hashPassword(password)})
    ON CONFLICT (username) DO NOTHING RETURNING id`;
  if (!rows.length) return back(req, "/signup?error=taken");
  console.log(`[audit] ${new Date().toISOString()} signup username=${username} ip=${ip} (awaiting approval)`);
  return back(req, "/login?notice=pending");
}
