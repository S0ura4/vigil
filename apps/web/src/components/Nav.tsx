"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS: Array<{ href: string; label: string; soon?: boolean }> = [
  { href: "/", label: "Overview" },
  { href: "/incidents", label: "Incidents" },
  { href: "/upstream", label: "Upstream" },
  { href: "/security", label: "Security (CVEs)" },
  { href: "/recipients", label: "Recipients" },
];

export function Nav({ role }: { role?: string }) {
  const path = usePathname();
  const items = role === "admin" ? [...ITEMS, { href: "/users", label: "Users" }] : ITEMS;
  return (
    <nav className="nav">
      {items.map((i) => {
        const active = i.href === "/" ? path === "/" || path.startsWith("/monitors") : path.startsWith(i.href);
        return (
          <Link key={i.href} href={i.href} className={active ? "active" : ""}>
            {i.label}
            {i.soon && <span className="count">soon</span>}
          </Link>
        );
      })}
    </nav>
  );
}
