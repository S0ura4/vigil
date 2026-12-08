"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function MonitorActions({ id, paused, canDelete = true, unlinkOnly = false }: { id: string; paused: boolean; canDelete?: boolean; unlinkOnly?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  async function call(method: "PATCH" | "DELETE", body?: object) {
    setBusy(true);
    await fetch(`/api/monitors/${id}`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    setBusy(false);
    if (method === "DELETE") router.push("/");
    else router.refresh();
  }

  return (
    <div style={{ display: "flex", gap: 8 }}>
      <button className="btn" disabled={busy} onClick={() => call("PATCH", { paused: !paused })}>{paused ? "Resume" : "Pause"}</button>
      {canDelete && (confirm ? (
        <button className="btn danger" disabled={busy} onClick={() => call("DELETE")}>{unlinkOnly ? "Confirm remove" : "Confirm delete"}</button>
      ) : (
        <button className="btn danger" onClick={() => setConfirm(true)} title={unlinkOnly ? "Stops it showing for you; other owners keep it" : undefined}>{unlinkOnly ? "Remove from my sites" : "Delete"}</button>
      ))}
    </div>
  );
}
