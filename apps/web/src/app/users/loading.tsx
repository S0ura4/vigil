import { Sk, SkField, SkHead, SkPage, SkSection, SkTable } from "@/components/Skeleton";

/** Users: head, account-types legend, create form (4 fields + button), users table. */
export default function Loading() {
  return (
    <SkPage label="Loading users">
      <SkHead title={90} sub={320} />
      <SkSection title={110} style={{ marginBottom: 16 }}>
        <div style={{ display: "grid", gap: 8 }}>
          {[230, 330, 120].map((w, i) => <div key={i} style={{ display: "flex", gap: 8, alignItems: "center" }}><Sk w={56} h={20} r={999} /><Sk w={w} h={11} /></div>)}
        </div>
      </SkSection>
      <SkSection title={120} style={{ marginBottom: 16 }}>
        <div className="user-form"><SkField /><SkField label={84} /><SkField /><SkField label={90} /><Sk w={86} h={34} r={999} /></div>
      </SkSection>
      <SkTable cols={[150, 110, 70, 130, 260]} rows={4} />
    </SkPage>
  );
}
