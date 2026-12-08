import Link from "next/link";
import { headers } from "next/headers";
import { listMonitors, openIncidents, upstream } from "@/lib/queries";
import { currentUser } from "@/lib/auth";
import { CATEGORIES, ago, categoryLabel, categoryTone, duration, host, pct } from "@/lib/format";
import { Sparkline, UptimeBar } from "@/components/viz";
import { AddMonitors } from "@/components/AddMonitors";
import { AutoRefresh } from "@/components/AutoRefresh";
import { SortableGrid } from "@/components/SortableGrid";
import { getSql } from "@vigil/db";

export const dynamic = "force-dynamic";

const UP_TONE: Record<string, string> = { none: "ok", minor: "warn", major: "bad", critical: "bad", unknown: "" };

export default async function Overview({ searchParams }: { searchParams: Promise<{ cat?: string; tag?: string; owner?: string }> }) {
  const { cat, tag, owner } = await searchParams;
  const me = await currentUser(await headers());
  if (!me) return null;
  const [everything, openAll, ups, pins] = await Promise.all([
    listMonitors(me), openIncidents(me), upstream(),
    getSql()<Array<{ monitor_id: string }>>`SELECT monitor_id FROM monitor_pins WHERE user_id = ${me.id} ORDER BY position`,
  ]);

  // Admins land on their own sites; every other user's sites live in that user's tab.
  const isAdmin = me.role === "admin";
  const ownersOf = (m: (typeof everything)[number]) => [m.ownerName ?? "unowned", ...m.coOwners];
  const view = isAdmin && owner && owner !== me.username ? owner : null; // null = my sites
  const all = !isAdmin ? everything : view ? everything.filter((m) => ownersOf(m).includes(view)) : everything.filter((m) => m.mine || m.sharedWithMe);
  const inTab = new Set(all.map((m) => m.id));
  const open = openAll.filter((o) => inTab.has(o.i.monitorId));
  const ownerTabs = isAdmin
    ? [...everything.flatMap(ownersOf).filter((n) => n !== me.username).reduce((acc, n) => acc.set(n, (acc.get(n) ?? 0) + 1), new Map<string, number>())].sort((a, b) => a[0].localeCompare(b[0]))
    : [];
  const mineCount = isAdmin ? everything.filter((m) => m.mine || m.sharedWithMe).length : all.length;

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

  const qs = (k: "cat" | "tag" | "owner", v?: string) => {
    const p = new URLSearchParams();
    const next = { cat, tag, owner: view ?? undefined, [k]: v };
    if (next.owner) p.set("owner", next.owner);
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

      {ownerTabs.length > 0 && (
        <nav className="tabs owner-tabs" aria-label="Whose sites">
          <Link className={`tab ${!view ? "on" : ""}`} href="/">My sites <span className="n">{mineCount}</span></Link>
          {ownerTabs.map(([name, n]) => (
            <Link key={name} className={`tab ${view === name ? "on" : ""}`} href={`/?owner=${encodeURIComponent(name)}`}>{name} <span className="n">{n}</span></Link>
          ))}
        </nav>
      )}

      <div className="kpis">
        <div className="card kpi"><div className="label">Up</div><div className="value ok">{up.length}</div><div className="sub">of {active.length} active</div></div>
        <div className="card kpi"><div className="label">Down</div><div className={`value ${down.length ? "bad" : ""}`}>{down.length}</div><div className="sub">{open.length} open incident{open.length === 1 ? "" : "s"}</div></div>
        <div className="card kpi"><div className="label">Slow</div><div className={`value ${slow.length ? "warn" : ""}`}>{slow.length}</div><div className="sub">over threshold</div></div>
        <div className="card kpi"><div className="label">Uptime 24h</div><div className="value">{pct(avgUptime)}</div><div className="sub">avg across sites</div></div>
        <div className="card kpi"><div className="label">Median latency</div><div className="value">{median ?? "—"}<span style={{ fontSize: 13, color: "var(--text-3)" }}> ms</span></div><div className="sub">last check</div></div>
      </div>

      {down.length > 0 && (
        <div className="banner">
          <h3>Down now</h3>
          <ul>
            {down.map((m) => (
              <li key={m.id}>
                <span className="dot down" />
                <Link href={`/monitors/${m.id}`}><b>{m.name}</b></Link>
                <span className="pill bad">{m.state?.lastStatusCode ?? categoryLabel(m.state?.category)}</span>
                <span className="meta">down {duration(m.state?.lastChangeAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="upstrip">
        {ups.map(({ p, s }) => (
          <Link key={p.id} href="/upstream" className="upchip">
            <span className={`dot ${UP_TONE[s?.indicator ?? "unknown"] === "ok" ? "up" : UP_TONE[s?.indicator ?? "unknown"] === "bad" ? "down" : s?.indicator === "minor" ? "pending" : "unknown"}`} />
            {p.name}
            <small>{s?.indicator === "none" ? "operational" : s?.indicator ?? "not polled"}</small>
          </Link>
        ))}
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
          dragEnabled={!cat && !tag && !view}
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
                    <div className="mon-host">{host(m.url)}{me.role === "admin"
                      ? (m.coOwners.length || !m.mine) && <span className="owner-tag"> · {m.coOwners.length ? `owners ${[m.ownerName ?? "none", ...m.coOwners].join(", ")}` : `owner ${m.ownerName ?? "none"}`}</span>
                      : !m.mine && <span className="owner-tag"> · shared by {m.ownerName ?? "?"}</span>}</div>
                  </div>
                  <div className="mon-right">
                    {m.paused ? <span className="pill">paused</span> : m.state?.category && (
                      <span className={`pill ${tone}`}>
                        {["client_error", "server_error", "cf_edge"].includes(m.state.category) && m.state.lastStatusCode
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
