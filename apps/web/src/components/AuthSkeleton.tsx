import { Sk, SkField } from "./Skeleton";

/** Matches the sign-in / create-account card: brand, subtitle, N fields, button, footer link. */
export function AuthSkeleton({ fields, sub = 120 }: { fields: number; sub?: number }) {
  return (
    <div className="login-wrap" aria-busy="true" aria-label="Loading">
      <div className="card login-card">
        <div className="login-form">
          <div className="brand login-brand"><span className="brand-mark" aria-hidden /><Sk w={52} h={16} /></div>
          <Sk w={sub} h={12} />
          {Array.from({ length: fields }, (_, i) => <SkField key={i} label={60 + ((i * 23) % 50)} h={38} />)}
          <Sk h={34} r={999} style={{ marginTop: 4 }} />
          <Sk w={200} h={11} style={{ margin: "2px auto 0" }} />
        </div>
      </div>
    </div>
  );
}
