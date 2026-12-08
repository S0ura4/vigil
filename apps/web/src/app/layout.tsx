import type { Metadata } from "next";
import { Nav } from "@/components/Nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vigil",
  description: "Uptime, upstream and CVE watch",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <aside className="side">
            <div className="brand">
              <span className="brand-mark" aria-hidden />
              Vigil
            </div>
            <Nav />
            <div className="side-foot"><form method="post" action="/api/auth/logout"><button className="logout" type="submit">Sign out</button></form>v0.1 · self-hosted</div>
          </aside>
          <main className="main">{children}</main>
        </div>
      </body>
    </html>
  );
}
