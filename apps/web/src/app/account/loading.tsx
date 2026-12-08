import { Sk, SkField, SkHead, SkPage, SkSection } from "@/components/Skeleton";

/** Account: head, details card, change-password form. */
export default function Loading() {
  return (
    <SkPage label="Loading account">
      <SkHead title={150} sub={120} />
      <div style={{ display: "grid", gap: 16, maxWidth: 520 }}>
        <SkSection title={70}><div style={{ display: "grid", gap: 10 }}><Sk w={180} h={12} /><div style={{ display: "flex", gap: 8 }}><Sk w={110} h={12} /><Sk w={56} h={20} r={999} /><Sk w={160} h={12} /></div></div></SkSection>
        <SkSection title={140}><div style={{ display: "grid", gap: 12 }}><SkField label={120} /><SkField label={100} /><SkField label={140} /><Sk w={150} h={34} r={999} /></div></SkSection>
      </div>
    </SkPage>
  );
}
