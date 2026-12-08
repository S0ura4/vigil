import type { Metadata } from "next";
import "./landing.css";
import { LandingFonts, LandingFooter, LandingNav, Logo } from "@/components/LandingChrome";
import { NewsList } from "@/components/NewsList";
import { ARTICLES } from "@/lib/articles";
import { latestNews, NEWS_HOUR, NEWS_TZ, sourceName } from "@/lib/news";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Vigil · a calm eye on every site you run",
  description: "Round-the-clock uptime monitoring, plain-English errors, upstream status and CVE watch, with alerts that reach the right people.",
};

/* Case studies: how teams like these use Vigil. Built from real features, no invented customers. */
const CASES = [
  { tag: "agency", label: "Agency", img: "cs-agency", title: "A web agency watching every client's prod and UAT",
    body: "Dozens of client sites on one board, tagged client · prod and client · uat. Each site's alerts go only to the people who care about it, so nobody gets spammed with a site that isn't theirs." },
  { tag: "commerce", label: "E-commerce", img: "cs-shop", title: "A storefront that hears about a 502 before shoppers do",
    body: "Watched around the clock. The alert says what broke in plain English (\"the origin server returned 502\"), not just a status code, and a second email lands the moment checkout is back." },
  { tag: "infra", label: "Infrastructure", img: "cs-infra", title: "Telling \"our server\" apart from \"Cloudflare's bad day\"",
    body: "Upstream status for Cloudflare, Google, Microsoft and DigitalOcean sits next to your own sites, and Cloudflare 52x errors are labelled as such. You know whose problem it is before you open a terminal." },
  { tag: "solo", label: "Freelance", img: "cs-solo", title: "One developer, personal projects, zero noise",
    body: "Private by default: your sites and your recipient list are yours. Share a site with a client as view-only when they ask how it's doing, and keep everything else to yourself." },
  { tag: "agency", label: "Agency", img: "cs-uat", title: "Staging that people actually notice is down",
    body: "UAT sites get the same 30-second checks as production. Filter by tag, search by domain, and pin the ones on this week's launch to the top of the board." },
  { tag: "infra", label: "Security", img: "cs-launch", title: "A launch week with the CVE feed on one screen",
    body: "Keep a watchlist of the software you run. Vigil pulls NVD, CISA's known-exploited list and EPSS scores, so \"is this one urgent?\" has an answer." },
];
const FILTERS = [
  { id: "all", label: "All" }, { id: "agency", label: "Agencies" }, { id: "commerce", label: "E-commerce" },
  { id: "infra", label: "Infrastructure" }, { id: "solo", label: "Freelance" },
];

