import { Sk, SkChips, SkHead, SkKpis, SkPage } from "@/components/Skeleton";

/** Overview: head + Add button, 5 KPIs, upstream chips, filter chips, monitor cards. */
export default function Loading() {
  return (
    <SkPage label="Loading overview">
      <SkHead title={130} sub={240} right={<Sk w={140} h={34} r={999} />} />
      <SkKpis n={5} />
      <SkChips className="upstrip" widths={[170, 190, 210, 230]} h={38} />
      <SkChips widths={[56, 84, 70, 92, 104, 64, 88]} />
      <div className="grid">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="card mon">
            <div className="mon-top">
              <Sk w={8} h={8} r={99} />
              <div style={{ display: "grid", gap: 6, flex: 1 }}><Sk w="55%" h={14} /><Sk w="40%" h={10} /></div>
              <Sk w={64} h={22} r={999} />
            </div>
            <Sk h={22} r={4} />
            <div className="mon-stats">
              {[0, 1, 2].map((j) => <div key={j} style={{ display: "grid", gap: 5 }}><Sk w={38} h={9} /><Sk w={46} h={14} /></div>)}
              <Sk w={110} h={26} style={{ marginLeft: "auto" }} />
            </div>
          </div>
        ))}
      </div>
    </SkPage>
  );
}
