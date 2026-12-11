# Vigil

Self-hosted uptime monitor. Polls your domains every 30s, sorts failures into categories, watches Cloudflare / Google / Microsoft 365 status, and alerts via Outlook (Microsoft Graph) with Telegram as fallback.

```
apps/web       Next.js 16 dashboard + API          (port 3000)
apps/worker    scheduler, checker, alerting, upstream poller
packages/db    Drizzle schema, migrations, seed
```

## Run locally (Windows / PowerShell)

```powershell
cd D:\vigil
copy .env.example .env          # fill in values
npm install
docker run -d --name vigil-db -e POSTGRES_USER=vigil -e POSTGRES_PASSWORD=change-me -e POSTGRES_DB=vigil -p 5432:5432 postgres:16-alpine
npm run db:migrate
npm run dev:worker              # terminal 1
npm run dev:web                 # terminal 2 -> http://localhost:3000 (basic auth: ADMIN_USER / ADMIN_PASS)
npm test                        # classifier, state machine, upstream parsers
```

## Deploy (server)

From Windows, using the `openvpn` alias in your `~/.ssh/config`:

```powershell
powershell -ExecutionPolicy Bypass -File D:\vigil\deploy\deploy.ps1
```

This packs the repo (without node_modules/.env), uploads it to `~/vigil` and runs `deploy/server-setup.sh`, which:

- creates `.env` with random DB/admin passwords (kept on later deploys)
- picks a free `127.0.0.1` port in 3100–3199 for web; Postgres is never published
- picks a `10.231–250.0.0/24` docker subnet that doesn't overlap OpenVPN routes or other docker networks
- if 80/443 are free or already Nginx: installs/uses Nginx, self-signed origin cert, vhost for the domain
- if 80/443 are taken by something else (e.g. OpenVPN Access Server): stops and tells you to use Cloudflare Tunnel (`CF_TUNNEL_TOKEN`)
- builds, starts, verifies, prints the login

Re-run the same command for every update.

Host it **off** the infrastructure it monitors, and set `HEARTBEAT_URL` (healthchecks.io) so you hear about it if Vigil itself dies.

## Outlook setup (Microsoft Graph, app-only)

1. Entra ID → App registrations → New registration (single tenant).
2. Certificates & secrets → new client secret → `GRAPH_CLIENT_SECRET`.
3. API permissions → Microsoft Graph → **Application** → `Mail.Send` → Grant admin consent.
   Optional: `ServiceHealth.Read.All` + `M365_SERVICE_HEALTH=true` for the Microsoft 365 upstream card.
4. Restrict the app to the alerts mailbox only (Exchange Online PowerShell):
   ```powershell
   New-ApplicationAccessPolicy -AppId <GRAPH_CLIENT_ID> -PolicyScopeGroupId alerts@milologic.com -AccessRight RestrictAccess -Description "Vigil send-only"
   ```
5. Set `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_SENDER`.

Alerts go To the sender mailbox, with all recipients in BCC. Subjects start with `[DOWN]`, `[RECOVERED]`, `[STILL DOWN]` or `[UPSTREAM …]`, so you can build Outlook rules on them.

## Server checkups

Shows a site's logs, containers, memory and disk from inside its server (admins only).

1. **Servers** page: name the server, copy the command, run it there. It installs `vigil-agent` (one Python file, systemd service).
2. Press **Link** next to each site you want. Its page then has a **Server** section with a verdict, the problems found in the logs, and **Run checkup**.

A checkup also runs every 5 minutes (only the latest is kept) and once whenever a site goes down (kept 30 days).

The agent makes outgoing HTTPS calls only, reads only, and hides passwords, tokens and cookies before sending. Vigil can only name a site, never a command or file, and the agent refuses sites that are not in that server's nginx config. It does not update itself: run the install command again without `--code` to update, or with `--remove` to uninstall. On the server, `vigil-agent.py check <site>` prints a report without sending it.

### Second checker

On **Servers**, press **Use as second checker** for one server in another region, then run `vigil-agent.py checker on` there (both are needed). When a site fails for Vigil, that server is asked to look too. The site is marked down only if it fails there twice in a row; if it works there, it stays "pending" and nobody is emailed. If the checker is offline or can't judge a site (it runs on that same server, or has a keyword rule), Vigil decides alone. Rules: `apps/worker/src/second.ts`.

Code: `apps/web/public/agent/`, `apps/web/src/app/api/agent/`, `packages/db/src/checkup.ts` (verdict rules). Agent tests: `python3 apps/worker/src/agent_test.py`.

## Telegram fallback

`@BotFather` → `/newbot` → token. Message the bot once, then open
`https://api.telegram.org/bot<TOKEN>/getUpdates` to get `chat.id`.
Telegram fires when Outlook fails twice, when Microsoft 365 is degraded, or for every Microsoft upstream alert.

## Alert logic

```
UP --fail--> PENDING --3 fails (~90s)--> DOWN       => incident opens, shown in the app
DOWN for 15m (ALERT_AFTER_MINUTES)                   => [DOWN] email (high importance)
DOWN --2 oks--> UP                                  => [BACK UP] with duration, only if a [DOWN] email went out
DOWN for 30m since last alert                       => [STILL DOWN] reminder
```
UP means the final response (after redirects) matched the expected codes (default `200-399`).

Categories: healthy, slow, client_error (4xx), server_error (5xx), cf_edge (520-526/530), timeout, dns, connection, tls, unexpected.

## Roadmap

- [x] v1 core: monitors, bulk add, 30s polling, state machine, incidents, Outlook + Telegram, upstream status, dashboard
- [ ] Login + TOTP (replaces basic auth), audit log
- [ ] Recipient groups + per-monitor routing UI (schema already in place)
- [ ] Categories board, SSL expiry alerts, maintenance windows, test-email button, daily canary
- [ ] Security page: CISA KEV + NVD + OSV + EPSS, watchlist, daily digest
- [ ] Synthetic upstream probes + outage correlation, second-region confirm, status pages
