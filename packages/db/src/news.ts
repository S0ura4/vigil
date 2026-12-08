/*
 * Daily tech news for the public blog: Hacker News top stories, falling back to HN's Algolia
 * front page, then Lobsters. We store headline metadata and links only, never article text.
 */
import { sql } from "drizzle-orm";
import { newsItems } from "./schema";
import type { Db } from "./index";

export type NewsItem = {
  id: string; source: "hackernews" | "lobsters"; rank: number; title: string; url: string; domain: string | null;
  points: number | null; comments: number | null; commentsUrl: string | null; author: string | null; postedAt: Date | null;
};

const UA = "Mozilla/5.0 (compatible; VigilNews/1.0)";
const N = 30;
const getJson = async <T>(url: string, ms = 10_000): Promise<T> => {
  const r = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${new URL(url).host} HTTP ${r.status}`);
  return r.json() as Promise<T>;
};
const domainOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return null; } };
const hnLink = (id: number | string) => `https://news.ycombinator.com/item?id=${id}`;

async function fromHackerNews(): Promise<NewsItem[]> {
  const ids = (await getJson<number[]>("https://hacker-news.firebaseio.com/v0/topstories.json")).slice(0, N);
  const items = await Promise.all(ids.map((id) =>
    getJson<{ id: number; type: string; title?: string; url?: string; score?: number; descendants?: number; by?: string; time?: number; dead?: boolean; deleted?: boolean }>(
      `https://hacker-news.firebaseio.com/v0/item/${id}.json`, 8000).catch(() => null)));
  return items.filter((x) => x && x.title && !x.dead && !x.deleted).map((x, i) => ({
    id: `hn:${x!.id}`, source: "hackernews" as const, rank: i + 1, title: x!.title!, url: x!.url ?? hnLink(x!.id),
    domain: x!.url ? domainOf(x!.url) : "news.ycombinator.com", points: x!.score ?? null, comments: x!.descendants ?? null,
    commentsUrl: hnLink(x!.id), author: x!.by ?? null, postedAt: x!.time ? new Date(x!.time * 1000) : null,
  }));
}

async function fromAlgolia(): Promise<NewsItem[]> {
  const j = await getJson<{ hits: Array<{ objectID: string; title: string; url: string | null; points: number; num_comments: number; author: string; created_at: string }> }>(
    `https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=${N}`);
  return j.hits.filter((h) => h.title).map((h, i) => ({
    id: `hn:${h.objectID}`, source: "hackernews" as const, rank: i + 1, title: h.title, url: h.url ?? hnLink(h.objectID),
    domain: h.url ? domainOf(h.url) : "news.ycombinator.com", points: h.points, comments: h.num_comments,
    commentsUrl: hnLink(h.objectID), author: h.author, postedAt: new Date(h.created_at),
  }));
}

async function fromLobsters(): Promise<NewsItem[]> {
  const j = await getJson<Array<{ short_id: string; title: string; url: string; score: number; comment_count: number; comments_url: string; submitter_user: string | { username: string }; created_at: string }>>(
    "https://lobste.rs/hottest.json");
  return j.slice(0, N).map((s, i) => ({
    id: `lobsters:${s.short_id}`, source: "lobsters" as const, rank: i + 1, title: s.title, url: s.url || s.comments_url,
    domain: s.url ? domainOf(s.url) : "lobste.rs", points: s.score, comments: s.comment_count, commentsUrl: s.comments_url,
    author: typeof s.submitter_user === "string" ? s.submitter_user : s.submitter_user?.username ?? null, postedAt: new Date(s.created_at),
  }));
}

/** Fetch from the first source that works. Returns the items and which source they came from. */
export async function fetchNews(): Promise<{ items: NewsItem[]; source: string; errors: string[] }> {
  const errors: string[] = [];
  for (const [name, fn] of [["hacker-news-api", fromHackerNews], ["hacker-news-algolia", fromAlgolia], ["lobsters", fromLobsters]] as const) {
    try {
      const items = await fn();
      if (items.length >= 5) return { items, source: name, errors };
      errors.push(`${name}: only ${items.length} items`);
    } catch (e) { errors.push(`${name}: ${(e as Error).message}`); }
  }
  return { items: [], source: "none", errors };
}

/** Replace the stored batch (only if we actually got news: a failed day keeps yesterday's list). */
export async function refreshNews(db: Db) {
  const r = await fetchNews();
  if (!r.items.length) return r;
  await db.transaction(async (tx) => {
    await tx.delete(newsItems);
    await tx.insert(newsItems).values(r.items.map((x) => ({ ...x, fetchedAt: new Date() })));
  });
  return r;
}

export async function newsAgeHours(db: Db): Promise<number | null> {
  const [row] = (await db.execute(sql`SELECT EXTRACT(EPOCH FROM now() - max(fetched_at)) / 3600 AS h FROM news_items`)) as unknown as Array<{ h: string | null }>;
  return row?.h == null ? null : Number(row.h);
}
