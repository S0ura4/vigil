"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

/** Search-as-you-type: updates ?q= 300ms after you stop typing. A full CVE id + Enter opens it directly. */
export function CveSearch({ initial }: { initial?: string }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(initial ?? "");
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const p = new URLSearchParams(params.toString());
      if (q.trim()) p.set("q", q.trim()); else p.delete("q");
      p.delete("page");
      start(() => router.replace(`${path}${p.size ? `?${p}` : ""}`, { scroll: false }));
    }, 300);
    return () => clearTimeout(timer.current);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="search-box">
      <input
        className="input"
        value={q}
        autoFocus
        placeholder="Search: CVE id, product, vendor, CWE or words (e.g. wordpress, nginx, CWE-79, remote code)"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && /^cve-\d{4}-\d{4,}$/i.test(q.trim())) router.push(`/security/${q.trim().toUpperCase()}`);
          if (e.key === "Escape") setQ("");
        }}
      />
      {pending && <span className="search-spin">searching…</span>}
    </div>
  );
}
