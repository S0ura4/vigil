"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const KINDS = [
  { kind: "down", label: "Site down" },
  { kind: "reminder", label: "Still down" },
  { kind: "recovered", label: "Back up" },
] as const;

type Result = { status: string; error?: string | null; info?: string | null; to?: string[] };

/** Pick an email type and site, see the real email, send it to yourself or any address. */
export function EmailTester({ sites, myRecipients, canSend }: { sites: Array<{ id: string; name: string }>; myRecipients: string[]; canSend: boolean }) {
  const router = useRouter();
  const [kind, setKind] = useState<string>("down");
  const [site, setSite] = useState<string>(sites[0]?.id ?? "");
  const [view, setView] = useState<"html" | "text">("html");
  const [target, setTarget] = useState<"mine" | "address">(myRecipients.length ? "mine" : "address");
  const [address, setAddress] = useState("");
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [err, setErr] = useState("");
  const poll = useRef<ReturnType<typeof setTimeout> | null>(null);

  const qs = `kind=${kind}${site ? `&monitor=${site}` : ""}`;
  useEffect(() => {
    let live = true;
    fetch(`/api/alerts/preview?${qs}`, { method: "HEAD" }).then((r) => live && setSubject(decodeURIComponent(r.headers.get("x-email-subject") ?? "")));
    if (view === "text") fetch(`/api/alerts/preview?${qs}&format=text`).then((r) => r.text()).then((t) => live && setText(t));
    return () => { live = false; };
  }, [qs, view]);
  useEffect(() => () => { if (poll.current) clearTimeout(poll.current); }, []);

  async function send() {
    setBusy(true); setErr(""); setResult(null);
    const r = await fetch("/api/alerts/test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, monitorId: site || null, target, address }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setBusy(false); setErr(j.error ?? `HTTP ${r.status}`); return; }
    setResult({ status: "pending", to: j.to });
    const started = Date.now();
    const check = async () => {
      const s = await fetch(`/api/alerts/test?id=${j.id}`).then((x) => x.json()).catch(() => null);
      if (s && (s.status === "sent" || s.status === "failed")) { setResult(s); setBusy(false); router.refresh(); return; }
      if (Date.now() - started > 45_000) { setResult({ status: "timeout" }); setBusy(false); return; }
      if (s) setResult(s);
      poll.current = setTimeout(check, 1000);
    };
    poll.current = setTimeout(check, 700);
  }

  return (
    <div className="mail-test">
      <div className="card section mail-controls">
        <h2>Email type</h2>
        <div className="seg" role="radiogroup" aria-label="Email type">
          {KINDS.map((k) => (
            <button key={k.kind} type="button" role="radio" aria-checked={kind === k.kind} className={`seg-btn kind-${k.kind}${kind === k.kind ? " on" : ""}`} onClick={() => setKind(k.kind)}>{k.label}</button>
          ))}
        </div>

        <label className="field-label" htmlFor="mt-site">Site</label>
        <select id="mt-site" className="select" value={site} onChange={(e) => setSite(e.target.value)}>
          {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          <option value="">Sample site (example.com)</option>
        </select>
        <p className="dim hint">Uses the site's last real failure when it has one, so you see your actual error details. Otherwise sample data.</p>

        {canSend ? (
          <>
            <label className="field-label">Send to</label>
            <label className="radio"><input type="radio" checked={target === "mine"} disabled={!myRecipients.length} onChange={() => setTarget("mine")} />
              My recipients {myRecipients.length ? <span className="dim">({myRecipients.length === 1 ? myRecipients[0] : `${myRecipients.length} people`})</span> : <span className="dim">(list is empty)</span>}</label>
            <label className="radio"><input type="radio" checked={target === "address"} onChange={() => setTarget("address")} /> Another address</label>
            {target === "address" && <input className="input" type="email" placeholder="name@example.com" value={address} onChange={(e) => setAddress(e.target.value)} />}
            <button className="btn primary send-btn" disabled={busy || (target === "address" && !address.trim())} onClick={send}>{busy ? "Sending…" : "Send test email"}</button>
            <p className="dim hint">Test emails are marked [TEST]. Limit 10 an hour.</p>
          </>
        ) : (
          <p className="dim hint">Viewer accounts can preview but not send.</p>
        )}

        {err && <div className="err">{err}</div>}
        {result && (
          <div className={`send-result ${result.status}`}>
            {result.status === "pending" || result.status === "sending" ? <>Sending to {result.to?.join(", ")}…</>
              : result.status === "sent" ? <><b>Delivered to the mail server.</b> {result.to?.join(", ")}{result.info && <div className="mono small">{result.info}</div>}</>
              : result.status === "failed" ? <><b>Failed.</b><div className="mono small">{result.error}</div></>
              : <>Still queued after 45 s. Is the worker running? Check the delivery log below.</>}
          </div>
        )}
      </div>

      <div className="card mail-preview">
        <div className="mail-bar">
          <div className="mail-subject" title={subject}><span className="dim">Subject</span> {subject || "…"}</div>
          <div className="seg small">
            <button type="button" className={`seg-btn${view === "html" ? " on" : ""}`} onClick={() => setView("html")}>Email</button>
            <button type="button" className={`seg-btn${view === "text" ? " on" : ""}`} onClick={() => setView("text")}>Plain text</button>
          </div>
        </div>
        {view === "html"
          ? <iframe key={qs} title="Email preview" className="mail-frame" src={`/api/alerts/preview?${qs}`} sandbox="allow-popups allow-popups-to-escape-sandbox" />
          : <pre className="mail-text">{text}</pre>}
      </div>
    </div>
  );
}
