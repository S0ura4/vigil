"use client";
import { useRouter } from "next/navigation";

/** Overview layout. Kept in a cookie so the page comes back the way you left it, already in the first render. */
export function ViewSwitch({ view }: { view: "all" | "servers" }) {
  const router = useRouter();
  const pick = (v: string) => { document.cookie = `vigil_view=${v}; path=/; max-age=31536000; samesite=lax`; router.refresh(); };
  return (
    <div className="seg small view-switch" role="group" aria-label="Layout">
      {([["all", "All sites"], ["servers", "By server"]] as const).map(([v, label]) => (
        <button key={v} type="button" className={`seg-btn${view === v ? " on" : ""}`} aria-pressed={view === v} onClick={() => pick(v)}>{label}</button>
      ))}
    </div>
  );
}
