import type { Metadata } from "next";
import { listServers } from "@/lib/agents";
import { AutoRefresh } from "@/components/AutoRefresh";
import { ServersAdmin } from "@/components/ServersAdmin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Servers · Vigil" };

/** Admin only (proxy.ts). */
export default async function ServersPage() {
  return (
    <>
      <AutoRefresh seconds={10} />
      <div className="head">
        <div>
          <h1>Servers</h1>
          <p>Connect a server to see each site&apos;s logs and health from the inside.</p>
        </div>
      </div>
      <ServersAdmin servers={await listServers()} />
    </>
  );
}
