import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/AuthShell";

export const metadata: Metadata = { title: "Sign in · Vigil" };

const ERRORS: Record<string, string> = {
  invalid: "Wrong username or password.",
  locked: "Too many failed attempts. Try again in 15 minutes.",
  disabled: "This account is awaiting approval or has been disabled. Ask an admin.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; notice?: string }> }) {
  const { next = "/", error, notice } = await searchParams;
  return (
    <AuthShell kicker="Welcome back" image="earth" title={<>Everything&apos;s <em>still being watched.</em></>}>
      <form className="l-form" method="post" action="/api/auth/login">
        <h1 className="l-form-title">Sign in</h1>
        <p className="l-form-sub">to your Vigil dashboard</p>
        {error && ERRORS[error] && <div className="l-alert bad" role="alert">{ERRORS[error]}</div>}
        {notice === "pending" && <div className="l-alert ok" role="status">Account created. An admin needs to approve it before you can sign in.</div>}
        <input type="hidden" name="next" value={next} />
        <label className="l-field"><span>Username</span>
          <input id="username" name="username" autoComplete="username" required autoFocus /></label>
        <label className="l-field"><span>Password</span>
          <input id="password" name="password" type="password" autoComplete="current-password" required /></label>
        <button className="l-btn l-btn-accent l-btn-lg l-submit" type="submit">Sign in</button>
        <p className="l-form-alt">New here? <Link href="/signup">Create an account</Link></p>
      </form>
    </AuthShell>
  );
}
