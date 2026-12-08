import { AuthSkeleton } from "@/components/AuthSkeleton";

/** Create-account card: username, name, password, repeat password. */
export default function Loading() {
  return <AuthSkeleton fields={4} sub={280} />;
}
