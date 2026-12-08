import { ago, sourceName, type News } from "@/lib/news";

/** Headlines only: title links to the original story, the meta line to its discussion. */
export function NewsList({ items, compact = false }: { items: News[]; compact?: boolean }) {
  return (
    <ol className={`news${compact ? " compact" : ""}`}>
      {items.map((n, i) => (
        <li key={n.id}>
          <span className="news-n">{String(i + 1).padStart(2, "0")}</span>
          <div className="news-main">
            <a href={n.url} target="_blank" rel="noopener noreferrer nofollow" className="news-title">{n.title}</a>
            <span className="news-meta">
              {n.domain && <span className="news-domain">{n.domain}</span>}
              {n.points != null && <span>{n.points} points</span>}
              {n.commentsUrl && <a href={n.commentsUrl} target="_blank" rel="noopener noreferrer nofollow">{n.comments ?? 0} comments on {sourceName(n.source)}</a>}
              {n.postedAt && <span>{ago(n.postedAt)}</span>}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}
