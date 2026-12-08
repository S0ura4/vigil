"use client";
import { useEffect, useState } from "react";
import type { SiteIntelData } from "@vigil/db/intel";

/* Landing-style report for /check: plain-language verdicts first, raw records last. */

const SEC: Record<string, string> = {
  "HTTPS redirect": "Visitors who type http:// are moved to the encrypted site.",
  "HSTS": "Browsers remember to always use HTTPS for this site.",
  "Content-Security-Policy": "Limits which scripts can run, a strong defence against injected code.",
  "X-Frame-Options": "Stops other sites from framing this one (clickjacking).",
  "X-Content-Type-Options": "Stops browsers from guessing file types in unsafe ways.",
  "Referrer-Policy": "Controls how much of the address leaks to other sites.",
  "Server version hidden": "Doesn't advertise exact software versions to attackers.",
  "SPF": "Says which servers may send email for this domain.",
  "DMARC": "Tells inboxes what to do with email that fails those checks.",
  "CAA": "Limits which certificate authorities may issue certificates.",
};
const DMARC: Record<string, string> = {
  none: "monitoring only: fake email isn't blocked yet",
  quarantine: "suspicious email goes to spam",
  reject: "fake email is refused outright",
};

const fmtDate = (s?: string) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null);
const daysUntil = (s?: string) => (s ? Math.round((new Date(s).getTime() - Date.now()) / 86_400_000) : null);
const yearsSince = (s?: string) => (s ? Math.floor((Date.now() - new Date(s).getTime()) / (365.25 * 86_400_000)) : null);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function Meter({ value, max, tone }: { value: number; max: number; tone: "ok" | "warn" | "bad" }) {
  return <div className={`ck-meter ${tone}`}><i style={{ width: `${Math.max(4, Math.min(100, (value / max) * 100))}%` }} /></div>;
}

function Card({ icon, title, verdict, tone = "ok", children }: { icon: string; title: string; verdict: string; tone?: "ok" | "warn" | "bad" | "muted"; children?: React.ReactNode }) {
  return (
    <section className="ck-card">
      <header><span className="ck-icon" aria-hidden>{icon}</span><div><h3>{title}</h3><p className={`ck-verdict ${tone}`}>{verdict}</p></div></header>
      {children && <div className="ck-card-body">{children}</div>}
    </section>
  );
}
const Row = ({ k, v }: { k: string; v?: React.ReactNode }) => (v === undefined || v === null || v === "" ? null : <div className="ck-row"><span>{k}</span><span>{v}</span></div>);

