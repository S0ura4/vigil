import { Sk, SkChips, SkKpis, SkPage, SkSection, SkTable } from "@/components/Skeleton";

/** Monitor detail: title + host + tags, actions, 5 KPIs, latency chart | status codes, intel, checks table | incidents. */
export default function Loading() {
  return (
    <SkPage label="Loading monitor">
      <div className="head">
        <div style={{ display: "grid", gap: 10, minWidth: 0 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}><Sk w={10} h={10} r={99} /><Sk w={220} h={24} /></div>
          <Sk w={260} h={12} />
          <SkChips className="tags" widths={[60, 74, 52]} h={24} />
        </div>
        <div style={{ display: "flex", gap: 8 }}><Sk w={80} h={34} r={999} /><Sk w={80} h={34} r={999} /><Sk w={80} h={34} r={999} /></div>
      </div>
      <SkKpis n={5} sub={false} />
      <div className="split">
        <SkSection title={150}><Sk h={160} r={10} /></SkSection>
        <SkSection title={130}>
          <div className="codes">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="row"><Sk w={70} h={11} /><Sk w={`${90 - i * 16}%`} h={6} r={3} /><Sk w={30} h={11} /></div>
            ))}
          </div>
        </SkSection>
      </div>
      <SkSection title={90} style={{ marginBottom: 12 }}>
        <div className="intel-grid">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="intel-card" style={{ display: "grid", gap: 9 }}>
              <Sk w={90} h={10} />
              {Array.from({ length: 4 }, (_, j) => <div key={j} className="kv" style={{ borderBottom: 0, padding: "2px 0" }}><Sk w={70} h={11} /><Sk w={`${80 - j * 12}%`} h={11} /></div>)}
            </div>
          ))}
        </div>
      </SkSection>
      <div className="split">
        <SkTable cols={[130, 60, 70, 110]} rows={8} />
        <SkSection title={80} lines={5} />
      </div>
    </SkPage>
  );
}
