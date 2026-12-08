/*
 * Reaction clips from vlipsy.com for alert emails: a different one each time, matched to the mood.
 * Emails can't play video, so we hotlink Vlipsy's small animated preview GIF (~100 KB) and link it
 * to the clip page, with credit. Search pages are fetched politely (1 s apart, 12 h cache) and only
 * G / PG clips are used: these land in work inboxes.
 */
import type { AlertKind } from "./email";

export type Meme = { id: string; title: string; from: string | null; gif: string; still: string; page: string };

const QUERIES: Record<AlertKind, string[]> = {
  down: ["panic", "this is fine", "oh no", "disaster"],
  reminder: ["waiting", "still waiting", "bored"],
  recovered: ["celebration", "relief", "we did it", "victory"],
};
const SAFE = new Set(["G", "PG"]);
const TTL = 12 * 3600_000;
const UA = "Mozilla/5.0 (compatible; VigilUptimeMonitor/1.0)";

const pools = new Map<AlertKind, { items: Meme[]; at: number; loading?: Promise<void> }>();
const recent: string[] = []; // last ids sent, across moods

const unesc = (s: string) => { try { return JSON.parse(`"${s}"`) as string; } catch { return s; } };

/** Pull clip objects out of a Vlipsy search page (the data is embedded JSON). */
export function parseClips(html: string): Meme[] {
  const s = html.replace(/\\"/g, '"');
  const out: Meme[] = [];
  const re = /\{"id":"([A-Za-z0-9]{6,12})","duration":[\d.]+,"slug":"([a-z0-9-]+)","metadata":\{"title":"((?:[^"\\]|\\.)*)"(?:,"from":"((?:[^"\\]|\\.)*)")?[^{}]*?"rating":"([A-Z0-9-]+)"/g;
  for (const m of s.matchAll(re)) {
    const [, id, slug, title, from, rating] = m;
    if (!SAFE.has(rating)) continue;
    out.push({
      id, title: unesc(title), from: from ? unesc(from) : null,
      gif: `https://cdn.vlipsy.com/clips/${id}/preview-small.gif`,
      still: `https://cdn.vlipsy.com/clips/${id}/preview-small.jpg`,
      page: `https://vlipsy.com/clips/${slug}`,
    });
  }
  return out;
}

async function load(kind: AlertKind) {
  const seen = new Map<string, Meme>();
  for (const [n, q] of QUERIES[kind].entries()) {
    if (n) await new Promise((r) => setTimeout(r, 1100)); // robots.txt: Crawl-delay 1
    try {
      const r = await fetch(`https://vlipsy.com/search/${encodeURIComponent(q.replace(/\s+/g, "-"))}`, {
        headers: { "user-agent": UA, accept: "text/html" }, signal: AbortSignal.timeout(10_000),
      });
      if (r.ok) for (const c of parseClips(await r.text())) seen.set(c.id, c);
    } catch { /* one query failing is fine */ }
  }
  const prev = pools.get(kind);
  if (seen.size) pools.set(kind, { items: [...seen.values()], at: Date.now() });
  else if (prev) prev.loading = undefined; // keep the stale pool rather than nothing
}

function ensure(kind: AlertKind): Promise<void> {
  const p = pools.get(kind);
  if (p?.loading) return p.loading;
  if (p && Date.now() - p.at < TTL) return Promise.resolve();
  const loading = load(kind).finally(() => { const x = pools.get(kind); if (x) x.loading = undefined; });
  pools.set(kind, { items: p?.items ?? [], at: p?.at ?? 0, loading });
  return loading;
}

/** Warm every mood in the background (call at startup). */
export function warmMemes() {
  (async () => { for (const k of Object.keys(QUERIES) as AlertKind[]) await ensure(k).catch(() => {}); })();
}

/**
 * A clip for this email, or null. Never makes an alert wait more than `waitMs`
 * (an alert without a meme beats a late alert).
 */
export async function pickMeme(kind: AlertKind, waitMs = 4000): Promise<Meme | null> {
  if (process.env.ALERT_MEMES === "off") return null;
  await Promise.race([ensure(kind), new Promise((r) => setTimeout(r, waitMs))]);
  const items = pools.get(kind)?.items ?? [];
  if (!items.length) return null;
  const fresh = items.filter((c) => !recent.includes(c.id));
  const pickFrom = fresh.length ? fresh : items;
  const c = pickFrom[Math.floor(Math.random() * pickFrom.length)];
  recent.push(c.id);
  if (recent.length > 40) recent.shift();
  // Not every clip has a GIF; fall back to the still frame.
  const ok = await fetch(c.gif, { method: "HEAD", headers: { "user-agent": UA }, signal: AbortSignal.timeout(3000) }).then((r) => r.ok).catch(() => false);
  return ok ? c : { ...c, gif: c.still };
}
