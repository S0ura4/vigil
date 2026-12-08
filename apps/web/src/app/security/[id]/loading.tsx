import { Sk, SkChips, SkKpis, SkPage, SkSection } from "@/components/Skeleton";

/** CVE detail: back link, mono id + badges, 5 KPIs, description/references | look-up + affected products. */
export default function Loading() {
  return (
    <SkPage label="Loading CVE">
      <div className="head">
        <div style={{ display: "grid", gap: 10 }}>
          <Sk w={110} h={11} />
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><Sk w={200} h={26} /><Sk w={70} h={22} r={999} /><Sk w={84} h={22} r={999} /></div>
          <Sk w="min(520px, 80vw)" h={14} />
        </div>
      </div>
      <SkKpis n={5} />
      <div className="split">
        <div style={{ display: "grid", gap: 12, minWidth: 0 }}>
          <SkSection title={110} lines={5} />
          <SkSection title={140} lines={4} />
        </div>
        <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
          <SkSection title={90}><SkChips className="tags" widths={[70, 64, 92, 80]} h={28} /></SkSection>
          <SkSection title={160} lines={6} />
        </div>
      </div>
    </SkPage>
  );
}
