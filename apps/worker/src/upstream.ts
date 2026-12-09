import { eq } from "drizzle-orm";
import { providers, providerStatus, type Db, type UpstreamIncident } from "@vigil/db";
import { config, log } from "./config";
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

const MS_OK = /^(operational|available|service restored|post-incident report published|false positive|resolved)$/i;
const plain = (s: unknown) => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/**
 * Microsoft public status (status.cloud.microsoft, no auth):
 *   consumer: [{ ServiceDisplayName, Status, Title, LastUpdatedTime }] for Teams, Outlook.com, OneDrive, Copilot...
 *   mac: { Status: "Available" | ..., Title, Message }: Microsoft's banner for tenant-wide Microsoft 365 outages.
 */
export function parseMicrosoftPublic(consumer: any[], mac: any): UpstreamSnapshot {
  const incidents: UpstreamIncident[] = [];
  const macStatus = plain(mac?.Status);
  if (macStatus && !MS_OK.test(macStatus)) {
    incidents.push({ title: plain(mac?.Title) || `Microsoft 365: ${macStatus}`, impact: "major", component: "Microsoft 365 (business)", startedAt: mac?.AuthoredDateTime, url: "https://status.cloud.microsoft" });
  }
  for (const s of Array.isArray(consumer) ? consumer : []) {
    const st = plain(s?.Status);
    if (!st || MS_OK.test(st)) continue;
    incidents.push({
      title: plain(s.Title) || `${s.ServiceDisplayName}: ${st}`,
      impact: /interruption|outage/i.test(st) ? "major" : "minor",
      component: `${s.ServiceDisplayName} · ${st}`,
      startedAt: s.LastUpdatedTime,
      url: "https://status.cloud.microsoft",
    });
  }
  const worst = incidents.reduce<Indicator>((w, i) => (RANK[i.impact as Indicator] > RANK[w] ? (i.impact as Indicator) : w), "none");
  return { indicator: worst, description: incidents.length ? `${incidents.length} active issue(s)` : "Teams, Outlook and Microsoft 365 operational", incidents };
}

// ---------- poller ----------

// One quick retry for network-level blips ("fetch failed", resets, timeouts). An HTTP error status
// is a real answer from the provider, so it is not retried.
async function fetchJson(u: string): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    let r: Response;
    try {
      r = await fetch(u, { signal: AbortSignal.timeout(15_000), headers: { accept: "application/json" } });
    } catch (e) {
      if (attempt >= 2) throw e;
      await new Promise((ok) => setTimeout(ok, 3_000));
      continue;
    }
    if (!r.ok) throw new Error(`HTTP ${r.status} from ${u}`);
    return r.json();
  }
}

async function fetchSnapshot(kind: string, url: string): Promise<UpstreamSnapshot | null> {
  const get = fetchJson;
  if (kind === "ms-public") {
    const [consumer, mac] = await Promise.all([get(`${url}/m365Consumer`), get(`${url}/mac`)]);
    return parseMicrosoftPublic(consumer as any[], mac);
  }
  const j = await fetchJson(url);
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
    alsoTelegram: id === "microsoft",
  });
}
