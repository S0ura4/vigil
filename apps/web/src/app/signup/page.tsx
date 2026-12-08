import type { Metadata } from "next";
import Link from "next/link";
import { LiquidGlass } from "@/components/LiquidGlass";

export const metadata: Metadata = { title: "Create account · Vigil" };

const ERRORS: Record<string, string> = {
  username: "Username: 2-64 characters, letters, digits, . _ @ -",
  password: "Password must be at least 10 characters.",
  match: "The two passwords don't match.",
  taken: "That username is already taken.",
  limit: "Too many sign-ups from this network. Try again later.",
};

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="login-wrap">
      <LiquidGlass className="login-card" radius={24}>
        <form className="login-form" method="post" action="/api/auth/signup">
          <div className="brand login-brand"><span className="brand-mark" aria-hidden />Vigil</div>
          <p className="login-sub">Create an account. An admin approves it before you can sign in.</p>
          {error && ERRORS[error] && <div className="login-error">{ERRORS[error]}</div>}
          <div className="field"><label htmlFor="username">Username</label>
            <input className="input" id="username" name="username" autoComplete="username" required autoFocus minLength={2} maxLength={64} /></div>
          <div className="field"><label htmlFor="name">Your name <span className="dim">(optional)</span></label>
            <input className="input" id="name" name="name" autoComplete="name" maxLength={100} /></div>
          <div className="field"><label htmlFor="password">Password</label>
            <input className="input" id="password" name="password" type="password" autoComplete="new-password" required minLength={10} />
            <small>At least 10 characters.</small></div>
          <div className="field"><label htmlFor="again">Repeat password</label>
            <input className="input" id="again" name="again" type="password" autoComplete="new-password" required minLength={10} /></div>
          <button className="btn primary login-btn" type="submit">Create account</button>
          <p className="login-alt">Already have an account? <Link href="/login">Sign in</Link></p>
        </form>
      </LiquidGlass>
    </div>
  );
}
