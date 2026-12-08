import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { monitors } from "@vigil/db";
import { db } from "@/lib/db";
import { listMonitors } from "@/lib/queries";
import { refreshIntel } from "@vigil/db/intel";
import { urlKey } from "@vigil/db/urlkey";
import { getSql } from "@vigil/db";
import { sql } from "drizzle-orm";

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
  // "# ..." comments (whole lines or after a URL) are notes for humans: ignore them.
  const lines: string[] = (Array.isArray(body?.lines) ? body.lines : typeof body?.url === "string" ? [body.url] : [])
    .map((l: unknown) => String(l).replace(/(^|\s)#.*$/, "").trim())
    .filter(Boolean);
  if (!lines.length) return NextResponse.json({ error: "No URLs given" }, { status: 400 });
  if (lines.length > 500) return NextResponse.json({ error: "Max 500 per batch" }, { status: 400 });

  const parsed = lines.map((l) => ({ l, p: parseLine(l) }));
  const bad = parsed.filter((x) => !x.p).map((x) => x.l);
  if (bad.length) return NextResponse.json({ error: `Invalid: ${bad.slice(0, 5).join(", ")}` }, { status: 400 });

  const intervalSec = Math.max(30, Math.min(3600, Number(body?.intervalSec) || 30));
  const expectedCodes = "200-399"; // fixed default: 2xx/3xx = up, 4xx/5xx = down (not user-editable)
  const tags = Array.isArray(body?.tags) ? body.tags.map(String).slice(0, 10) : [];
  const method = body?.method === "HEAD" ? "HEAD" : "GET";

  // ---- Duplicates: against existing sites (anyone's) and within this paste.
  type Skip = { line: string; reason: string; existing?: { id: string; name: string } };
  const skipped: Skip[] = [];
  const linked: Array<{ line: string; id: string; name: string }> = [];
  const keyed = parsed.map((x) => ({ ...x, key: urlKey(x.p!.url)! }));
  const keys = [...new Set(keyed.map((x) => x.key))];
  const existing = keys.length
    ? await getSql()<Array<{ id: string; name: string; url_key: string; visible: boolean }>>`
        SELECT id, name, url_key, false AS visible FROM monitors WHERE url_key IN ${getSql()(keys)}`
    : [];
  if (existing.length) {
    // Yours = you own it or co-own it. Seeing it (admin, or shared view) doesn't count: adding it makes you a co-owner.
    const vis = new Set(((await db().execute(sql`
      SELECT id FROM monitors WHERE id IN (${sql.join(existing.map((e) => sql`${e.id}`), sql`, `)})
        AND (owner_id = ${me.id} OR EXISTS (SELECT 1 FROM monitor_shares s WHERE s.monitor_id = monitors.id AND s.user_id = ${me.id} AND s.co_owner))`)) as unknown as Array<{ id: string }>).map((r) => r.id));
    existing.forEach((e) => (e.visible = vis.has(e.id)));
  }
  const byKey = new Map(existing.map((e) => [e.url_key, e]));
  const seen = new Set<string>();
  const fresh = keyed.filter((x) => {
    const e = byKey.get(x.key);
    if (e) {
      // Yours already (own / co-owned / shared / admin): a duplicate. Someone else's: you become a co-owner of
      // that one site instead of creating a second copy (admins see one card with every owner).
      if (e.visible) skipped.push({ line: x.l, reason: `already exists as "${e.name}"`, existing: { id: e.id, name: e.name } });
      else linked.push({ line: x.l, id: e.id, name: e.name });
      return false;
    }
    if (seen.has(x.key)) { skipped.push({ line: x.l, reason: "listed twice in this paste" }); return false; }
    seen.add(x.key);
    return true;
  });

  for (const l of linked) {
    await getSql()`
      INSERT INTO monitor_shares (monitor_id, user_id, can_edit, co_owner) VALUES (${l.id}, ${me.id}, true, true)
      ON CONFLICT (monitor_id, user_id) DO UPDATE SET co_owner = true, can_edit = true`;
    console.log(`[audit] ${new Date().toISOString()} co-owner added monitor=${l.id} user=${me.username}`);
  }

  // A single manual add that is a duplicate is an error, not a silent no-op.
  if (lines.length === 1 && skipped.length) {
    return NextResponse.json({ error: `${skipped[0].line} ${skipped[0].reason}.`, existing: skipped[0].existing }, { status: 409 });
  }

  const rows = fresh.length
    ? await db()
        .insert(monitors)
        .values(fresh.map(({ p, key }) => ({ name: p!.name, url: p!.url, urlKey: key, intervalSec, expectedCodes, tags, method, ownerId: me.id })))
        .onConflictDoNothing({ target: monitors.urlKey }) // someone added the same site a moment ago
        .returning({ id: monitors.id, url: monitors.url })
    : [];

  // Gather Extras (DNS / CDN / hosting) in the background so the monitor page has them on first open.
  rows.forEach((r) => void refreshIntel(db(), r.id, r.url).catch(() => {}));

  const cleaned = fresh.filter((x) => x.p!.cleaned).map((x) => ({ from: x.l, to: x.p!.url }));
  const ids = [...rows.map((r) => r.id), ...linked.map((l) => l.id)];
  return NextResponse.json({ created: rows.length + linked.length, ids, cleaned, skipped, linked: linked.length }, { status: ids.length ? 201 : 200 });
}
