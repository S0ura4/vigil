import { AuthSkeleton } from "@/components/AuthSkeleton";

/** Sign-in card: username + password. */
export default function Loading() {
  return <AuthSkeleton fields={2} sub={120} />;
}
