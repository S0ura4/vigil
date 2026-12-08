import { config } from "../config";

let cached: { token: string; exp: number } | null = null;

async function token(): Promise<string> {
  if (cached && Date.now() < cached.exp) return cached.token;
  const { tenantId, clientId, clientSecret } = config.graph;
  const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`graph token ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000 };
  return j.access_token;
}

export async function graphGet<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { authorization: `Bearer ${await token()}` }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`graph GET ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

/**
 * Send one message. Recipients go in BCC so they don't see each other; To is the sender mailbox.
 * Graph returns 202 with an empty body on success.
 */
export async function sendOutlook(to: string[], subject: string, html: string, highPriority = false): Promise<void> {
  const sender = config.graph.sender;
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
    method: "POST",
    headers: { authorization: `Bearer ${await token()}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        subject,
        importance: highPriority ? "high" : "normal",
        body: { contentType: "HTML", content: html },
        toRecipients: [{ emailAddress: { address: sender } }],
        bccRecipients: to.map((address) => ({ emailAddress: { address } })),
      },
      saveToSentItems: false,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status !== 202) throw new Error(`graph sendMail ${res.status}: ${(await res.text()).slice(0, 300)}`);
}
