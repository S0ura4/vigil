import { SkHead, SkPage, SkTable } from "@/components/Skeleton";

/** Incidents: head + one table (status dot, monitor, started, recovered, duration, cause). */
export default function Loading() {
  return (
    <SkPage label="Loading incidents">
      <SkHead title={130} sub={290} />
      <SkTable cols={[16, 180, 120, 120, 70, 220]} rows={10} />
    </SkPage>
  );
}
