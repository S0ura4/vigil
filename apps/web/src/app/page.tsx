import Link from "next/link";
import { cookies, headers } from "next/headers";
import { listMonitors, openIncidents } from "@/lib/queries";
import { currentUser } from "@/lib/auth";
import { CATEGORIES, ago, categoryLabel, categoryTone, host, pct } from "@/lib/format";
import { Sparkline, UptimeBar } from "@/components/viz";
import { AddMonitors } from "@/components/AddMonitors";
import { AutoRefresh } from "@/components/AutoRefresh";
import { SortableGrid } from "@/components/SortableGrid";
import { ViewSwitch } from "@/components/ViewSwitch";
import { groupByServer } from "@/lib/agents";
import { getSql } from "@vigil/db";
import { diskPct, memPct } from "@vigil/db/checkup";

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

  // Servers are admin only, like the Servers page. The switch appears once one is connected.
  const servers = me.role === "admin" ? await groupByServer(everything) : [];
  const byServer = servers.length > 0 && (await cookies()).get("vigil_view")?.value === "servers";
  const filtered = !!cat || !!tag;
  const groups = byServer ? serverSections(servers, all, shown, filtered) : undefined;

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
        {servers.length > 0 && <ViewSwitch view={byServer ? "servers" : "all"} />}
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
          dragEnabled={!filtered}
          groups={groups}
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

type Row = Awaited<ReturnType<typeof listMonitors>>[number];

/** One section per server, the ones with a site down first; sites with no known server go last. */
function serverSections(servers: Awaited<ReturnType<typeof groupByServer>>, all: Row[], shown: Row[], filtered: boolean) {
  const downIn = (ms: Row[]) => ms.filter((m) => !m.paused && m.state?.status === "down").length;
  const tally = (ms: Row[]) => {
    const down = downIn(ms);
    return <span className="dim">{ms.length} site{ms.length === 1 ? "" : "s"}{down > 0 && <> · <b className="bad">{down} down</b></>}</span>;
  };
  const sections = servers.map((s) => ({ s, mine: all.filter((m) => s.monitorIds.includes(m.id)) }))
    .sort((a, b) => Number(downIn(b.mine) > 0) - Number(downIn(a.mine) > 0))
    .map(({ s, mine }) => ({
      id: s.id, ids: shown.filter((m) => s.monitorIds.includes(m.id)).map((m) => m.id),
      head: (
        <div className="srv-group-head">
          <h2><span className={`dot ${s.live ? "up" : "unknown"}`} title={s.live ? "Server is reporting" : "Server is not reporting"} /> <Link href="/servers">{s.name}</Link></h2>
          {tally(mine)}
          {!s.live ? <span className="dim">not reporting, last seen {ago(s.lastSeenAt)}</span>
            : s.server && <span className="dim">memory {memPct(s.server)}% · disk {Math.max(0, ...s.server.disks.map(diskPct))}% · load {s.server.load[0]} on {s.server.cpus} cores</span>}
          {s.notLinked > 0 && <Link href="/servers" className="link" title="Link them on the Servers page to see their logs and checkups">{s.notLinked} not linked for logs</Link>}
        </div>
      ),
      foot: !filtered && s.notMonitored.length > 0 ? <p className="dim srv-group-foot">Also on this server, not monitored: {s.notMonitored.join(", ")}</p> : null,
    }))
    .filter((g) => !filtered || g.ids.length > 0);
  const placed = new Set(servers.flatMap((s) => s.monitorIds));
  const rest = all.filter((m) => !placed.has(m.id));
  const restShown = shown.filter((m) => !placed.has(m.id));
  if (restShown.length) sections.push({
    id: "none", ids: restShown.map((m) => m.id), foot: null,
    head: <div className="srv-group-head"><h2>No connected server</h2>{tally(rest)}<Link href="/servers" className="link">Connect a server</Link></div>,
  });
  return sections;
}