export default async function Welcome() {
  const news = await latestNews(6);
  return (
    <div className="landing">
      <LandingFonts />
      <LandingNav base="" />

      {/* ---------- hero ---------- */}
      <section className="l-hero l-wrap">
        <div className="l-hero-text">
          <span className="l-tag"><i className="l-pulse" /> Uptime · Upstream · CVE watch</span>
          <h1 className="l-display">Keep a <em>calm eye</em> on every site you run.</h1>
          <p className="l-lead">Vigil keeps watch over your sites around the clock, tells you <em>why</em> something broke in plain English, and emails exactly the people who need to know. Then it tells them again when it&apos;s fixed.</p>
          <div className="l-actions">
            <a href="/signup" className="l-btn l-btn-accent l-btn-lg">Start watching</a>
            <a href="/check" className="l-btn l-btn-ghost l-btn-lg">Check a site now</a>
          </div>
          <ul className="l-facts">
            <li><b>&lt;2 min</b> from outage to inbox</li>
            <li><b>90 days</b> of history</li>
            <li><b>One</b> source of truth for every shared site</li>
          </ul>
        </div>

        <div className="l-hero-visual" aria-hidden>
          <div className="l-glow" />
          <div className="l-frame">
            <div className="l-frame-bar"><span /><span /><span /><em>records · overview</em></div>
            <div className="l-mock">
              <div className="l-mock-stats"><span><b className="ok">27</b> up</span><span><b className="bad">1</b> down</span><span><b className="warn">2</b> slow</span><span><b>99.98%</b> 24h</span></div>
              {[
                { n: "shop.example.com", s: "up", ms: "212 ms", bars: "uuuuuuuuuuuuuuuuuuuuuuuu" },
                { n: "api.example.com", s: "up", ms: "96 ms", bars: "uuuuuuuuuuuuuuuuuuuusuuu" },
                { n: "staging.example.com", s: "down", ms: "502", bars: "uuuuuuuuuuuuuuuuuuuuuddd" },
                { n: "blog.example.org", s: "slow", ms: "3.8 s", bars: "uuuuuuuuuuuusuuuuussssuu" },
              ].map((r) => (
                <div key={r.n} className="l-mock-row">
                  <i className={`l-dot ${r.s}`} />
                  <span className="l-mock-name">{r.n}</span>
                  <span className="l-mock-bars">{[...r.bars].map((b, i) => <i key={i} className={b} />)}</span>
                  <span className={`l-mock-ms ${r.s}`}>{r.ms}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="l-toast">
            <b>staging.example.com is down</b>
            <span>The origin server returned 502 Bad Gateway · 2 people notified</span>
          </div>
        </div>
      </section>

      {/* ---------- public site check ---------- */}
      <section id="lookup" className="l-section l-wrap l-lookup-sec">
        <div className="l-head">
          <span className="l-kicker">Site check</span>
          <h2 className="l-serif">What&apos;s behind <em>any website?</em></h2>
          <p className="l-muted l-head-sub">The same &ldquo;site details&rdquo; card Vigil keeps for every monitored site: DNS, CDN, hosting network, TLS certificate, domain registration, email setup and security headers. Try it on any public site.</p>
        </div>
        <form className="l-lookup-form" action="/check" method="get">
          <label className="l-sr" htmlFor="lookup-url">Web address</label>
          <input id="lookup-url" name="url" placeholder="Enter a website, e.g. example.com" inputMode="url" autoComplete="off" spellCheck={false} maxLength={300} required />
          <button className="l-btn l-btn-accent l-btn-lg" type="submit">Check site</button>
        </form>
        <div className="l-lookup-ex">Try: {["github.com", "wikipedia.org", "cloudflare.com"].map((x) => <a key={x} href={`/check?url=${x}`}>{x}</a>)}</div>
      </section>

      {/* ---------- feature row (3-up) ---------- */}
      <section id="features" className="l-section l-wrap">
        <div className="l-head">
          <span className="l-kicker">What it watches</span>
          <h2 className="l-serif">Three things that go wrong <em>at&nbsp;2&nbsp;a.m.</em></h2>
        </div>
        <div className="l-trio">
          {[
            { img: "uptime", t: "Your sites", d: "Round-the-clock HTTP checks with status code, response time and a 24-hour strip of every result. Every failure gets its own case (404, 403, bot challenge, 429, 503, timeout, DNS, TLS…) in plain English." },
            { img: "upstream", t: "Your providers", d: "Cloudflare, Google Workspace, Google Cloud, Microsoft (Teams, Outlook, 365) and DigitalOcean, polled from their public status pages and shown beside your own sites." },
            { img: "cve", t: "Your stack", d: "A CVE watchlist for the software you run, with known-exploited flags and exploit-probability scores, so you patch what matters first." },
          ].map((f) => (
            <article key={f.t} className="l-card l-reveal">
              <div className="l-card-img" style={{ backgroundImage: `url(/landing/${f.img}.jpg)` }} />
              <div className="l-card-body"><h3>{f.t}</h3><p>{f.d}</p></div>
            </article>
          ))}
        </div>
      </section>

      {/* ---------- alternating rows ---------- */}
      <section className="l-section l-wrap l-rows">
        {[
          { img: "alerts", k: "Alerts", t: <>Emails people <em>actually read</em></>, d: "A clear headline, what we saw, the last 30 checks and a button straight to the site. A reminder while it stays down, a \"back up\" email when it recovers, and a bell and toast in the app so nothing slips by. There's even a reaction GIF to soften the blow.", list: ["Down, still-down and back-up emails", "Plain-English cause plus the raw evidence", "Send yourself a test email any time"] },
          { img: "team", k: "Ownership", t: <>One site, <em>many owners</em>, one source of truth</>, d: "When two people add the same domain, Vigil makes them co-owners of a single monitor: one shared history everyone can trust, no duplicate traffic hitting the site, and each owner's people still get the alert.", list: ["Private by default, share by username", "Switch recipients off per site", "Admins see who owns what"] },
          { img: "history", k: "History", t: <>History that <em>doesn&apos;t eat your disk</em></>, d: "Raw checks are kept for 48 hours, then rolled up into one daily snapshot per site: uptime, p50/p95 latency, status codes and the errors seen. Ninety days of trends in a few kilobytes.", list: ["24h, 7d, 30d and 90d uptime", "Incident timeline with durations", "Delivery log for every email sent"] },
        ].map((r, i) => (
          <div key={r.k} className={`l-row ${i % 2 ? "flip" : ""} l-reveal`}>
            <div className="l-row-img" style={{ backgroundImage: `url(/landing/${r.img}.jpg)` }} />
            <div className="l-row-text">
              <span className="l-kicker">{r.k}</span>
              <h2 className="l-serif">{r.t}</h2>
              <p>{r.d}</p>
              <ul className="l-ticks">{r.list.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          </div>
        ))}
      </section>

      {/* ---------- failure types + backoff ---------- */}
      <section id="failures" className="l-section l-wrap">
        <div className="l-head">
          <span className="l-kicker">Knows the difference</span>
          <h2 className="l-serif">Every failure <em>has a name.</em></h2>
          <p className="l-muted l-head-sub">&ldquo;Down&rdquo; isn&apos;t one thing. Vigil sorts every failure into its own case, explains it in plain English, and lets you filter by it.</p>
        </div>
        <div className="l-fails">
          {[
            ["404", "Not found", "The page moved or was deleted. A broken link, not a broken server."],
            ["403", "Forbidden", "A firewall or permission rule refused the request."],
            ["Bot", "Bot challenge", "A \"Just a moment…\" page answered instead of the site. People get in; checks don't. Allow-list the monitor."],
            ["401", "Login required", "The page sits behind authentication."],
            ["429", "Rate limited", "The site asked us to slow down, and Vigil does, honouring Retry-After."],
            ["503", "Unavailable", "Overloaded or in maintenance mode."],
            ["5xx", "Server error", "The application crashed or a proxy got no answer from it."],
            ["52x", "Cloudflare edge", "Cloudflare is fine; your origin behind it isn't."],
            ["⏱", "Timeout", "No answer in time: overloaded, hung or unreachable."],
            ["DNS", "DNS failure", "The name doesn't resolve. Missing records or an expired domain."],
            ["TLS", "Certificate", "Expired, mismatched or incomplete certificate chain."],
            ["⇄", "Connection", "Refused or reset: the web server is probably stopped."],
          ].map(([code, name, d]) => (
            <div key={name} className="l-fail"><span className="l-fail-code">{code}</span><div><b>{name}</b><p>{d}</p></div></div>
          ))}
        </div>
        <div className="l-backoff">
          <div className="l-backoff-text">
            <span className="l-kicker">Gentle on struggling servers</span>
            <h3>Checks back off while a site is down</h3>
            <p>An outage is confirmed at full speed. After that, Vigil stops piling load onto a server that&apos;s already struggling: the wait doubles with each failure (up to 5 minutes for timeouts, 15 for rate limits and bot walls) and Retry-After is respected. The moment the site answers, checks return to full speed.</p>
          </div>
          <ol className="l-backoff-steps" aria-label="Example: a site timing out">
            <li><b>1×</b><span>failure 1</span></li><li><b>1×</b><span>failure 2</span></li><li><b>2×</b><span>confirmed down</span></li>
            <li><b>4×</b><span>still down</span></li><li><b>8×</b><span>still down</span></li><li><b>Max</b><span>cap</span></li><li className="ok"><b>1×</b><span>back up</span></li>
          </ol>
        </div>
      </section>

      {/* ---------- how it works (dark) ---------- */}
      <section id="how" className="l-dark">
        <div className="l-wrap">
          <div className="l-head">
            <span className="l-kicker">How it works</span>
            <h2 className="l-serif">Set up in the time it takes <em>to make&nbsp;tea.</em></h2>
          </div>
          <ol className="l-steps">
            <li><span className="l-step-n">01</span><h3>Paste your domains</h3><p>One per line, with # comments if you like. Duplicates are caught and Vigil starts checking straight away.</p></li>
            <li><span className="l-step-n">02</span><h3>Choose who&apos;s told</h3><p>Add recipients once. Fine-tune per site: the CEO doesn&apos;t need the staging alerts.</p></li>
            <li><span className="l-step-n">03</span><h3>Get on with your day</h3><p>Vigil keeps watch. You hear about it when something breaks, and again when it&apos;s fixed.</p></li>
          </ol>
        </div>
      </section>

      {/* ---------- case studies (showcase grid, CSS-only filter) ---------- */}
      <section id="cases" className="l-section l-wrap l-cases">
        <div className="l-head l-head-row">
          <div>
            <span className="l-kicker">Case studies</span>
            <h2 className="l-serif">How teams <em>put Vigil to work</em></h2>
          </div>
          <p className="l-muted">Typical setups, built from what Vigil does today.</p>
        </div>
        {FILTERS.map((f) => <input key={f.id} type="radio" name="cs" id={`cs-${f.id}`} defaultChecked={f.id === "all"} className="l-sr" />)}
        <div className="l-chips" role="group" aria-label="Filter case studies">
          {FILTERS.map((f) => <label key={f.id} htmlFor={`cs-${f.id}`}>{f.label}</label>)}
        </div>
        <div className="cs-grid">
          {CASES.map((c) => (
            <article key={c.title} className={`case t-${c.tag}`}>
              <div className="case-img" style={{ backgroundImage: `url(/landing/${c.img}.jpg)` }}><span className="case-label">{c.label}</span></div>
              <div className="case-body"><h3>{c.title}</h3><p>{c.body}</p></div>
            </article>
          ))}
        </div>
      </section>

      {/* ---------- news & articles ---------- */}
      <section id="news" className="l-section l-wrap l-news-sec">
        <div className="l-head l-head-row">
          <div>
            <span className="l-kicker">News &amp; articles</span>
            <h2 className="l-serif">What the internet is <em>talking about</em></h2>
          </div>
          <a href="/blog" className="l-btn l-btn-ghost">All news &amp; articles →</a>
        </div>
        <div className="l-news-grid">
          <div className="l-news-col">
            <div className="l-news-sub">Today on {sourceName(news[0]?.source ?? "hackernews")} <span className="l-muted">· refreshed daily at {String(NEWS_HOUR).padStart(2, "0")}:00 ({NEWS_TZ.split("/")[1] ?? NEWS_TZ} time)</span></div>
            {news.length ? <NewsList items={news} compact /> : <p className="l-muted">Today&apos;s headlines are on their way.</p>}
          </div>
          <div className="l-news-col">
            <div className="l-news-sub">From the Vigil team</div>
            <div className="l-mini-posts">
              {ARTICLES.map((a) => (
                <a key={a.slug} href={`/blog/${a.slug}`} className="mini-post">
                  <div className="mini-img" style={{ backgroundImage: `url(/landing/${a.image}.jpg)` }} />
                  <div><span className="post-meta"><b>{a.tag}</b> · {a.minutes} min read</span><h3>{a.title}</h3></div>
                </a>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ---------- closing CTA ---------- */}
      <section className="l-cta" style={{ backgroundImage: "linear-gradient(180deg, rgba(10,12,14,.55), rgba(10,12,14,.88)), url(/landing/earth.jpg)" }}>
        <div className="l-wrap l-cta-in">
          <Logo size={64} />
          <h2 className="l-serif">Let Vigil <em>keep watch.</em></h2>
          <p>New accounts are approved by an admin. Sign up and you&apos;ll be watching sites within minutes.</p>
          <div className="l-actions">
            <a href="/signup" className="l-btn l-btn-accent l-btn-lg">Request access</a>
            <a href="/login" className="l-btn l-btn-light l-btn-lg">Sign in</a>
          </div>
        </div>
      </section>

      <LandingFooter />
    </div>
  );
}
