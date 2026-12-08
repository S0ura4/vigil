import "server-only";
import { getSql } from "@vigil/db";

export type News = { id: string; source: string; title: string; url: string; domain: string | null; points: number | null;
  comments: number | null; commentsUrl: string | null; author: string | null; postedAt: string | null; fetchedAt: string };

export async function latestNews(limit = 20): Promise<News[]> {
  return getSql()<News[]>`
    SELECT id, source, title, url, domain, points, comments, comments_url AS "commentsUrl", author,
           posted_at AS "postedAt", fetched_at AS "fetchedAt"
    FROM news_items ORDER BY rank LIMIT ${limit}`.catch(() => []);
}

export const NEWS_TZ = process.env.NEWS_TZ || "Europe/Berlin";
export const NEWS_HOUR = Number(process.env.NEWS_HOUR ?? 12);
export const sourceName = (s: string) => (s === "lobsters" ? "Lobsters" : "Hacker News");
export function ago(d: string | null) {
  if (!d) return "";
  const h = Math.round((Date.now() - new Date(d).getTime()) / 3_600_000);
  return h < 1 ? "just now" : h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}
