"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Refresh button for the Extras panel. With `auto`, gathers once on mount (first visit after onboarding). */
export function IntelRefresh({ id, auto = false }: { id: string; auto?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setErr(null);
    const res = await fetch(`/api/monitors/${id}/intel`, { method: "POST" });
    setBusy(false);
    if (!res.ok) setErr((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
    router.refresh();
  }

  useEffect(() => { if (auto) void run(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
      {err && <span className="err">{err}</span>}
      <button className="btn tiny" disabled={busy} onClick={run}>{busy ? "Gathering… (~10s)" : "Refresh"}</button>
    </span>
  );
}
