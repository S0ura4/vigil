import { NextResponse } from "next/server";
import { gatherIntel, type SiteIntelData } from "@vigil/db/intel";
import { hit, visitorId } from "@/lib/ratelimit";

/*
 * Public "check any site" lookup on the landing page. Signed-out, so:
 *  - same-origin only (no embedding the tool elsewhere),
 *  - rate limited per visitor and globally (database-backed, survives restarts),
 *  - at most 3 lookups running at once, results cached 10 minutes,
 *  - gatherIntel(publicOnly) refuses private / internal targets (SSRF guard, checked at connect time).
 */
export const dynamic = "force-dynamic";

const PER_VISITOR = [
  { max: 5, seconds: 60, label: "5 checks a minute" },
  { max: 20, seconds: 3600, label: "20 checks an hour" },
  { max: 50, seconds: 86400, label: "50 checks a day" },
];
const EVERYONE = [{ max: 300, seconds: 3600, label: "the site-wide hourly limit" }];
const MAX_RUNNING = 3;
const CACHE_MS = 10 * 60_000;

let running = 0;
const cache = new Map<string, { at: number; data: SiteIntelData }>();

const err = (status: number, error: string, extra: Record<string, string> = {}) =>
  NextResponse.json({ error }, { status, headers: { "cache-control": "no-store", ...extra } });

export async function POST(req: Request) {
  // Same-origin only.
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return err(403, "Use the form on the Vigil homepage.");

  const body = await req.json().catch(() => null);
  const raw = typeof body?.url === "string" ? body.url.trim() : "";
  if (body?.website) return err(400, "Something went wrong."); // honeypot field: bots fill it, people never see it
  if (!raw || raw.length > 300) return err(400, "Enter a web address, like example.com.");
  let url: URL;
  try { url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return err(400, "That doesn't look like a web address."); }
  const key = `${url.protocol}//${url.hostname.toLowerCase()}${url.port ? `:${url.port}` : ""}${url.pathname}`;

  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_MS) return NextResponse.json({ data: cached.data, cached: true }, { headers: { "cache-control": "no-store" } });

  const rl = await hit("public-lookup", visitorId(req.headers), PER_VISITOR, EVERYONE);
  if (!rl.ok) {
    const mins = Math.ceil(rl.retryAfter / 60);
    return err(429, `You've reached ${rl.reason}. Try again in ${rl.retryAfter < 90 ? `${rl.retryAfter} seconds` : `${mins} minutes`}.`, { "retry-after": String(rl.retryAfter) });
  }
  if (running >= MAX_RUNNING) return err(503, "Lots of checks running right now. Try again in a few seconds.", { "retry-after": "5" });

  running++;
  try {
    const data = await Promise.race([
      gatherIntel(url.toString(), { publicOnly: true }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("The check took too long. Try again later.")), 25_000)),
    ]);
    cache.set(key, { at: Date.now(), data });
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
    console.log(`[public-lookup] ${new Date().toISOString()} ${url.hostname} ok`);
    return NextResponse.json({ data }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return err(400, (e as Error).message);
  } finally {
    running--;
  }
}
