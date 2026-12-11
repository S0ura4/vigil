/** A domain without its www., so www.a.com and a.com count as the same site. */
export const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "");

/**
 * Which connected server each monitor runs on: monitor id -> server id.
 * A link made by an admin always wins. Otherwise the one server whose nginx config lists the domain.
 * A domain found on several servers is left out: it can't be known which of them is serving it.
 */
export function placeSites(
  monitors: Array<{ id: string; url: string }>,
  servers: Array<{ id: string; hosts: string[] }>,
  links: ReadonlyMap<string, string>,
): Map<string, string> {
  const onServers = new Map<string, Set<string>>();
  for (const s of servers) for (const h of s.hosts) {
    const k = bareHost(h);
    onServers.set(k, (onServers.get(k) ?? new Set()).add(s.id));
  }
  const known = new Set(servers.map((s) => s.id));
  const out = new Map<string, string>();
  for (const m of monitors) {
    const linked = links.get(m.id);
    if (linked && known.has(linked)) { out.set(m.id, linked); continue; }
    if (!URL.canParse(m.url)) continue;
    const found = onServers.get(bareHost(new URL(m.url).hostname));
    if (found?.size === 1) out.set(m.id, [...found][0]);
  }
  return out;
}
