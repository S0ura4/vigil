import { currentUser } from "@/lib/auth";
import { monitorAccess } from "@/lib/access";
import { isKind, sampleFor } from "@/lib/alerts";

export const dynamic = "force-dynamic";

/** The exact email a test send would deliver, as HTML (or ?format=text). Shown in a sandboxed iframe. */
export async function GET(req: Request) {
  const me = await currentUser(req.headers);
  if (!me) return new Response("unauthorized", { status: 401 });
  const u = new URL(req.url);
  const kind = u.searchParams.get("kind");
  const monitor = u.searchParams.get("monitor") || null;
  if (!isKind(kind)) return new Response("bad kind", { status: 400 });
  if (monitor && !(await monitorAccess(me, monitor)).view) return new Response("not found", { status: 404 });
  const mail = await sampleFor(kind, monitor);
  if (u.searchParams.get("format") === "text") {
    return new Response(`Subject: ${mail.subject}\n\n${mail.text}`, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  return new Response(mail.html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; frame-ancestors 'self'; sandbox allow-popups allow-popups-to-escape-sandbox",
      "x-email-subject": encodeURIComponent(mail.subject),
    },
  });
}
