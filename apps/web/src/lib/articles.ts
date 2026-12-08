/*
 * Blog articles. Body format: blocks separated by blank lines.
 *   "## Heading", lines starting "- " form a list, anything else is a paragraph.
 *   Inline: `code` and **bold**.
 */
export type Article = { slug: string; title: string; excerpt: string; date: string; minutes: number; tag: string; image: string; body: string };

export const ARTICLES: Article[] = [
  {
    slug: "cloudflare-52x-errors-explained",
    title: "What Cloudflare's 52x errors actually mean",
    excerpt: "A 521 and a 524 look alike in a status column, but they point at very different problems. Here's how to read them, and whose problem each one is.",
    date: "2026-12-08", minutes: 5, tag: "Infrastructure", image: "cs-infra",
    body: `When a site sits behind Cloudflare, visitors never talk to your server directly. They talk to Cloudflare's edge, and the edge talks to your **origin**. The 52x family is Cloudflare telling you which part of that second conversation went wrong. That's why Vigil files them under their own category, "Cloudflare 52x", instead of lumping them in with ordinary 5xx errors.

## The short version

- **520 Unknown error**: the origin answered, but with something Cloudflare couldn't use: an empty reply, a reset connection, or oversized headers.
- **521 Web server is down**: Cloudflare reached your server's address, but nothing accepted the connection. The web server is stopped, or a firewall is refusing Cloudflare.
- **522 Connection timed out**: the TCP connection to the origin never completed. Usually an overloaded server, a firewall silently dropping packets, or the wrong IP address in DNS.
- **523 Origin is unreachable**: Cloudflare couldn't find a route to the origin at all. Check the origin IP in your DNS records.
- **524 A timeout occurred**: the connection worked, but your application took longer than 100 seconds to send a response. Slow queries and stuck workers live here.
- **525 SSL handshake failed** and **526 Invalid SSL certificate**: Cloudflare is set to talk to your origin over HTTPS, and the origin's certificate is missing, expired or doesn't match.

## Whose problem is it?

Almost always yours, not Cloudflare's. A 52x means the edge is working well enough to tell you the origin isn't. When Cloudflare itself is having a bad day you'll usually see it on their status page first, which is why Vigil shows Cloudflare's status right next to your own sites.

## A quick checklist

- 521: is the web server process running? Does the firewall allow Cloudflare's IP ranges on ports 80 and 443?
- 522 and 523: does the A record point at the right server? Is the server reachable at all?
- 524: what was the application doing for 100 seconds? Check slow-query logs and worker timeouts.
- 525 and 526: renew the origin certificate, or install a Cloudflare origin certificate.

In Vigil, the alert email for a 52x spells this out in plain English and includes the \`cf-ray\` ID, which is exactly what Cloudflare support asks for if you need to open a ticket.`,
  },
  {
    slug: "monitoring-staging-without-the-noise",
    title: "Monitoring staging without waking anyone up",
    excerpt: "Staging breaks all the time, and it should. The trick is watching it without training everyone to ignore alerts.",
    date: "2026-12-08", minutes: 4, tag: "Practice", image: "cs-uat",
    body: `Staging and UAT environments break constantly. That's their job: they're where half-finished work lands. But "it's only staging" is how a broken UAT goes unnoticed for a week, right before the client review.

The answer isn't to stop monitoring staging. It's to make sure the right people hear about it, and nobody else.

## Tag every site

Give every site one of two tags: \`prod\` or \`uat\`. Add a second tag for who it belongs to, such as \`client\` or your company name. Two or three tags is enough; past that, tags stop helping anyone find anything. In Vigil the Overview filters by tag in one click, and search covers names, domains and tags.

## Send staging alerts to the people who deploy to staging

Your CEO does not need to know that the UAT checkout page returned a 502 at 4 p.m. The developer who pushed at 3:58 p.m. does. In Vigil every site has an **Alerts & sharing** section with a switch for each person on the alert list. Switching someone off affects that site only, so they still hear about production.

## Keep checking, even when nobody is listening

A site with every recipient switched off still gets checked every 30 seconds and still keeps its history. When someone asks "how long has UAT been flaky?", the answer is on the site's page: uptime for 24 hours, 7, 30 and 90 days, plus every incident with its duration.

## Pause, don't delete

If a staging site is down on purpose (a migration, a rebuild), pause it. Pausing stops the checks and the alerts but keeps the history and settings. Deleting throws away the record you'll want later.`,
  },
  {
    slug: "how-vigil-keeps-90-days-of-history",
    title: "How Vigil keeps 90 days of history in a few kilobytes",
    excerpt: "Checking 30 sites every 30 seconds is 86,400 rows a day. Here's how we keep the trends without keeping the rows.",
    date: "2026-12-08", minutes: 6, tag: "Engineering", image: "history",
    body: `Uptime monitoring generates a surprising amount of data. Thirty sites checked every 30 seconds is 2,880 checks per site per day, or 86,400 rows a day in total. Keep that for three months and you have almost eight million rows, nearly all of them saying "200 OK, 300 ms".

Vigil keeps the detail while it's useful and the trends for as long as they're useful.

## Raw checks: 48 hours

Every individual check (status code, response time, error category and the failure details) is kept for 48 hours. That covers "what exactly happened last night?", which is the question raw data is good for.

## Daily snapshots: 90 days

Once an hour, Vigil rolls each site's checks up into one row per site per day:

- total checks, successful checks and slow checks
- median (p50), p95, average and maximum response time
- a count of each status code and each error category
- the distinct errors seen that day, with how often each happened
- the first and last check of the day

One row per site per day is about 2,700 rows for 30 sites over 90 days. That's enough for 7, 30 and 90-day uptime, latency trends, and "which day did this start?".

## Making the rollup safe to repeat

The rollup runs every hour and again shortly after every restart, so it must be safe to run twice. Each day's row is upserted with one rule: a new snapshot only replaces the stored one if it covers at least as many checks. Once raw rows older than 48 hours are deleted, a later run can't overwrite a complete day with a partial one.

## Deleting is a feature

After 90 days the snapshots go too, and so does the email delivery log. Monitoring data has a short half-life. Nobody needs response times from last spring, and a database that doesn't grow forever never needs an emergency clean-up at 2 a.m.`,
  },
];

export const articleBySlug = (slug: string) => ARTICLES.find((a) => a.slug === slug);
export const fmtArticleDate = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
