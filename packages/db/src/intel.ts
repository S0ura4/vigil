/**
 * Site intel ("Extras" on a monitor): approximate, best-effort facts about a site from open sources.
 *   DNS (A/AAAA/CNAME/NS/MX/TXT/CAA/SOA/DMARC) via public resolvers, IP owner + ASN via Team Cymru (DNS),
 *   domain registration via RDAP (rdap.org), TLS certificate, HTTP headers -> CDN / server / tech hints.
 * Every step is independent and time-boxed; a failing step just leaves its field empty.
 */
import { Resolver } from "node:dns/promises";
import dnsCb, { type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { sql } from "drizzle-orm";
import { siteIntel } from "./schema";
import type { Db } from "./index";

const UA = "Mozilla/5.0 (compatible; VigilIntel/1.0)";

export type Ip = { ip: string; asn?: string; asOrg?: string; prefix?: string; country?: string; registry?: string };
export type SiteIntelData = {
  url: string;
  host: string;
  apex: string;
  dns: {
    a: string[]; aaaa: string[]; cname: string[]; ns: string[];
    mx: { exchange: string; priority: number }[]; txt: string[]; caa: string[]; soa?: Record<string, unknown>; dmarc?: string;
  };
  ips: Ip[];
  cdn: { name: string; evidence: string[] }[];
  hosting?: { name: string; note?: string };
  email: { provider?: string; spf?: string; dmarc?: string; dmarcPolicy?: string };
  verifications: string[];
  domain?: { registrar?: string; created?: string; expires?: string; updated?: string; status?: string[]; nameservers?: string[]; source?: string };
  tls?: { subject?: string; issuer?: string; validFrom?: string; validTo?: string; daysLeft?: number; sans?: string[]; protocol?: string };
  http?: { status?: number; finalUrl?: string; redirects: string[]; server?: string; poweredBy?: string; headers: Record<string, string>; timingMs?: number };
  tech: string[];
  security: Record<string, boolean>;
  errors: Record<string, string>;
  gatheredAt: string;
};

// ---------------------------------------------------------------- helpers

const timeout = <T>(p: Promise<T>, ms: number, label: string) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${label} timed out`)), ms))]);

const SLD = new Set(["com", "co", "net", "org", "gov", "edu", "ac", "or", "ne", "go", "mil", "nom", "ltd", "plc", "sch"]);
/** Approximate registrable domain: www.shop.example.com.hk -> example.com.hk */
export function apexOf(host: string) {
  const p = host.toLowerCase().replace(/\.$/, "").split(".");
  if (p.length <= 2) return p.join(".");
  const tld = p[p.length - 1], sld = p[p.length - 2];
  return tld.length === 2 && SLD.has(sld) ? p.slice(-3).join(".") : p.slice(-2).join(".");
}

/* ---------- public mode: anyone on the internet can ask for a lookup, so never touch private networks ---------- */
const BLOCK = new net.BlockList();
for (const [a, p] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const)
  BLOCK.addSubnet(a, p, "ipv4");
for (const [a, p] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["64:ff9b::", 96], ["2001:db8::", 32], ["ff00::", 8]] as const)
  BLOCK.addSubnet(a, p, "ipv6");

export function isPublicIp(ip: string): boolean {
  const v = net.isIP(ip);
  if (!v) return false;
  const mapped = v === 6 && /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return isPublicIp(mapped[1]);
  return !BLOCK.check(ip, v === 4 ? "ipv4" : "ipv6");
}

const PRIVATE_SUFFIX = /\.(local|localhost|internal|intranet|lan|home|corp|test|invalid|example|onion|arpa)$/i;

/** Throws a user-facing Error unless `url` is an http(s) URL on ports 80/443 whose name resolves only to public IPs. */
export async function assertPublicTarget(url: string) {
  let u: URL;
  try { u = new URL(url); } catch { throw new Error("That doesn't look like a web address."); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only http and https addresses can be checked.");
  if (u.username || u.password) throw new Error("Addresses with a username or password can't be checked.");
  if (u.port && u.port !== "80" && u.port !== "443") throw new Error("Only the standard web ports (80 and 443) can be checked.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) throw new Error("Enter a domain name rather than an IP address.");
  if (!host.includes(".") || PRIVATE_SUFFIX.test(host)) throw new Error("Enter a public domain name, like example.com.");
  const r = resolver();
  const [a, aaaa] = await Promise.all([r.resolve4(host).catch(() => [] as string[]), r.resolve6(host).catch(() => [] as string[])]);
  const all = [...a, ...aaaa];
  if (!all.length) throw new Error(`${host} doesn't resolve in public DNS.`);
  if (all.some((ip) => !isPublicIp(ip))) throw new Error(`${host} points to a private address, so it can't be checked from here.`);
}

