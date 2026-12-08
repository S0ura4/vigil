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

export function Nav() {
  const path = usePathname();
  return (
    <nav className="nav">
      {ITEMS.map((i) => {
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
