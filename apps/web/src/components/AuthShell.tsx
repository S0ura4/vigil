import "../app/welcome/landing.css";

/** Sign-in / sign-up frame in the landing page's look: nav, photo panel, form card. */
export function AuthShell({ title, kicker, image, children }: { title: React.ReactNode; kicker: string; image: string; children: React.ReactNode }) {
  return (
    <div className="landing l-auth">
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600&family=Unbounded:wght@600;800&display=swap" />
      <header className="l-nav">
        <div className="l-wrap l-nav-in">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <a href="/welcome" className="l-brand"><img src="/brand/vigil.svg" width={34} height={34} alt="" className="l-logo" /> <span>Vigil</span></a>
          <a href="/welcome" className="l-back">← Back to the homepage</a>
        </div>
      </header>
      <main className="l-wrap l-auth-grid">
        <aside className="l-auth-visual" style={{ backgroundImage: `linear-gradient(180deg, rgba(10,12,14,.35), rgba(10,12,14,.9)), url(/landing/${image}.jpg)` }}>
          <span className="l-kicker">{kicker}</span>
          <h2 className="l-serif">{title}</h2>
          <ul className="l-auth-facts">
            <li><b>&lt;2 min</b> to spot an outage</li><li><b>90 days</b> history</li><li><b>Plain-English</b> alerts</li>
          </ul>
        </aside>
        <section className="l-auth-card">{children}</section>
      </main>
    </div>
  );
}