/** dns.lookup that refuses non-public answers: checked at connect time, so a rebinding DNS server can't slip past. */
function guardedLookup(hostname: string, options: dnsCb.LookupOptions, cb: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void) {
  dnsCb.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err, "");
    const list = addrs as LookupAddress[];
    if (!list.length || list.some((x) => !isPublicIp(x.address))) {
      return cb(Object.assign(new Error("blocked: resolves to a private address"), { code: "EBLOCKED" }), "");
    }
    if (options.all) cb(null, list);
    else cb(null, list[0].address, list[0].family);
  });
}

function guardedGet(url: string): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return reject(new Error("redirect to a non-web address"));
    if (u.port && u.port !== "80" && u.port !== "443") return reject(new Error("redirect to a non-standard port"));
    const req = (u.protocol === "https:" ? https : http).request(u, {
      method: "GET", headers: { "user-agent": UA, accept: "text/html,*/*" }, lookup: guardedLookup as any, timeout: 10_000,
    }, (res) => {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(", ") : String(v);
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c: string) => { body += c; if (body.length > 300_000) res.destroy(); });
      res.on("close", () => resolve({ status: res.statusCode ?? 0, headers, body }));
      res.on("error", () => resolve({ status: res.statusCode ?? 0, headers, body }));
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", reject);
    req.end();
  });
}

async function httpStepSafe(url: string) {
  const redirects: string[] = [];
  let cur = url, res = await guardedGet(cur);
  const t0 = Date.now();
  for (let i = 0; i < 5 && res.status >= 300 && res.status < 400 && res.headers.location; i++) {
    redirects.push(`${res.status} ${cur}`);
    cur = new URL(res.headers.location, cur).toString();
    res = await guardedGet(cur);
  }
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(res.headers)) headers[k] = v.length > 300 ? v.slice(0, 300) + "…" : v;
  const gen = res.body.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)/i)?.[1];
  return { status: res.status, finalUrl: cur, redirects, headers, body: res.body, generator: gen, timingMs: Date.now() - t0 };
}

function resolver() {
  const r = new Resolver({ timeout: 4000, tries: 2 });
  r.setServers(["1.1.1.1", "8.8.8.8"]);
  return r;
}

