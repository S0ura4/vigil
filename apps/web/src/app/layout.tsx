import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Nav } from "@/components/Nav";
import { H_ACTOR, H_NAME, H_ROLE } from "@/lib/auth";
import { ImpersonationBar } from "@/components/ImpersonationBar";
import { GlassBackdrop, LiquidGlass } from "@/components/LiquidGlass";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vigil",
  description: "Uptime, upstream and CVE watch",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#12151b", colorScheme: "dark", viewportFit: "cover" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const h = await headers();
  const role = h.get(H_ROLE) ?? "";
  const username = h.get(H_NAME) ?? "";
  const actor = h.get(H_ACTOR);
  return (
    <html lang="en" style={{ backgroundColor: "#12151b", colorScheme: "dark" }}>
      <body style={{ color: "#d9dee6" }}>
        <GlassBackdrop />
        <div className="shell">
          <LiquidGlass as="aside" className="side" radius={22}>
            <div className="brand">
              <span className="brand-mark" aria-hidden />
              Vigil
            </div>
            <Nav role={role} />
            <div className="side-foot">
              {username && (
                <a href="/account" className="whoami" title="Your account">
                  <span className="whoami-name">{username}</span> <span className={`pill role-${role}`}>{role}</span>
                </a>
              )}
              <form method="post" action="/api/auth/logout"><button className="logout" type="submit">Sign out</button></form>
              v0.4 · self-hosted
            </div>
          </LiquidGlass>
          <main className="main">
            {actor && <ImpersonationBar actor={actor} username={username} role={role} />}
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
