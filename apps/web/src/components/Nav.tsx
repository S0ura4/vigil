"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType, SVGProps } from "react";
import { IconBell, IconIncidents, IconMail, IconOverview, IconShield, IconUpstream, IconUsers } from "./Icons";

type Item = { href: string; label: string; icon: ComponentType<SVGProps<SVGSVGElement>> };
const ITEMS: Item[] = [
  { href: "/", label: "Overview", icon: IconOverview },
  { href: "/incidents", label: "Incidents", icon: IconIncidents },
  { href: "/upstream", label: "Upstream", icon: IconUpstream },
  { href: "/security", label: "Security (CVEs)", icon: IconShield },
  { href: "/recipients", label: "Recipients", icon: IconMail },
  { href: "/alerts", label: "Alerts & email test", icon: IconBell },
];

/** Icon rail on desktop (labels appear when the sidebar opens on hover/focus); icon + label chips on phones. */
export function Nav({ role }: { role?: string }) {
  const path = usePathname();
  const items = role === "admin" ? [...ITEMS, { href: "/users", label: "Users", icon: IconUsers }] : ITEMS;
  return (
    <nav className="nav" aria-label="Main">
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? path === "/" || path.startsWith("/monitors") : path.startsWith(href);
        return (
          <Link key={href} href={href} className={active ? "active" : ""} aria-current={active ? "page" : undefined} data-tip={label}>
            <Icon className="nav-icon" />
            <span className="nav-label">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