// CDN / edge fingerprints: [name, header test, cname/ns pattern]
const CDNS: Array<{ name: string; header?: (h: Record<string, string>) => string | null; dns?: RegExp; asn?: string[] }> = [
  { name: "Cloudflare", header: (h) => (h["cf-ray"] ? `cf-ray: ${h["cf-ray"]}` : /cloudflare/i.test(h.server ?? "") ? `server: ${h.server}` : null), dns: /\.ns\.cloudflare\.com$|\.cdn\.cloudflare\.net$/i, asn: ["13335", "209242"] },
  { name: "Amazon CloudFront", header: (h) => (h["x-amz-cf-id"] ? "x-amz-cf-id" : /cloudfront/i.test(h.via ?? "") ? `via: ${h.via}` : null), dns: /\.cloudfront\.net$/i },
  { name: "Fastly", header: (h) => (h["x-fastly-request-id"] ? "x-fastly-request-id" : /cache-\w+/.test(h["x-served-by"] ?? "") ? `x-served-by: ${h["x-served-by"]}` : null), dns: /fastly\.net$|fastlylb\.net$/i, asn: ["54113"] },
  { name: "Akamai", header: (h) => (/akamai/i.test(h.server ?? "") ? `server: ${h.server}` : Object.keys(h).find((k) => k.startsWith("x-akamai")) ?? null), dns: /edgekey\.net$|edgesuite\.net$|akamaiedge\.net$|akamai\.net$/i, asn: ["20940", "16625"] },
  { name: "Vercel", header: (h) => (h["x-vercel-id"] ? "x-vercel-id" : /vercel/i.test(h.server ?? "") ? `server: ${h.server}` : null), dns: /vercel-dns\.com$|vercel\.app$/i },
  { name: "Netlify", header: (h) => (h["x-nf-request-id"] ? "x-nf-request-id" : /netlify/i.test(h.server ?? "") ? `server: ${h.server}` : null), dns: /netlify(dns)?\.(com|app)$/i },
  { name: "Azure Front Door / CDN", header: (h) => (h["x-azure-ref"] ? "x-azure-ref" : h["x-msedge-ref"] ? "x-msedge-ref" : null), dns: /azurefd\.net$|azureedge\.net$|trafficmanager\.net$/i },
  { name: "Google Cloud CDN / Front End", header: (h) => (/^(gws|gse|ESF)$/i.test(h.server ?? "") || /google/i.test(h.via ?? "") ? `server/via: ${h.server ?? h.via}` : null), dns: /ghs\.googlehosted\.com$|googleusercontent\.com$/i },
  { name: "Sucuri", header: (h) => (h["x-sucuri-id"] ? "x-sucuri-id" : null), dns: /sucuri\.net$/i },
  { name: "Imperva / Incapsula", header: (h) => (h["x-iinfo"] ? "x-iinfo" : /incapsula|imperva/i.test(h["x-cdn"] ?? "") ? `x-cdn: ${h["x-cdn"]}` : null), dns: /incapdns\.net$/i },
  { name: "BunnyCDN", header: (h) => (/bunnycdn/i.test(h.server ?? "") ? `server: ${h.server}` : h["cdn-pullzone"] ? "cdn-pullzone" : null), dns: /b-cdn\.net$/i },
  { name: "StackPath / Highwinds", header: (h) => (h["x-hw"] ? "x-hw" : null), dns: /stackpathdns\.com$|hwcdn\.net$/i },
  { name: "Shopify", header: (h) => (h["x-shopid"] || h["x-shopify-stage"] ? "x-shopid / x-shopify-stage" : null), dns: /myshopify\.com$|shops\.myshopify\.com$/i },
  { name: "GitHub Pages", header: (h) => (/github\.com/i.test(h.server ?? "") ? `server: ${h.server}` : null), dns: /github\.io$/i },
  { name: "Wix", header: (h) => (h["x-wix-request-id"] ? "x-wix-request-id" : null), dns: /wixdns\.net$|wix\.com$/i },
  { name: "Squarespace", header: (h) => (/squarespace/i.test(h.server ?? "") ? `server: ${h.server}` : null), dns: /squarespace\.com$/i },
];

const MAIL: Array<[RegExp, string]> = [
  [/aspmx\.l\.google\.com$|googlemail\.com$|google\.com$/i, "Google Workspace"],
  [/mail\.protection\.outlook\.com$|outlook\.com$/i, "Microsoft 365"],
  [/zoho\.(com|eu|in)$/i, "Zoho Mail"],
  [/protonmail\.ch$|proton\.me$/i, "Proton Mail"],
  [/mimecast\.com$/i, "Mimecast"],
  [/pphosted\.com$|ppe-hosted\.com$/i, "Proofpoint"],
  [/messagingengine\.com$/i, "Fastmail"],
  [/secureserver\.net$/i, "GoDaddy"],
  [/privateemail\.com$|registrar-servers\.com$/i, "Namecheap"],
  [/hostinger\.(com|io)$/i, "Hostinger"],
  [/amazonses\.com$|awsapps\.com$/i, "Amazon SES / WorkMail"],
  [/yandex\.(net|ru)$/i, "Yandex"],
  [/qq\.com$|exmail\.qq\.com$/i, "Tencent Exmail"],
  [/aliyun\.com$|mxhichina\.com$/i, "Alibaba Mail"],
  [/larksuite\.com$|feishu\.cn$/i, "Lark"],
  [/siteground\.(asia|net|com|eu|us)$/i, "SiteGround"],
  [/hostgator\.com$|websitewelcome\.com$/i, "HostGator"],
  [/bluehost\.com$/i, "Bluehost"],
  [/emailsrvr\.com$/i, "Rackspace"],
  [/mailgun\.org$/i, "Mailgun"],
  [/sendgrid\.net$/i, "SendGrid"],
];

