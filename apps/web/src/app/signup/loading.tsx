import { AuthShell } from "@/components/AuthShell";
export default function Loading() {
  return <AuthShell kicker="Get started" image="team" title={<>Your sites, <em>your people,</em> one calm dashboard.</>}><div className="l-form l-skel" aria-busy /></AuthShell>;
}
