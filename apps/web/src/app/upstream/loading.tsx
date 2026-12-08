import { Sk, SkHead, SkPage } from "@/components/Skeleton";

/** Upstream: head + provider cards (name + status pill, then component rows). */
export default function Loading() {
  return (
    <SkPage label="Loading upstream services">
      <SkHead title={220} sub={320} />
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(420px, 100%), 1fr))" }}>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="card section">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <Sk w={8} h={8} r={99} /><Sk w={150} h={14} /><Sk w={86} h={20} r={999} style={{ marginLeft: "auto" }} />
            </div>
            <div style={{ display: "grid", gap: 10 }}>
              {Array.from({ length: 4 }, (_, j) => (
                <div key={j} style={{ display: "flex", justifyContent: "space-between", gap: 10 }}><Sk w={`${55 - j * 7}%`} h={11} /><Sk w={70} h={11} /></div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </SkPage>
  );
}
