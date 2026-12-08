import type { Metadata } from "next";
import "../welcome/landing.css";
import { LandingFonts, LandingFooter, LandingNav } from "@/components/LandingChrome";
import { ARTICLES, fmtArticleDate } from "@/lib/articles";
import { NewsList } from "@/components/NewsList";
import { latestNews, NEWS_HOUR, NEWS_TZ, sourceName } from "@/lib/news";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Blog · Vigil", description: "Notes on uptime, outages and keeping a calm eye on production." };

export default async function Blog() {
  const news = await latestNews(20);
  const [lead, ...rest] = ARTICLES;
  return (
    <div className="landing">
      <LandingFonts />
      <LandingNav active="blog" />
      <section className="l-wrap l-blog-head">
        <span className="l-kicker">Blog</span>
        <h1 className="l-serif">News &amp; articles</h1>
        <p className="l-muted l-head-sub">Today&apos;s top stories from {sourceName(news[0]?.source ?? "hackernews")}, refreshed every day at {String(NEWS_HOUR).padStart(2, "0")}:00 ({NEWS_TZ} time), plus notes from the Vigil team on outages, alerts and calm production.</p>
      </section>
      <section className="l-wrap l-blog-news">
        <div className="l-news-sub">Today on {sourceName(news[0]?.source ?? "hackernews")}{news[0] && <span className="l-muted"> · updated {new Date(news[0].fetchedAt).toLocaleString("en-GB", { timeZone: NEWS_TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>}</div>
        {news.length ? <NewsList items={news} /> : <p className="l-muted">Today&apos;s headlines are on their way.</p>}
      </section>
      <section className="l-wrap l-section l-blog-list">
        <div className="l-news-sub">From the Vigil team</div>
        <a href={`/blog/${lead.slug}`} className="post post-lead">
          <div className="post-img" style={{ backgroundImage: `url(/landing/${lead.image}.jpg)` }} />
          <div className="post-body">
            <span className="post-meta"><b>{lead.tag}</b> · {fmtArticleDate(lead.date)} · {lead.minutes} min read</span>
            <h2>{lead.title}</h2>
            <p>{lead.excerpt}</p>
            <span className="post-more">Read the article →</span>
          </div>
        </a>
        <div className="post-grid">
          {rest.map((a) => (
            <a key={a.slug} href={`/blog/${a.slug}`} className="post">
              <div className="post-img" style={{ backgroundImage: `url(/landing/${a.image}.jpg)` }} />
              <div className="post-body">
                <span className="post-meta"><b>{a.tag}</b> · {a.minutes} min read</span>
                <h2>{a.title}</h2>
                <p>{a.excerpt}</p>
              </div>
            </a>
          ))}
        </div>
      </section>
      <LandingFooter />
    </div>
  );
}
