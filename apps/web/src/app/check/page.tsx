import type { Metadata } from "next";
import "../welcome/landing.css";
import { CheckReport } from "@/components/CheckReport";
import { LandingFonts, LandingFooter, LandingNav } from "@/components/LandingChrome";

export const dynamic = "force-dynamic";

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ url?: string }> }): Promise<Metadata> {
  const { url } = await searchParams;
  return { title: url ? `${url.slice(0, 80)} · Site check · Vigil` : "Site check · Vigil" };
}

const EXAMPLES = ["github.com", "wikipedia.org", "cloudflare.com"];

export function CheckForm({ value = "" }: { value?: string }) {
  return (
    <form className="l-lookup-form" action="/check" method="get">
      <label className="l-sr" htmlFor="check-url">Web address</label>
      <input id="check-url" name="url" defaultValue={value} placeholder="Enter a website, e.g. example.com" inputMode="url" autoComplete="off" spellCheck={false} maxLength={300} required />
      <button className="l-btn l-btn-accent l-btn-lg" type="submit">Check site</button>
    </form>
  );
}

export default async function CheckPage({ searchParams }: { searchParams: Promise<{ url?: string }> }) {
  const raw = ((await searchParams).url ?? "").trim().slice(0, 300);
  return (
    <div className="landing">
      <LandingFonts />
      <LandingNav active="check" />
      <section className="l-wrap ck-head">
        <span className="l-kicker">Site check</span>
        <h1 className="l-serif">What&apos;s behind <em>{raw ? raw.replace(/^https?:\/\//, "").replace(/\/$/, "") : "any website?"}</em></h1>
        <CheckForm value={raw} />
        {!raw && <div className="l-lookup-ex">Try: {EXAMPLES.map((x) => <a key={x} href={`/check?url=${x}`}>{x}</a>)}</div>}
      </section>
      <section className="l-wrap ck-body">
        {raw ? <CheckReport url={raw} /> : (
          <div className="ck-intro">
            {[["🌍", "Hosting", "Which network serves it, and whether a CDN sits in front."], ["🔒", "Certificate", "Who issued it and how long it has left."],
              ["🏷️", "Domain", "Registrar, age and renewal date."], ["✉️", "Email", "Provider, SPF and DMARC policy."],
              ["🛡️", "Security basics", "Ten headers and records that make a site harder to abuse."], ["⚙️", "Technology", "What it's built with, from public clues."]]
              .map(([i, t, d]) => <div key={t} className="ck-intro-item"><span className="ck-icon">{i}</span><b>{t}</b><p>{d}</p></div>)}
          </div>
        )}
        <div className="ck-cta">
          <div><h3>Want to know the moment it goes down?</h3><p className="l-muted">Vigil keeps watch around the clock and tells the right people the moment something breaks, in plain English.</p></div>
          <a href="/signup" className="l-btn l-btn-accent l-btn-lg">Start watching</a>
        </div>
      </section>
      <LandingFooter />
    </div>
  );
}