function Report({ d }: { d: SiteIntelData }) {
  const h = d.http;
  const up = !!h?.status && h.status < 400;
  const secEntries = Object.entries(d.security ?? {});
  const passed = secEntries.filter(([, v]) => v).length;
  const tlsDays = d.tls?.daysLeft ?? null;
  const domDays = daysUntil(d.domain?.expires);
  const age = yearsSince(d.domain?.created);
  const cdn = d.cdn.map((c) => c.name);
  const countries = [...new Set(d.ips.map((i) => i.country).filter(Boolean))];
  const tech = [...new Set([...d.tech, h?.server, h?.poweredBy].filter(Boolean) as string[])];

  return (
    <div className="ck-report">
      <div className="ck-summary">
        <div className="ck-summary-main">
          <span className="l-kicker">Site report</span>
          <h2 className="ck-host">{d.host}</h2>
          {h?.finalUrl && h.finalUrl.replace(/\/$/, "") !== d.url.replace(/\/$/, "") && <p className="l-muted">ends up at <b>{h.finalUrl}</b></p>}
          <div className="ck-chips">
            <span className={`ck-chip ${up ? "ok" : "bad"}`}>{h?.status ? `${up ? "Online" : "Responding with an error"} · ${h.status}${h.timingMs ? ` in ${h.timingMs} ms` : ""}` : "Didn't answer"}</span>
            {h?.finalUrl && <span className={`ck-chip ${h.finalUrl.startsWith("https://") ? "ok" : "bad"}`}>{h.finalUrl.startsWith("https://") ? "HTTPS" : "Not encrypted"}</span>}
            {cdn.length > 0 && <span className="ck-chip">Behind {cdn.join(" + ")}</span>}
            {tlsDays !== null && <span className={`ck-chip ${tlsDays < 14 ? "bad" : tlsDays < 30 ? "warn" : "ok"}`}>Certificate {tlsDays < 0 ? "expired" : `valid ${plural(tlsDays, "more day")}`}</span>}
          </div>
        </div>
        <div className="ck-score">
          <div className="ck-score-n"><b>{passed}</b>/{secEntries.length}</div>
          <div className="l-muted">security basics in place</div>
          <Meter value={passed} max={secEntries.length || 1} tone={passed / (secEntries.length || 1) >= 0.7 ? "ok" : passed / (secEntries.length || 1) >= 0.4 ? "warn" : "bad"} />
        </div>
      </div>

      <div className="ck-grid">
        <Card icon="🌍" title="Where it's hosted"
          verdict={cdn.length ? `Served through ${cdn.join(" and ")}. The real server behind it is hidden, which is normal.` : d.hosting?.name ? `Runs on ${d.hosting.name}'s network.` : "Hosting network couldn't be identified."}>
          <Row k="Network" v={d.hosting?.name} />
          <Row k="Addresses" v={d.ips.length ? d.ips.slice(0, 4).map((i) => i.ip).join(", ") + (d.ips.length > 4 ? ` +${d.ips.length - 4}` : "") : d.dns.a.join(", ")} />
          <Row k="Country" v={countries.join(", ")} />
          {d.dns.aaaa.length > 0 && <Row k="IPv6" v="Yes" />}
        </Card>

        <Card icon="🔒" title="Security certificate" tone={tlsDays === null ? "muted" : tlsDays < 14 ? "bad" : tlsDays < 30 ? "warn" : "ok"}
          verdict={!d.tls ? "No certificate was found (the site may not use HTTPS)." : tlsDays !== null && tlsDays < 0 ? "The certificate has expired. Browsers will show a warning." : `Valid until ${fmtDate(d.tls.validTo)}, issued by ${d.tls.issuer?.split(" · ")[0] ?? "an unknown authority"}.`}>
          {tlsDays !== null && tlsDays >= 0 && <><Meter value={tlsDays} max={90} tone={tlsDays < 14 ? "bad" : tlsDays < 30 ? "warn" : "ok"} /><p className="ck-small">{plural(tlsDays, "day")} left{tlsDays > 90 ? " (long-lived certificate)" : ""}</p></>}
          <Row k="Covers" v={d.tls?.sans?.length ? plural(d.tls.sans.length, "name") : undefined} />
          <Row k="Protocol" v={d.tls?.protocol} />
        </Card>

        <Card icon="🏷️" title="Domain registration" tone={!d.domain ? "muted" : domDays !== null && domDays < 30 ? "warn" : "ok"}
          verdict={!d.domain ? "Registration details aren't public for this domain (common for some country domains)." : `${age !== null ? `Registered ${age >= 1 ? `${plural(age, "year")} ago` : "this year"}` : "Registered"}${d.domain.registrar ? ` with ${d.domain.registrar}` : ""}.`}>
          <Row k="Registered" v={fmtDate(d.domain?.created)} />
          <Row k="Renews by" v={d.domain?.expires ? `${fmtDate(d.domain.expires)}${domDays !== null ? ` (${domDays < 0 ? "overdue" : `in ${plural(domDays, "day")}`})` : ""}` : undefined} />
          <Row k="Name servers" v={(d.domain?.nameservers ?? d.dns.ns).slice(0, 3).join(", ").toLowerCase() || undefined} />
        </Card>

        <Card icon="✉️" title="Email setup" tone={d.email.dmarcPolicy === "reject" || d.email.dmarcPolicy === "quarantine" ? "ok" : d.email.spf ? "warn" : "muted"}
          verdict={!d.dns.mx.length ? "This domain doesn't receive email." : `Email is handled by ${d.email.provider ?? "its own servers"}.`}>
          <Row k="SPF" v={d.email.spf ? "Set up" : "Missing"} />
          <Row k="DMARC" v={d.email.dmarcPolicy ? `${d.email.dmarcPolicy}: ${DMARC[d.email.dmarcPolicy.toLowerCase()] ?? ""}` : "Missing: anyone can send email pretending to be this domain"} />
          {d.verifications.length > 0 && <Row k="Verified with" v={d.verifications.slice(0, 5).join(", ")} />}
        </Card>

        <Card icon="🛡️" title="Security basics" tone={passed / (secEntries.length || 1) >= 0.7 ? "ok" : "warn"}
          verdict={`${passed} of ${secEntries.length} in place.`}>
          <ul className="ck-checks">
            {secEntries.map(([k, v]) => (
              <li key={k} className={v ? "yes" : "no"}><b>{k}</b><span>{SEC[k] ?? ""}</span></li>
            ))}
          </ul>
        </Card>

        <Card icon="⚙️" title="Built with" tone={tech.length ? "ok" : "muted"}
          verdict={tech.length ? `${plural(tech.length, "technology")} spotted from public clues.` : "Nothing obvious from the outside, which is often deliberate."}>
          {tech.length > 0 && <div className="ck-tags">{tech.map((t) => <span key={t}>{t}</span>)}</div>}
        </Card>
      </div>

      <details className="ck-raw">
        <summary>Raw records <span className="l-muted">DNS, redirects and response headers</span></summary>
        <div className="ck-raw-body">
          {[["A", d.dns.a], ["AAAA", d.dns.aaaa], ["CNAME", d.dns.cname], ["NS", d.dns.ns], ["MX", d.dns.mx.map((m) => `${m.priority} ${m.exchange}`)], ["TXT", d.dns.txt], ["CAA", d.dns.caa]]
            .filter(([, v]) => (v as string[]).length)
            .map(([k, v]) => <Row key={k as string} k={k as string} v={<code>{(v as string[]).join("\n")}</code>} />)}
          {h?.redirects.length ? <Row k="Redirects" v={<code>{h.redirects.join("\n")}</code>} /> : null}
          {h && Object.keys(h.headers).length > 0 && <Row k="Headers" v={<code>{Object.entries(h.headers).map(([k, v]) => `${k}: ${v}`).join("\n")}</code>} />}
        </div>
      </details>

      <p className="ck-foot l-muted">Checked {new Date(d.gatheredAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} from public sources (DNS, certificate, registration records and response headers). Approximate by nature.</p>
    </div>
  );
}

export function CheckReport({ url }: { url: string }) {
  const [state, setState] = useState<{ data?: SiteIntelData; error?: string } | null>(null);
  const [step, setStep] = useState(0);
  useEffect(() => {
    let live = true;
    setState(null); setStep(0);
    const t = setInterval(() => setStep((s) => Math.min(s + 1, 4)), 2200);
    fetch("/api/public/lookup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (live) setState(r.ok ? { data: j.data } : { error: j.error ?? `Something went wrong (HTTP ${r.status}).` }); })
      .catch(() => live && setState({ error: "Couldn't reach Vigil. Check your connection and try again." }))
      .finally(() => clearInterval(t));
    return () => { live = false; clearInterval(t); };
  }, [url]);

  if (!state) {
    const steps = ["Looking up DNS", "Checking the certificate", "Finding the hosting network", "Reading the domain record", "Putting the report together"];
    return (
      <div className="ck-loading" aria-live="polite">
        <span className="l-kicker">Checking {url}</span>
        <ol>{steps.map((s, i) => <li key={s} className={i < step ? "done" : i === step ? "now" : ""}>{s}</li>)}</ol>
        <p className="l-muted">Usually 5 to 15 seconds.</p>
      </div>
    );
  }
  if (state.error) return <div className="l-alert bad ck-error" role="alert">{state.error}</div>;
  return <Report d={state.data!} />;
}
