/** Shared header / footer / fonts for the public pages (landing, blog, sign-in). */
export function LandingFonts() {
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600&family=Unbounded:wght@600;800&display=swap" />
    </>
  );
}

export function Logo({ size = 34 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand/vigil.svg" width={size} height={size} alt="" className="l-logo" />;
}

/** `base` is "" on the landing page (plain #anchors) and "/welcome" elsewhere. */
export function LandingNav({ base = "/welcome", active }: { base?: string; active?: "blog" | "check" }) {
  return (
    <header className="l-nav">
      <div className="l-wrap l-nav-in">
        <a href="/welcome" className="l-brand"><Logo /> <span>Vigil</span></a>
        <nav className="l-links" aria-label="Sections">
          <a href={`${base}#features`}>Features</a>
          <a href="/check" className={active === "check" ? "on" : undefined}>Site check</a>
          <a href={`${base}#cases`}>Case studies</a>
          <a href="/blog" className={active === "blog" ? "on" : undefined}>Blog</a>
        </nav>
        <div className="l-nav-cta">
          <a href="/login" className="l-btn l-btn-ghost">Sign in</a>
          <a href="/signup" className="l-btn l-btn-dark">Get started</a>
        </div>
      </div>
    </header>
  );
}

export function LandingFooter() {
  return (
    <footer className="l-foot">
      <div className="l-wrap l-foot-in">
        <a href="/welcome" className="l-brand"><Logo size={26} /> <span>Vigil</span></a>
        <span className="l-muted">Uptime, upstream and CVE watch · made by <a href="https://milologic.com">Milologic</a></span>
        <span className="l-foot-links"><a href="/blog">Blog</a><a href="/login">Sign in</a><span className="l-muted">Photos: Unsplash</span></span>
      </div>
    </footer>
  );
}
