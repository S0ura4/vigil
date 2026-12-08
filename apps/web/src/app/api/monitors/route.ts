import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { monitors } from "@vigil/db";
import { db } from "@/lib/db";
import { listMonitors } from "@/lib/queries";
import { refreshIntel } from "@vigil/db/intel";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const me = await currentUser(req.headers);
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await listMonitors(me));
}

/**
 * Strip copy-paste leftovers around a URL so the monitor checks the real page, not a 404:
 * markdown [text](url), wrappers [url] <url> (url) "url", and trailing ] ) > " ' ` , ; .
 * e.g. "https://www.global-cosmetics.com/]" was a WordPress 404 while the site itself was fine.
 */
function cleanPasted(s: string): string {
  let t = s.trim();
  const md = t.match(/^\[[^\]]*\]\((\S+)\)$/);
  if (md) t = md[1];
  return t.replace(/^[\[<("'`]+/, "").replace(/[\]>)"'`,;.]+$/, "");
}

const withScheme = (s: string) => (/^https?:\/\//i.test(s) ? s : `https://${s}`);

/** Parse "Name | url" or "url". Bare hosts get https://. Returns null when invalid. */
function parseLine(line: string): { name: string; url: string; cleaned: boolean } | null {
  const [a, b] = line.includes("|") ? line.split("|").map((s) => s.trim()) : [null, line.trim()];
  const typed = b ?? "";
  const raw = withScheme(cleanPasted(typed));
  try {
    const u = new URL(raw);
    if (!["http:", "https:"].includes(u.protocol) || !u.hostname.includes(".")) return null;
    return { name: a || u.host, url: u.toString(), cleaned: raw !== withScheme(typed) };
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const me = await currentUser(req.headers);
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const lines: string[] = Array.isArray(body?.lines) ? body.lines : typeof body?.url === "string" ? [body.url] : [];
  if (!lines.length) return NextResponse.json({ error: "No URLs given" }, { status: 400 });
  if (lines.length > 500) return NextResponse.json({ error: "Max 500 per batch" }, { status: 400 });

  const parsed = lines.map((l) => ({ l, p: parseLine(l) }));
  const bad = parsed.filter((x) => !x.p).map((x) => x.l);
  if (bad.length) return NextResponse.json({ error: `Invalid: ${bad.slice(0, 5).join(", ")}` }, { status: 400 });

  const intervalSec = Math.max(30, Math.min(3600, Number(body?.intervalSec) || 30));
  const expectedCodes = "200-399"; // fixed default: 2xx/3xx = up, 4xx/5xx = down (not user-editable)
  const tags = Array.isArray(body?.tags) ? body.tags.map(String).slice(0, 10) : [];
  const method = body?.method === "HEAD" ? "HEAD" : "GET";

  const rows = await db()
    .insert(monitors)
    .values(parsed.map(({ p }) => ({ name: p!.name, url: p!.url, intervalSec, expectedCodes, tags, method, ownerId: me.id })))
    .returning({ id: monitors.id });

  // Gather Extras (DNS / CDN / hosting) in the background so the monitor page has them on first open.
  parsed.forEach(({ p }, i) => void refreshIntel(db(), rows[i].id, p!.url).catch(() => {}));

  const cleaned = parsed.filter((x) => x.p!.cleaned).map((x) => ({ from: x.l, to: x.p!.url }));
  return NextResponse.json({ created: rows.length, ids: rows.map((r) => r.id), cleaned }, { status: 201 });
}
