import { Sk, SkChips, SkHead, SkPage, SkSection } from "@/components/Skeleton";

/** Security list: head + priority pill, tabs, search, filter chips, CVE rows | Fetch, Watchlist, legend. */
export default function Loading() {
  return (
    <SkPage label="Loading CVEs">
      <SkHead title={190} sub={420} right={<Sk w={230} h={32} r={999} />} />
      <div className="sec-layout">
        <div style={{ minWidth: 0 }}>
          <div className="tabs" style={{ paddingBottom: 10 }}>
            {[88, 104, 90, 76].map((w, i) => <Sk key={i} w={w} h={22} r={8} />)}
          </div>
          <Sk h={40} r={12} />
          <SkChips widths={[58, 48, 66, 44, 72, 76, 0, 64, 52, 52]} h={28} />
          <Sk w={260} h={11} style={{ margin: "4px 2px 10px" }} />
          <div className="cve-list">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="card cve-row">
                <div className="cve-score" style={{ gap: 6 }}><Sk w={34} h={20} /><Sk w={40} h={9} /></div>
                <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
                  <div className="cve-top"><Sk w={140} h={14} /><Sk w={58} h={18} r={999} /><Sk w={64} h={18} r={999} /><Sk w={150} h={11} style={{ marginLeft: "auto" }} /></div>
                  <Sk w="96%" h={12} /><Sk w={`${70 - (i % 3) * 12}%`} h={12} />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
          <SkSection title={100}><Sk h={74} r={12} /><div style={{ display: "flex", gap: 10, marginTop: 10, alignItems: "center" }}><Sk w={104} h={34} r={999} /><Sk w="50%" h={10} /></div></SkSection>
          <SkSection title={150}>
            <SkChips className="tags" widths={[96, 104, 84, 118, 72, 90, 66, 92, 80, 102, 74, 110]} h={30} />
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}><Sk h={32} r={12} /><Sk w={64} h={32} r={999} /></div>
          </SkSection>
          <SkSection title={60} lines={3} />
        </div>
      </div>
    </SkPage>
  );
}
