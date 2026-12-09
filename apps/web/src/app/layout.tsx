import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Nav } from "@/components/Nav";
import { H_ACTOR, H_NAME, H_ROLE } from "@/lib/auth";
import { ImpersonationBar } from "@/components/ImpersonationBar";
import { GlassBackdrop, LiquidGlass } from "@/components/LiquidGlass";
import { IconLogout } from "@/components/Icons";
import { MeMenu } from "@/components/MeMenu";
import { Notifier } from "@/components/Notifier";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vigil",
  description: "Uptime, upstream and CVE watch",
  icons: { icon: "/brand/vigil.svg" },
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
          <div className="side-slot">
          <LiquidGlass as="aside" className="side" radius={22}>
            <a href="/" className="brand" aria-label="Vigil home">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/vigil.svg" className="brand-logo" width={26} height={26} alt="" aria-hidden />
              <span className="nav-label">Vigil</span>
            </a>
            <Nav role={role} />
            <div className="side-foot">
              {username && <div id="notif-slot" className="notif-slot" />}
              {username && (
                <a href="/account" className="whoami" data-tip="Your account" aria-label={`Your account (${username})`}>
                  <span className="avatar" aria-hidden>{username.slice(0, 1).toUpperCase()}</span>
                  <span className="nav-label whoami-text"><span className="whoami-name">{username}</span><span className={`pill role-${role}`}>{role}</span></span>
                </a>
              )}
              <form method="post" action="/api/auth/logout">
                <button className="logout" type="submit" data-tip="Sign out" aria-label="Sign out">
                  <IconLogout className="nav-icon" /><span className="nav-label">Sign out</span>
                </button>
              </form>
              {username && <MeMenu username={username} role={role} />}
              <span className="nav-label side-ver">v0.21 · self-hosted</span>
            </div>
          </LiquidGlass>
          </div>
          <main className="main">
            {actor && <ImpersonationBar actor={actor} username={username} role={role} />}
            {children}
            {username && <Notifier />}
          </main>
        </div>
      </body>
    </html>
  );
}
