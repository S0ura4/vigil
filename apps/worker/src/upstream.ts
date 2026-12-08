import { eq } from "drizzle-orm";
import { providers, providerStatus, type Db, type UpstreamIncident } from "@vigil/db";
import { config, graphEnabled, log } from "./config";
import { graphGet } from "./notify/graph";
import { dispatch } from "./notify/dispatch";
import { COLORS, emailHtml } from "./notify/templates";

export type Indicator = "none" | "minor" | "major" | "critical" | "unknown";
export type UpstreamSnapshot = { indicator: Indicator; description: string; incidents: UpstreamIncident[] };

const RANK: Record<Indicator, number> = { none: 0, unknown: 0, minor: 1, major: 2, critical: 3 };

// ---------- parsers (pure, unit-tested) ----------

/** Atlassian Statuspage summary.json (Cloudflare and many others). */
export function parseStatuspage(j: any): UpstreamSnapshot {
  const incidents: UpstreamIncident[] = (j?.incidents ?? [])
    .filter((i: any) => i.status !== "resolved" && i.status !== "postmortem")
    .map((i: any) => ({ title: i.name, impact: i.impact ?? "none", url: i.shortlink, startedAt: i.started_at ?? i.created_at }));
  const ind = (j?.status?.indicator ?? "unknown") as Indicator;
  return { indicator: ind in RANK ? ind : "unknown", description: j?.status?.description ?? "", incidents };
}

/** Google Workspace / Google Cloud incidents.json: array; active = no `end`. */
export function parseGoogle(arr: any[]): UpstreamSnapshot {
  const active = (Array.isArray(arr) ? arr : []).filter((i) => !i.end);
  const incidents: UpstreamIncident[] = active.map((i) => {
    const sev = String(i.severity ?? i.status_impact ?? "").toLowerCase();
    const impact = sev.includes("high") || sev.includes("outage") ? "major" : "minor";
    return {
      title: String(i.external_desc ?? "Incident").split("\n")[0].slice(0, 200),
      impact,
      component: i.service_name ?? i.affected_products?.map((p: any) => p.title).join(", "),
      startedAt: i.begin,
      url: i.uri ? `https://status.cloud.google.com/${i.uri}` : undefined,
    };
  });
  const worst = incidents.reduce<Indicator>((w, i) => (RANK[i.impact as Indicator] > RANK[w] ? (i.impact as Indicator) : w), "none");
  return { indicator: worst, description: incidents.length ? `${incidents.length} active incident(s)` : "All systems operational", incidents };
}

/** Microsoft Graph serviceAnnouncement/healthOverviews. */
export function parseM365(j: any, watch = ["Exchange Online", "Microsoft 365 suite", "Microsoft Entra"]): UpstreamSnapshot {
  const rows: any[] = (j?.value ?? []).filter((s: any) => watch.some((w) => String(s.service).includes(w)));
  const bad = rows.filter((s) => s.status !== "serviceOperational" && s.status !== "serviceRestored");
  const incidents: UpstreamIncident[] = bad.map((s) => ({
    title: `${s.service}: ${s.status}`,
    impact: /interruption|outage/i.test(s.status) ? "major" : "minor",
    component: s.service,
  }));
  const worst = incidents.reduce<Indicator>((w, i) => (RANK[i.impact as Indicator] > RANK[w] ? (i.impact as Indicator) : w), "none");
  return { indicator: worst, description: bad.length ? "Degraded" : "Operational", incidents };
}

// ---------- poller ----------

async function fetchSnapshot(kind: string, url: string): Promise<UpstreamSnapshot | null> {
  if (kind === "m365-graph") {
    if (!graphEnabled() || !config.graph.serviceHealth) return null; // needs ServiceHealth.Read.All
    return parseM365(await graphGet(url));
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  return kind === "statuspage" ? parseStatuspage(j) : parseGoogle(j as any[]);
}

export async function pollUpstream(db: Db): Promise<void> {
  const list = await db.select().from(providers).where(eq(providers.enabled, true));
  await Promise.all(
    list.map(async (p) => {
      const [prev] = await db.select().from(providerStatus).where(eq(providerStatus.providerId, p.id));
      const now = new Date();
      try {
        const snap = await fetchSnapshot(p.kind, p.url);
        if (!snap) return;
        const prevInd = (prev?.indicator ?? "unknown") as Indicator;
        const changed = prevInd !== snap.indicator;
        await db
          .insert(providerStatus)
          .values({ providerId: p.id, indicator: snap.indicator, description: snap.description, activeIncidents: snap.incidents, checkedAt: now, changedAt: now, error: null })
          .onConflictDoUpdate({
            target: providerStatus.providerId,
            set: {
              indicator: snap.indicator, description: snap.description, activeIncidents: snap.incidents,
              checkedAt: now, error: null, ...(changed ? { changedAt: now } : {}),
            },
          });
        // Alert only on real transitions, and skip the very first observation after boot.
        if (changed && prev && prevInd !== "unknown") await alertUpstream(db, p.id, p.name, prevInd, snap);
      } catch (e) {
        const msg = (e as Error).message;
        log("upstream", `${p.id} poll failed`, msg);
        await db
          .insert(providerStatus)
          .values({ providerId: p.id, checkedAt: now, error: msg })
          .onConflictDoUpdate({ target: providerStatus.providerId, set: { checkedAt: now, error: msg } });
      }
    }),
  );
}

async function alertUpstream(db: Db, id: string, name: string, prev: Indicator, snap: UpstreamSnapshot) {
  const recovered = snap.indicator === "none";
  const badge = recovered ? "UPSTREAM RECOVERED" : `UPSTREAM ${snap.indicator.toUpperCase()}`;
  const subject = recovered ? `[UPSTREAM OK] ${name} operational` : `[UPSTREAM ${snap.indicator.toUpperCase()}] ${name} — ${snap.incidents[0]?.title ?? snap.description}`;
  const rows: Array<[string, string]> = [
    ["Provider", name],
    ["Status", `${prev} → ${snap.indicator}`],
    ...snap.incidents.slice(0, 5).map((i, n) => [`Incident ${n + 1}`, `${i.title}${i.component ? ` (${i.component})` : ""}`] as [string, string]),
  ];
  await dispatch(db, {
    kind: "upstream",
    subject,
    html: emailHtml({ accent: recovered ? COLORS.recovered : COLORS.upstream, badge, title: subject.replace(/^\[[^\]]+\]\s*/, ""), rows, link: `${config.publicBaseUrl}/upstream` }),
    telegramText: `<b>${badge}</b>\n${name}\n${snap.incidents.map((i) => `• ${i.title}`).join("\n") || snap.description}`,
    // If Microsoft is the one degraded, Outlook mail may not arrive: always mirror to Telegram.
    alsoTelegram: id === "m365",
  });
}
