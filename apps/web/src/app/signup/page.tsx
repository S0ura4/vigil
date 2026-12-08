import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/AuthShell";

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
    <AuthShell kicker="Get started" image="team" title={<>Your sites, <em>your people,</em> one calm dashboard.</>}>
      <form className="l-form" method="post" action="/api/auth/signup">
        <h1 className="l-form-title">Create an account</h1>
        <p className="l-form-sub">An admin approves new accounts before the first sign-in.</p>
        {error && ERRORS[error] && <div className="l-alert bad" role="alert">{ERRORS[error]}</div>}
        <label className="l-field"><span>Username</span>
          <input id="username" name="username" autoComplete="username" required autoFocus minLength={2} maxLength={64} /></label>
        <label className="l-field"><span>Your name <i>(optional)</i></span>
          <input id="name" name="name" autoComplete="name" maxLength={100} /></label>
        <div className="l-field-row">
          <label className="l-field"><span>Password</span>
            <input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} /></label>
          <label className="l-field"><span>Repeat password</span>
            <input id="again" name="again" type="password" autoComplete="new-password" required minLength={10} /></label>
        </div>
        <small className="l-hint">At least 10 characters.</small>
        <button className="l-btn l-btn-accent l-btn-lg l-submit" type="submit">Create account</button>
        <p className="l-form-alt">Already have an account? <Link href="/login">Sign in</Link></p>
      </form>
    </AuthShell>
  );
}
