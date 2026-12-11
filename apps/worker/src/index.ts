import { getDb, getSql } from "@vigil/db";
import { config, log, mailEnabled, mailSender, smtpEnabled, telegramEnabled } from "./config";
import { Scheduler } from "./scheduler";
import { rollupAndPrune } from "./retention";
import { warmMemes } from "@vigil/db/memes";
import { newsAgeHours, refreshNews } from "@vigil/db/news";
import { processEmailTests } from "./notify/tests";
import { pollUpstream } from "./upstream";
import { setState, syncEpss, syncKev, syncNvd, getState } from "@vigil/db/cve";
import { refreshIntel, staleIntel } from "@vigil/db/intel";

const db = getDb();
const scheduler = new Scheduler(db);

log("boot", "vigil worker starting", {
  outlook: mailEnabled() ? `${mailSender()} via ${smtpEnabled() ? `smtp ${config.smtp.host}:${config.smtp.port}` : "graph"}` : "NOT CONFIGURED",
  telegram: telegramEnabled() ? "on" : "off",
  failThreshold: config.failThreshold,
  alertAfterMinutes: config.alertAfterMinutes,
  concurrency: config.concurrency,
  retention: `raw ${config.rawRetentionHours}h, daily ${config.historyDays}d, log ${config.logDays}d`,
  tz: config.alertTz,
});
if (!mailEnabled() && !telegramEnabled()) log("boot", "WARNING: no alert channel configured — alerts will only be logged");

const safe = (name: string, fn: () => Promise<unknown>) => () => fn().catch((e) => log(name, "failed", (e as Error).message));

// ---- Daily news for the public blog: at NEWS_HOUR:00 in NEWS_TZ (server time), and at boot if stale.
const NEWS_TZ = process.env.NEWS_TZ || "Europe/Berlin";
const NEWS_HOUR = Number(process.env.NEWS_HOUR ?? 12);
let newsDoneFor = "";
const localParts = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: NEWS_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
};
async function newsTick(boot = false) {
  const { day, hour } = localParts();
  const age = await newsAgeHours(db);
  const due = (hour >= NEWS_HOUR && newsDoneFor !== day && (age === null || age > 1)) || (boot && (age === null || age > 24));
  if (!due) { if (hour >= NEWS_HOUR && age !== null && age <= 1) newsDoneFor = day; return; }
  const r = await refreshNews(db);
  if (r.items.length) newsDoneFor = day;
  log("news", r.items.length ? `${r.items.length} stories from ${r.source}` : "no source worked, keeping the previous list", r.errors.length ? { errors: r.errors } : undefined);
}
log("boot", `news: daily at ${String(NEWS_HOUR).padStart(2, "0")}:00 ${NEWS_TZ}`);

await scheduler.reload();
const timers = [
  (warmMemes(), setInterval(warmMemes, 6 * 3600_000)),
  (safe("news", () => newsTick(true))(), setInterval(safe("news", () => newsTick()), 60_000)),
  setInterval(() => scheduler.tick(), 1_000),
  setInterval(safe("reload", () => scheduler.reload()), 10_000),
  setInterval(safe("upstream", () => pollUpstream(db)), config.upstreamPollSeconds * 1_000),
  setInterval(safe("retention", () => rollupAndPrune(db)), 60 * 60 * 1_000),
  setInterval(safe("test-email", () => processEmailTests(db)), 15_000),
];
safe("upstream", () => pollUpstream(db))();
setTimeout(safe("retention", () => rollupAndPrune(db)), 60_000);
// Test sends are picked up instantly via NOTIFY from the web app; the 15 s poll above is the fallback.
await getSql().listen("email_test", () => void safe("test-email", () => processEmailTests(db))()).catch((e) => log("test-email", "listen failed", (e as Error).message));

// ---- Security feed: NVD every 2h (incremental), KEV every 6h, EPSS for stale scores each run.
let cveBusy = false;
async function cveSync() {
  if (cveBusy) return;
  cveBusy = true;
  const say = (m: string) => log("cve", m);
  try {
    const kevAt = JSON.parse((await getState(db, "kev_last_sync")) ?? "null")?.at;
    if (!kevAt || Date.now() - new Date(kevAt).getTime() > 6 * 3600_000) await syncKev(db, say);
    await syncNvd(db, say);
    await syncEpss(db, 3000, say);
    await setState(db, "cve_last_error", "{}");
  } catch (e) {
    say(`sync failed: ${(e as Error).message}`);
    await setState(db, "cve_last_error", JSON.stringify({ at: new Date().toISOString(), message: (e as Error).message })).catch(() => {});
  } finally {
    cveBusy = false;
  }
}
timers.push(setInterval(() => void cveSync(), 2 * 3600_000));
setTimeout(() => void cveSync(), 15_000);

// ---- Site intel (Extras): new monitors within ~5 min, everything else refreshed daily.
let intelBusy = false;
async function intelSweep() {
  if (intelBusy) return;
  intelBusy = true;
  try {
    for (const m of await staleIntel(db, 24, 5)) {
      await refreshIntel(db, m.id, m.url).then(() => log("intel", `refreshed ${m.url}`)).catch((e) => log("intel", `${m.url} failed`, (e as Error).message));
    }
  } finally {
    intelBusy = false;
  }
}
timers.push(setInterval(() => void intelSweep(), 5 * 60_000));
setTimeout(() => void intelSweep(), 30_000);

if (config.heartbeatUrl) {
  const beat = safe("heartbeat", () => fetch(config.heartbeatUrl, { signal: AbortSignal.timeout(10_000) }));
  beat();
  timers.push(setInterval(beat, 60_000));
}

async function shutdown(sig: string) {
  log("boot", `${sig} received, shutting down`);
  timers.forEach(clearInterval);
  await new Promise((r) => setTimeout(r, 2_000)); // let in-flight checks finish writing
  await getSql().end({ timeout: 5 });
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
