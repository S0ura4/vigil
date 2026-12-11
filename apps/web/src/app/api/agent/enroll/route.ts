import { getSql } from "@vigil/db";
import { audit, hashSecret, newSecret, readBody } from "@/lib/agents";
import { hit, visitorId } from "@/lib/ratelimit";

/** Swap the one-time code for the server's own token. Works once, for 30 minutes. */
export async function POST(req: Request) {
  const lim = await hit("agent-enroll", visitorId(req.headers), [{ max: 10, seconds: 900, label: "too many tries" }]);
  if (!lim.ok) return Response.json({ error: "Too many tries. Wait a few minutes." }, { status: 429 });
  const b = await readBody(req);
  const code = typeof b?.code === "string" ? b.code : "";
  if (!/^[0-9a-f]{32}$/.test(code)) return Response.json({ error: "Invalid or expired code" }, { status: 403 });
  const token = newSecret();
  const [a] = await getSql()<Array<{ id: string; name: string }>>`
    UPDATE agents SET token_hash = ${hashSecret(token)}, enroll_hash = NULL, enroll_expires_at = NULL
    WHERE enroll_hash = ${hashSecret(code)} AND enroll_expires_at > now() RETURNING id, name`;
  if (!a) return Response.json({ error: "Invalid or expired code" }, { status: 403 });
  audit(`server connected agent=${a.id} name=${JSON.stringify(a.name)}`);
  return Response.json({ token, name: a.name });
}
