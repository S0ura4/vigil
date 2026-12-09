"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Down = { id: string; name: string; code: number | null; category: string | null; since: string | null };
type Note = { id: string; kind: "down" | "up"; monitorId: string; name: string; at: string; code: number | null; category: string | null };
type Data = { down: Down[]; items: Note[]; unread: number };

const LABEL: Record<string, string> = { timeout: "Timeout", dns: "DNS", connection: "Connection", tls: "TLS", cf_edge: "Cloudflare", server_error: "5xx", client_error: "4xx", unexpected: "Unexpected", not_found: "404", forbidden: "403", bot_challenge: "Bot check", auth_required: "401", rate_limited: "429", unavailable: "503" };
const why = (d: { code: number | null; category: string | null }) => (d.code ? String(d.code) : LABEL[d.category ?? ""] ?? "down");
function ago(s: string | null) {
  if (!s) return "";
  const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m ago` : `${Math.floor(m / 1440)}d ago`;
}
const DISMISSED = "vigil.downToast.dismissed";

/**
 * Bell + notification panel + toasts.
 *  - Down toast: stays until you close it; comes back when another site goes down.
 *  - Back-up toast: green, fades after 8 s.
 *  - Bell: unread count of down / back-up events (last 7 days); opening the panel marks them read.
 */
export function Notifier() {
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [recovered, setRecovered] = useState<Array<{ id: string; name: string }>>([]);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // Portals only after mount: rendering one during hydration (where the server rendered nothing)
  // is a hydration mismatch (#418). React then drops the streamed HTML and every later
  // streamed segment fails with "null.parentNode" (hundreds per load on Overview).
  const [mounted, setMounted] = useState(false);
  const prevDown = useRef<Map<string, string> | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/notifications", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return;
    const j: Data = await r.json();
    const now = new Map(j.down.map((d) => [d.id, d.name]));
    if (prevDown.current) {
      const back = [...prevDown.current].filter(([id]) => !now.has(id)).map(([id, name]) => ({ id, name }));
      if (back.length) {
        setRecovered((x) => [...x, ...back]);
        back.forEach((b) => setTimeout(() => setRecovered((x) => x.filter((y) => y.id !== b.id)), 8000));
      }
    }
    prevDown.current = now;
    setData(j);
  }, []);

  useEffect(() => {
    setMounted(true);
    setSlot(document.getElementById("notif-slot"));
    try { setDismissed(JSON.parse(localStorage.getItem(DISMISSED) ?? "[]")); } catch {}
    load();
    const t = setInterval(load, 30_000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(t); window.removeEventListener("focus", onFocus); };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !(t as HTMLElement).closest?.(".notif-btn")) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && data?.unread) {
      setData({ ...data, unread: 0 });
      await fetch("/api/notifications", { method: "POST" }).catch(() => {});
    }
  }
  function dismiss() {
    const ids = data?.down.map((d) => d.id) ?? [];
    setDismissed(ids);
    localStorage.setItem(DISMISSED, JSON.stringify(ids));
  }

  const down = data?.down ?? [];
  const showToast = down.some((d) => !dismissed.includes(d.id)) && !open;
  const badge = data?.unread ?? 0;

  const bell = (
    <button type="button" className={`notif-btn${down.length ? " alarm" : ""}`} onClick={toggle} aria-expanded={open} aria-label={`Notifications${badge ? ` (${badge} new)` : ""}`} data-tip="Notifications">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="nav-icon">
        <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z" /><path d="M10 19.5a2 2 0 0 0 4 0" />
      </svg>
      <span className="nav-label">Notifications</span>
      {badge > 0 && <span className="notif-badge">{badge > 99 ? "99+" : badge}</span>}
      {!badge && down.length > 0 && <span className="notif-dot" aria-hidden />}
    </button>
  );

  const overlay = (
    <>
      {open && (
        <div className="notif-panel" ref={panelRef} role="dialog" aria-label="Notifications">
          <div className="notif-head"><b>Notifications</b><span className="dim">your sites · last 7 days</span></div>
          {down.length > 0 && (
            <div className="notif-section">
              <div className="notif-sub bad">Down now · {down.length}</div>
              {down.map((d) => (
                <Link key={d.id} href={`/monitors/${d.id}`} className="notif-row down" onClick={() => setOpen(false)}>
                  <span className="dot down" /><span className="notif-name">{d.name}</span><span className="pill bad">{why(d)}</span><span className="dim notif-when">{ago(d.since)}</span>
                </Link>
              ))}
            </div>
          )}
          <div className="notif-section">
            <div className="notif-sub">Recent</div>
            {(data?.items ?? []).map((n) => (
              <Link key={n.id} href={`/monitors/${n.monitorId}`} className={`notif-row ${n.kind}`} onClick={() => setOpen(false)}>
                <span className={`dot ${n.kind === "down" ? "down" : "up"}`} />
                <span className="notif-name">{n.name} <span className="dim">{n.kind === "down" ? `went down · ${why(n)}` : "is back up"}</span></span>
                <span className="dim notif-when">{ago(n.at)}</span>
              </Link>
            ))}
            {data && data.items.length === 0 && <div className="dim notif-empty">Nothing in the last 7 days.</div>}
          </div>
        </div>
      )}
      <div className="toasts" aria-live="polite">
        {showToast && (
          <div className="toast bad" role="alert">
            <div className="toast-top">
              <b>{down.length} {down.length === 1 ? "site is" : "sites are"} down</b>
              <button type="button" className="toast-x" onClick={dismiss} aria-label="Dismiss">×</button>
            </div>
            <ul>
              {down.slice(0, 4).map((d) => (
                <li key={d.id}><Link href={`/monitors/${d.id}`}>{d.name}</Link> <span className="pill bad">{why(d)}</span> <span className="dim">{ago(d.since)}</span></li>
              ))}
            </ul>
            {down.length > 4 && <button type="button" className="toast-more" onClick={toggle}>and {down.length - 4} more…</button>}
          </div>
        )}
        {recovered.map((r) => (
          <div key={r.id} className="toast ok" role="status">
            <b>{r.name}</b> is back up <button type="button" className="toast-x" onClick={() => setRecovered((x) => x.filter((y) => y.id !== r.id))} aria-label="Dismiss">×</button>
          </div>
        ))}
      </div>
    </>
  );

  return (
    <>
      {slot && createPortal(bell, slot)}
      {mounted && createPortal(overlay, document.body)}
    </>
  );
}
