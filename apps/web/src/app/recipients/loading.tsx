import { Sk, SkField, SkHead, SkPage, SkTable } from "@/components/Skeleton";

/** Recipients: head, add form (name / email / button), table of people. */
export default function Loading() {
  return (
    <SkPage label="Loading recipients">
      <SkHead title={140} sub={300} />
      <div className="card section recip-form" style={{ marginBottom: 12 }}>
        <SkField label={40} /><SkField label={46} /><Sk w={90} h={34} r={999} />
      </div>
      <SkTable cols={[140, 220, 60, 120]} rows={4} />
    </SkPage>
  );
}
