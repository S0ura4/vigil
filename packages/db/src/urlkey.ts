/**
 * Identity of a monitored site, for duplicate detection. Two URLs are the same site when they match after:
 * ignoring http vs https, a leading "www.", host case, default ports and trailing slashes.
 * Subdomains, non-default ports (:8443), paths and query strings still make a different site.
 *   https://www.Example.com/  ==  http://example.com   !=  https://admin.example.com  !=  https://example.com:8443
 */
export function urlKey(raw: string): string | null {
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const port = u.port && !((u.protocol === "https:" && u.port === "443") || (u.protocol === "http:" && u.port === "80")) ? `:${u.port}` : "";
    return `${host}${port}${u.pathname.replace(/\/+$/, "")}${u.search}`;
  } catch {
    return null;
  }
}
