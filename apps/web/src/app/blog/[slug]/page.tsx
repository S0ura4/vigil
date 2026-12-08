import type { Metadata } from "next";
import { notFound } from "next/navigation";
import "../../welcome/landing.css";
import { ArticleBody } from "@/components/ArticleBody";
import { LandingFonts, LandingFooter, LandingNav } from "@/components/LandingChrome";
import { ARTICLES, articleBySlug, fmtArticleDate } from "@/lib/articles";

type P = { params: Promise<{ slug: string }> };

export const dynamicParams = false; // unknown slugs are a real 404, not a streamed page

export function generateStaticParams() { return ARTICLES.map((a) => ({ slug: a.slug })); }

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const a = articleBySlug((await params).slug);
  return a ? { title: `${a.title} · Vigil`, description: a.excerpt } : { title: "Not found · Vigil" };
}

export default async function ArticlePage({ params }: P) {
  const a = articleBySlug((await params).slug);
  if (!a) notFound();
  const others = ARTICLES.filter((x) => x.slug !== a.slug).slice(0, 2);
  return (
    <div className="landing">
      <LandingFonts />
      <LandingNav active="blog" />
      <article className="l-article">
        <header className="l-wrap l-article-head">
          <a href="/blog" className="l-back-link">← All articles</a>
          <span className="post-meta"><b>{a.tag}</b> · {fmtArticleDate(a.date)} · {a.minutes} min read · The Vigil team</span>
          <h1 className="l-serif">{a.title}</h1>
          <p className="l-article-lead">{a.excerpt}</p>
        </header>
        <div className="l-wrap"><div className="l-article-img" style={{ backgroundImage: `url(/landing/${a.image}.jpg)` }} /></div>
        <div className="l-wrap l-article-body"><ArticleBody body={a.body} /></div>
      </article>
      <section className="l-wrap l-section l-more">
        <h2 className="l-serif">Keep reading</h2>
        <div className="post-grid">
          {others.map((o) => (
            <a key={o.slug} href={`/blog/${o.slug}`} className="post">
              <div className="post-img" style={{ backgroundImage: `url(/landing/${o.image}.jpg)` }} />
              <div className="post-body"><span className="post-meta"><b>{o.tag}</b> · {o.minutes} min read</span><h2>{o.title}</h2><p>{o.excerpt}</p></div>
            </a>
          ))}
        </div>
      </section>
      <LandingFooter />
    </div>
  );
}
