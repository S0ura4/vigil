import { SkeletonRows } from "@/components/CveBrowser";

/** Shown instantly while the Security page streams in (e.g. clicking it in the sidebar). */
export default function Loading() {
  return (
    <>
      <div className="head"><div><h1>Security · CVEs</h1><p style={{ fontSize: 12 }} className="dim">Loading…</p></div></div>
      <div className="sec-layout"><div style={{ minWidth: 0 }}><SkeletonRows /></div><div /></div>
    </>
  );
}
