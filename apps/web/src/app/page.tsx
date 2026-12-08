import Link from "next/link";
import { headers } from "next/headers";
import { listMonitors, openIncidents } from "@/lib/queries";
import { currentUser } from "@/lib/auth";
import { CATEGORIES, ago, categoryLabel, categoryTone, host, pct } from "@/lib/format";
import { Sparkline, UptimeBar } from "@/components/viz";
import { AddMonitors } from "@/components/AddMonitors";
import { AutoRefresh } from "@/components/AutoRefresh";
import { SortableGrid } from "@/components/SortableGrid";
import { getSql } from "@vigil/db";

export const dynamic = "force-dynamic";


export default async function Overview({ searchParams }: { searchParams: Promise<{ cat?: string; tag?: string }> }) {
  const { cat, tag } = await searchParams;
  const me = await currentUser(await headers());
  if (!me) return null;
  const [everything, openAll, pins] = await Promise.all([
    listMonitors(me), openIncidents(me),
    getSql()<Array<{ monitor_id: string }>>`SELECT monitor_id FROM monitor_pins WHERE user_id = ${me.id} ORDER BY position`,
  ]);

  // Everyone (admins too) sees their own sites here: owned, co-owned or shared with them.
  // Other users' sites are listed on their row of the Users page.
  const all = everything.filter((m) => m.mine || m.sharedWithMe);
  const inTab = new Set(all.map((m) => m.id));
  const open = openAll.filter((o) => inTab.has(o.i.monitorId));

  const active = all.filter((m) => !m.paused);
  const down = active.filter((m) => m.state?.status === "down");
  const slow = active.filter((m) => m.state?.category === "slow");
  const up = active.filter((m) => m.state?.status === "up");
  const withUptime = active.filter((m) => m.uptime24h !== null);
  const avgUptime = withUptime.length ? withUptime.reduce((a, m) => a + m.uptime24h!, 0) / withUptime.length : null;
  const lats = active.map((m) => m.state?.lastLatencyMs).filter((v): v is number => typeof v === "number").sort((a, b) => a - b);
  const median = lats.length ? lats[Math.floor(lats.length / 2)] : null;

  const counts = new Map<string, number>();
  for (const m of active) if (m.state?.category) counts.set(m.state.category, (counts.get(m.state.category) ?? 0) + 1);
  const tags = [...new Set(all.flatMap((m) => m.tags))].sort();

  // Worst first: down, pending, slow, then alphabetical.
  const rank = (m: (typeof all)[number]) =>
    m.paused ? 5 : m.state?.status === "down" ? 0 : m.state?.status === "pending" ? 1 : m.state?.category === "slow" ? 2 : 3;
  const shown = all
    .filter((m) => (!cat || m.state?.category === cat) && (!tag || m.tags.includes(tag)))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));

  const qs = (k: "cat" | "tag", v?: string) => {
    const p = new URLSearchParams();
    const next = { cat, tag, [k]: v };
    if (next.cat) p.set("cat", next.cat);
    if (next.tag) p.set("tag", next.tag);
    const s = p.toString();
    return s ? `/?${s}` : "/";
  };

  return (
    <div className="fixed-page">
      <AutoRefresh seconds={15} />
      <div className="head">
        <div>
          <h1>Overview</h1>
          <p>{down.length ? `${down.length} down right now` : active.length ? "All monitored sites are responding" : "Nothing monitored yet"}</p>
        </div>
        {me.role !== "viewer" && <AddMonitors />}
      </div>

      {/* One slim line instead of five cards: the site list starts higher. Down sites are a toast + the bell. */}
      <div className="card statline">
        <span><b className="ok">{up.length}</b> up</span>
        <span><b className={down.length ? "bad" : ""}>{down.length}</b> down</span>
        <span><b className={slow.length ? "warn" : ""}>{slow.length}</b> slow</span>
        {all.length - active.length > 0 && <span><b>{all.length - active.length}</b> paused</span>}
        <span className="sep" />
        <span><b>{pct(avgUptime)}</b> uptime 24h</span>
        <span><b>{median ?? "—"}</b> ms median</span>
        {open.length > 0 && <Link href="/incidents" className="statline-link">{open.length} open incident{open.length === 1 ? "" : "s"} →</Link>}
      </div>

      <div className="toolbar">
        <Link className={`chip ${!cat ? "on" : ""}`} href={qs("cat", undefined)}>All <span className="n">{all.length}</span></Link>
        {CATEGORIES.filter((c) => counts.get(c.id)).map((c) => (
          <Link key={c.id} className={`chip ${cat === c.id ? "on" : ""}`} href={qs("cat", cat === c.id ? undefined : c.id)}>
            {c.label} <span className="n">{counts.get(c.id)}</span>
          </Link>
        ))}
        {tags.length > 0 && <span style={{ width: 1, height: 18, background: "var(--line)", margin: "0 4px" }} />}
        {tags.map((t) => (
          <Link key={t} className={`chip ${tag === t ? "on" : ""}`} href={qs("tag", tag === t ? undefined : t)}>{t}</Link>
        ))}
      </div>

      <div className="scroll-pane">
      {all.length === 0 ? (
        <div className="card empty">
          <h3>No domains yet</h3>
          <p>Press <span className="kbd">N</span> or use “Add domains” to paste a list.</p>
        </div>
      ) : (
        <SortableGrid
          dragEnabled={!cat && !tag}
          initialPinned={pins.map((p) => p.monitor_id)}
          cards={shown.map((m) => {
            const status = m.paused ? "paused" : m.state?.status ?? "unknown";
            const tone = categoryTone(m.state?.category);
            return { id: m.id, name: m.name, search: `${m.name} ${m.url} ${m.tags.join(" ")} ${[m.ownerName, ...m.coOwners].filter(Boolean).join(" ")}`.toLowerCase(), node: (
              <Link key={m.id} href={`/monitors/${m.id}`} className={`card mon ${status === "down" ? "down" : ""}`}>
                <div className="mon-top">
                  <span className={`dot ${status}`} />
                  <div style={{ minWidth: 0 }}>
                    <div className="mon-name">{m.name}</div>
                    <div className="mon-host">{host(m.url)}{m.state?.backoffSec && !m.paused ? <span className="backoff-tag" title={`Checking every ${Math.round(m.state.backoffSec / 60) || 1} min while it keeps failing, to avoid adding load`}> · backing off</span> : null}</div>
                  </div>
                  <div className="mon-right">
                    {m.paused ? <span className="pill">paused</span> : m.state?.category && (
                      <span className={`pill ${tone}`}>
                        {m.state.lastStatusCode && m.state.category !== "bot_challenge"
                          ? `${m.state.lastStatusCode}${m.state.category === "cf_edge" ? " · Cloudflare" : ""}`
                          : categoryLabel(m.state.category)}
                      </span>
                    )}
                  </div>
                </div>
                <UptimeBar buckets={m.buckets} />
                <div className="mon-stats">
                  <div>Uptime<b>{pct(m.uptime24h)}</b></div>
                  <div>Latency<b>{m.state?.lastLatencyMs ?? "—"}<span style={{ color: "var(--text-3)" }}> ms</span></b></div>
                  <div>Checked<b>{ago(m.state?.lastCheckedAt)}</b></div>
                  <Sparkline values={m.buckets.map((b) => b.lat)} />
                </div>
              </Link>
            ) };
          })}
        />
      )}
      </div>
    </div>
  );
}