const VERIFY: Array<[RegExp, string]> = [
  [/^google-site-verification=/i, "Google Search Console"], [/^MS=/i, "Microsoft 365"], [/^facebook-domain-verification=/i, "Facebook / Meta"],
  [/^apple-domain-verification=/i, "Apple"], [/^atlassian-domain-verification=/i, "Atlassian"], [/^docusign=/i, "DocuSign"],
  [/^zoho-verification=/i, "Zoho"], [/^hubspot/i, "HubSpot"], [/^stripe-verification=/i, "Stripe"], [/^adobe-idp-site-verification=/i, "Adobe"],
  [/^globalsign-domain-verification=/i, "GlobalSign"], [/^_?github-/i, "GitHub"], [/^openai-domain-verification=/i, "OpenAI"],
  [/^shopify-verification/i, "Shopify"], [/^mailru-verification/i, "Mail.ru"], [/^yandex-verification/i, "Yandex"],
  [/^canva-site-verification=/i, "Canva"], [/^miro-verification=/i, "Miro"], [/^slack-domain-verification=/i, "Slack"],
  [/^tiktok-developers-site-verification=/i, "TikTok"], [/^brevo-code:/i, "Brevo"], [/^mailchimp/i, "Mailchimp"],
];

const TECH: Array<[(body: string, h: Record<string, string>) => boolean, string]> = [
  [(b) => /wp-content\/|wp-includes\//i.test(b), "WordPress"],
  [(b) => /woocommerce/i.test(b), "WooCommerce"],
  [(b) => /elementor/i.test(b), "Elementor"],
  [(b, h) => /__NEXT_DATA__|\/_next\/static\//.test(b) || !!h["x-nextjs-cache"] || /next\.js/i.test(h["x-powered-by"] ?? ""), "Next.js"],
  [(b) => /__NUXT__|\/_nuxt\//.test(b), "Nuxt"],
  [(b) => /cdn\.shopify\.com/i.test(b), "Shopify"],
  [(b) => /static\.wixstatic\.com/i.test(b), "Wix"],
  [(b) => /static1\.squarespace\.com/i.test(b), "Squarespace"],
  [(b) => /webflow\.(com|io)/i.test(b) && /data-wf-site/i.test(b), "Webflow"],
  [(b) => /Drupal\.settings|\/sites\/default\/files\//i.test(b), "Drupal"],
  [(b) => /\/media\/jui\/|Joomla!/i.test(b), "Joomla"],
  [(b, h) => /laravel_session/i.test(h["set-cookie"] ?? ""), "Laravel"],
  [(b, h) => /PHPSESSID/i.test(h["set-cookie"] ?? "") || /php/i.test(h["x-powered-by"] ?? ""), "PHP"],
  [(b, h) => /express/i.test(h["x-powered-by"] ?? ""), "Express"],
  [(b, h) => /asp\.net/i.test(h["x-powered-by"] ?? "") || !!h["x-aspnet-version"], "ASP.NET"],
  [(b) => /googletagmanager\.com\/gtm\.js/i.test(b), "Google Tag Manager"],
  [(b) => /google-analytics\.com|gtag\/js/i.test(b), "Google Analytics"],
  [(b) => /connect\.facebook\.net/i.test(b), "Meta Pixel"],
  [(b) => /js\.hs-scripts\.com|hs-analytics/i.test(b), "HubSpot"],
  [(b) => /recaptcha/i.test(b), "reCAPTCHA"],
  [(b) => /challenges\.cloudflare\.com\/turnstile/i.test(b), "Cloudflare Turnstile"],
  [(b) => /jquery/i.test(b), "jQuery"],
];

// ---------------------------------------------------------------- steps

async function dnsStep(host: string, apex: string, errors: Record<string, string>) {
  const r = resolver();
  const q = async <T>(label: string, fn: () => Promise<T>, empty: T): Promise<T> => {
    try { return await timeout(fn(), 8000, label); }
    catch (e: any) { if (!["ENODATA", "ENOTFOUND", "ESERVFAIL"].includes(e?.code)) errors[`dns_${label}`] = e?.code ?? e?.message; return empty; }
  };
  const [a, aaaa, cname, ns, mx, txt, caa, soa, dmarc] = await Promise.all([
    q("a", () => r.resolve4(host), [] as string[]),
    q("aaaa", () => r.resolve6(host), [] as string[]),
    q("cname", () => r.resolveCname(host), [] as string[]),
    q("ns", () => r.resolveNs(apex), [] as string[]),
    q("mx", () => r.resolveMx(apex), [] as { exchange: string; priority: number }[]),
    q("txt", () => r.resolveTxt(apex).then((x) => x.map((c) => c.join(""))), [] as string[]),
    q("caa", () => r.resolveCaa(apex).then((x) => x.map((c: any) => `${c.critical ? 128 : 0} ${Object.keys(c).find((k) => k !== "critical")} "${Object.values(c).find((v) => typeof v === "string")}"`)), [] as string[]),
    q("soa", () => r.resolveSoa(apex) as Promise<any>, undefined as any),
    q("dmarc", () => r.resolveTxt(`_dmarc.${apex}`).then((x) => x.map((c) => c.join("")).find((t) => /^v=DMARC1/i.test(t))), undefined as string | undefined),
  ]);
  // follow the CNAME chain a couple of hops (CDN hostnames usually sit there)
  const chain = [...cname];
  for (let i = 0; i < 4 && chain.length; i++) {
    const next = await q("cname2", () => r.resolveCname(chain[chain.length - 1]), [] as string[]);
    if (!next.length || chain.includes(next[0])) break;
    chain.push(next[0]);
  }
  return { a, aaaa, cname: chain, ns: ns.map((n) => n.toLowerCase()).sort(), mx: mx.sort((x, y) => x.priority - y.priority), txt, caa, soa, dmarc };
}

/** Team Cymru IP-to-ASN over DNS: TXT <reversed-ip>.origin.asn.cymru.com, then AS<n>.asn.cymru.com for the org name. */
async function asnStep(ips: string[]): Promise<Ip[]> {
  const r = resolver();
  return Promise.all(
    ips.slice(0, 4).map(async (ip) => {
      const out: Ip = { ip };
      try {
        const rev = ip.split(".").reverse().join(".");
        const t = (await timeout(r.resolveTxt(`${rev}.origin.asn.cymru.com`), 6000, "cymru"))[0]?.join("") ?? "";
        const [asn, prefix, country, registry] = t.split("|").map((s) => s.trim());
        Object.assign(out, { asn: asn?.split(" ")[0], prefix, country, registry });
        if (out.asn) {
          const o = (await timeout(r.resolveTxt(`AS${out.asn}.asn.cymru.com`), 6000, "cymru-as"))[0]?.join("") ?? "";
          out.asOrg = o.split("|").pop()?.trim();
        }
      } catch { /* leave partial */ }
      return out;
    }),
  );
}

async function httpStep(url: string) {
  const redirects: string[] = [];
  let cur = url, res: Response | null = null;
  const t0 = Date.now();
  for (let i = 0; i < 6; i++) {
    res = await fetch(cur, { redirect: "manual", headers: { "user-agent": UA, accept: "text/html,*/*" }, signal: AbortSignal.timeout(12_000) });
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) { redirects.push(`${res.status} ${cur}`); cur = new URL(loc, cur).toString(); await res.body?.cancel(); continue; }
    break;
  }
  const headers: Record<string, string> = {};
  res!.headers.forEach((v, k) => (headers[k] = v.length > 300 ? v.slice(0, 300) + "…" : v));
  // read at most ~300 KB of the body for tech hints
  let body = "";
  const reader = res!.body?.getReader();
  if (reader) {
    const dec = new TextDecoder();
    while (body.length < 300_000) { const { done, value } = await reader.read(); if (done) break; body += dec.decode(value, { stream: true }); }
    await reader.cancel().catch(() => {});
  }
  const gen = body.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)/i)?.[1];
  return { status: res!.status, finalUrl: cur, redirects, headers, body, generator: gen, timingMs: Date.now() - t0 };
}

function tlsStep(host: string, lookup?: typeof guardedLookup): Promise<SiteIntelData["tls"]> {
  return new Promise((resolve) => {
    const s = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: 8000, ...(lookup ? { lookup: lookup as any } : {}) }, () => {
      const c = s.getPeerCertificate();
      const to = c.valid_to ? new Date(c.valid_to) : undefined;
      resolve({
        subject: c.subject?.CN as string | undefined,
        issuer: [c.issuer?.O, c.issuer?.CN].filter(Boolean).join(" · "),
        validFrom: c.valid_from ? new Date(c.valid_from).toISOString() : undefined,
        validTo: to?.toISOString(),
        daysLeft: to ? Math.floor((to.getTime() - Date.now()) / 86_400_000) : undefined,
        sans: (c.subjectaltname ?? "").split(",").map((x) => x.trim().replace(/^DNS:/, "")).filter(Boolean).slice(0, 40),
        protocol: s.getProtocol() ?? undefined,
      });
      s.end();
    });
    s.on("error", () => resolve(undefined));
    s.on("timeout", () => { s.destroy(); resolve(undefined); });
  });
}

