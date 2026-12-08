import type { Metadata } from "next";
import { LiquidGlass } from "@/components/LiquidGlass";

export const metadata: Metadata = { title: "Sign in · Vigil" };

const ERRORS: Record<string, string> = {
  invalid: "Wrong username or password.",
  locked: "Too many failed attempts. Try again in 15 minutes.",
  disabled: "This account is disabled. Ask an admin to re-enable it.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next = "/", error } = await searchParams;
  return (
    <div className="login-wrap">
      <LiquidGlass className="login-card" radius={24}>
      <form className="login-form" method="post" action="/api/auth/login">
        <div className="brand login-brand">
          <span className="brand-mark" aria-hidden />
          Vigil
        </div>
        <p className="login-sub">Sign in to continue</p>
        {error && ERRORS[error] && <div className="login-error">{ERRORS[error]}</div>}
        <input type="hidden" name="next" value={next} />
        <div className="field">
          <label htmlFor="username">Username</label>
          <input className="input" id="username" name="username" autoComplete="username" required autoFocus />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input className="input" id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <button className="btn primary login-btn" type="submit">Sign in</button>
      </form>
      </LiquidGlass>
    </div>
  );
}
