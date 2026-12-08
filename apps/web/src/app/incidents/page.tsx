import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { currentUser } from "@/lib/auth";
import { monitorScope } from "@/lib/access";
import { incidents, monitors } from "@vigil/db";
import { db } from "@/lib/db";
import { categoryLabel, duration } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function IncidentsPage() {
  const me = await currentUser(await headers());
  if (!me) return null;
  const rows = await db()
    .select({ i: incidents, name: monitors.name, mid: monitors.id })
    .from(incidents)
    .innerJoin(monitors, eq(monitors.id, incidents.monitorId))
    .where(monitorScope(me))
    .orderBy(desc(incidents.startedAt))
    .limit(200);

  return (
    <>
      <div className="head"><div><h1>Incidents</h1><p>Every DOWN → RECOVERED cycle, newest first.</p></div></div>
      <div className="card">
        <table className="table">
          <thead><tr><th></th><th>Monitor</th><th>Cause</th><th>Started</th><th>Duration</th></tr></thead>
          <tbody>
            {rows.map(({ i, name, mid }) => (
              <tr key={i.id}>
                <td style={{ width: 24 }}><span className={`dot ${i.endedAt ? "unknown" : "down"}`} /></td>
                <td><Link href={`/monitors/${mid}`}><b>{name}</b></Link></td>
                <td>{categoryLabel(i.category)} {i.statusCode ? <span className="mono">({i.statusCode})</span> : null}</td>
                <td className="mono" style={{ color: "var(--text-2)" }}>{new Date(i.startedAt).toLocaleString("en-GB")}</td>
                <td className="mono">{i.endedAt ? duration(i.startedAt, i.endedAt) : <span style={{ color: "var(--bad)" }}>ongoing · {duration(i.startedAt)}</span>}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="empty">No incidents. Quiet is good.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