async function rdapDomain(apex: string): Promise<SiteIntelData["domain"]> {
  const res = await fetch(`https://rdap.org/domain/${apex}`, { headers: { accept: "application/rdap+json", "user-agent": UA }, signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`RDAP ${res.status}`);
  const j: any = await res.json();
  const ev = (a: string) => j.events?.find((e: any) => e.eventAction === a)?.eventDate;
  const vcardName = (e: any) => e?.vcardArray?.[1]?.find((v: any) => v[0] === "fn")?.[3];
  const registrar = j.entities?.find((e: any) => e.roles?.includes("registrar"));
  return {
    registrar: vcardName(registrar) ?? registrar?.handle,
    created: ev("registration"), expires: ev("expiration"), updated: ev("last changed"),
    status: j.status, nameservers: j.nameservers?.map((n: any) => String(n.ldhName).toLowerCase()),
    source: res.url,
  };
}

// ---------------------------------------------------------------- main

export async function gatherIntel(url: string, opts: { publicOnly?: boolean } = {}): Promise<SiteIntelData> {
  if (opts.publicOnly) await assertPublicTarget(url);
  const u = new URL(url);
  const host = u.hostname, apex = apexOf(host);
  const errors: Record<string, string> = {};

  const [dns, http, tlsInfo, domain] = await Promise.all([
    dnsStep(host, apex, errors),
    (opts.publicOnly ? httpStepSafe(url) : httpStep(url)).catch((e) => { errors.http = e.message; return null; }),
    u.protocol === "https:" ? tlsStep(host, opts.publicOnly ? guardedLookup : undefined) : Promise.resolve(undefined),
    rdapDomain(apex).catch((e) => { errors.rdap = `${e.message} (some country domains, e.g. .hk, have no public RDAP)`; return undefined; }),
  ]);
  const ips = await asnStep(dns.a).catch(() => dns.a.map((ip): Ip => ({ ip })));

  // CDN detection: headers, CNAME chain, nameservers, ASN
  const h = http?.headers ?? {};
  const cdn: SiteIntelData["cdn"] = [];
  for (const c of CDNS) {
    const ev: string[] = [];
    const hv = c.header?.(h); if (hv) ev.push(`header ${hv}`);
    const cn = dns.cname.find((x) => c.dns?.test(x)); if (cn) ev.push(`CNAME ${cn}`);
    if (c.name === "Cloudflare" && dns.ns.some((n) => c.dns?.test(n))) ev.push(`NS ${dns.ns.join(", ")}`);
    const asHit = ips.find((i) => i.asn && c.asn?.includes(i.asn)); if (asHit) ev.push(`IP ${asHit.ip} in AS${asHit.asn}`);
    if (ev.length) cdn.push({ name: c.name, evidence: ev });
  }

  // Hosting guess: the network owning the IP; if a CDN fronts the site, the origin host is hidden.
  const org = ips.find((i) => i.asOrg)?.asOrg;
  const hosting = org
    ? { name: org.replace(/,\s*[A-Z]{2}$/, ""), note: cdn.length ? `IP belongs to ${cdn[0].name}; the real origin server is hidden behind it` : undefined }
    : undefined;

  const spf = dns.txt.find((t) => /^v=spf1/i.test(t));
  const mailProvider = dns.mx.map((m) => MAIL.find(([re]) => re.test(m.exchange.toLowerCase()))?.[1]).find(Boolean)
    ?? (dns.mx.length ? `Self-hosted / other (${dns.mx[0].exchange})` : undefined);
  const verifications = [...new Set(dns.txt.map((t) => VERIFY.find(([re]) => re.test(t))?.[1]).filter(Boolean) as string[])];

  const tech = new Set<string>();
  if (http) for (const [test, name] of TECH) if (test(http.body, h)) tech.add(name);
  if (http?.generator) tech.add(http.generator);

  const security = {
    "HTTPS redirect": !!http && http.finalUrl.startsWith("https://"),
    "HSTS": !!h["strict-transport-security"],
    "Content-Security-Policy": !!h["content-security-policy"],
    "X-Frame-Options": !!h["x-frame-options"] || /frame-ancestors/i.test(h["content-security-policy"] ?? ""),
    "X-Content-Type-Options": !!h["x-content-type-options"],
    "Referrer-Policy": !!h["referrer-policy"],
    "Server version hidden": !/\d/.test(h.server ?? "") && !h["x-powered-by"],
    "SPF": !!spf,
    "DMARC": !!dns.dmarc,
    "CAA": dns.caa.length > 0,
  };

  const KEEP = ["server", "x-powered-by", "via", "cf-ray", "cf-cache-status", "x-cache", "x-served-by", "x-amz-cf-pop", "age", "cache-control",
    "content-type", "strict-transport-security", "content-security-policy", "x-frame-options", "x-content-type-options", "referrer-policy",
    "permissions-policy", "x-fastcgi-cache", "x-vercel-cache", "x-nf-request-id", "x-shopid", "alt-svc", "x-generator"];

  return {
    url, host, apex, dns, ips, cdn, hosting,
    email: { provider: mailProvider, spf, dmarc: dns.dmarc, dmarcPolicy: dns.dmarc?.match(/;\s*p=(\w+)/i)?.[1] },
    verifications, domain, tls: tlsInfo,
    http: http ? {
      status: http.status, finalUrl: http.finalUrl, redirects: http.redirects, server: h.server, poweredBy: h["x-powered-by"],
      headers: Object.fromEntries(Object.entries(h).filter(([k]) => KEEP.includes(k))), timingMs: http.timingMs,
    } : undefined,
    tech: [...tech], security, errors, gatheredAt: new Date().toISOString(),
  };
}

/** Gather and store intel for one monitor. */
export async function refreshIntel(db: Db, monitorId: string, url: string) {
  try {
    const data = await timeout(gatherIntel(url), 45_000, "intel");
    await db.insert(siteIntel).values({ monitorId, data, error: null, fetchedAt: new Date() })
      .onConflictDoUpdate({ target: siteIntel.monitorId, set: { data, error: null, fetchedAt: new Date() } });
    return data;
  } catch (e: any) {
    await db.insert(siteIntel).values({ monitorId, data: {}, error: e.message, fetchedAt: new Date() })
      .onConflictDoUpdate({ target: siteIntel.monitorId, set: { error: e.message, fetchedAt: new Date() } });
    throw e;
  }
}

/** Monitors whose intel is missing or older than `maxAgeHours`. */
export async function staleIntel(db: Db, maxAgeHours = 24, limit = 10) {
  return (await db.execute(sql`
    SELECT m.id, m.url FROM monitors m LEFT JOIN site_intel s ON s.monitor_id = m.id
    WHERE s.monitor_id IS NULL OR s.fetched_at < now() - make_interval(hours => ${maxAgeHours})
    ORDER BY s.fetched_at NULLS FIRST LIMIT ${limit}
  `)) as unknown as Array<{ id: string; url: string }>;
}
