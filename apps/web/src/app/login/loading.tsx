import { AuthShell } from "@/components/AuthShell";
export default function Loading() {
  return <AuthShell kicker="Welcome back" image="earth" title={<>Everything&apos;s <em>still being watched.</em></>}><div className="l-form l-skel" aria-busy /></AuthShell>;
}
