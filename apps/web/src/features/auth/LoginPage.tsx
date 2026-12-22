import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import {
  ArrowRight,
  Eye,
  EyeOff,
  ShieldCheck,
  LockKeyhole,
} from "lucide-react";
import { useAuth } from "./AuthProvider";
import { homeFor } from "../../routes/navigation";
import { Button, ErrorState, Input } from "../../components/ui";
export function LoginPage() {
  const { user, login, notice } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  if (user) return <Navigate to={homeFor(user)} replace />;
  const emailError =
    submitted && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
      ? "Enter a valid work email."
      : undefined;
  const passwordError =
    submitted && !password ? "Enter your password." : undefined;
  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || !password) return;
    setBusy(true);
    try {
      await login(email.trim(), password);
      setPassword("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to sign in. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-5 py-10">
      <div className="mb-8 flex items-center gap-3">
        <div className="flex size-12 items-center justify-center rounded-xl bg-sidebar text-primary">
          <ShieldCheck size={28} aria-hidden="true" />
        </div>
        <div>
          <p className="text-2xl font-bold tracking-tight">AegisCore</p>
          <p className="mt-0.5 text-xs text-muted">
            Approval &amp; Audit Management
          </p>
        </div>
      </div>
      <section
        className="card w-full max-w-[460px] p-7 sm:p-10"
        aria-labelledby="login-title"
      >
        <div className="mb-7">
          <h1 id="login-title" className="text-[28px] font-semibold">
            Welcome back
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Sign in to manage requests, review approvals and keep decisions
            accountable.
          </p>
        </div>
        <form
          onSubmit={submit}
          noValidate
          className="space-y-5"
          aria-busy={busy}
        >
          {notice && (
            <p
              role="status"
              className="rounded-lg bg-blue-50 p-3 text-sm text-action"
            >
              {notice}
            </p>
          )}
          {error && <ErrorState message={error} />}
          <Input
            id="email"
            label="Work email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={emailError}
            placeholder="you@company.com"
            disabled={busy}
          />
          <div>
            <label
              htmlFor="password"
              className="mb-2 block text-sm font-semibold"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={show ? "text" : "password"}
                autoComplete="current-password"
                className="field pr-12"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!passwordError}
                aria-describedby={passwordError ? "password-error" : undefined}
                disabled={busy}
              />
              <button
                type="button"
                onClick={() => setShow(!show)}
                aria-label={show ? "Hide password" : "Show password"}
                className="absolute right-3 top-3 text-muted"
                disabled={busy}
              >
                {show ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            {passwordError && (
              <p id="password-error" className="mt-2 text-sm text-red-700">
                {passwordError}
              </p>
            )}
          </div>
          <Button
            primary
            type="submit"
            className="mt-2 w-full py-3"
            disabled={busy}
          >
            {busy ? "Signing in..." : "Sign in to AegisCore"}
            {!busy && <ArrowRight size={17} aria-hidden="true" />}
          </Button>
        </form>
        <p className="mt-7 flex items-center justify-center gap-2 border-t border-line pt-5 text-xs text-muted">
          <LockKeyhole size={14} aria-hidden="true" />
          Use your organization-provided account.
        </p>
      </section>
      <p className="mt-7 text-sm font-medium text-muted">
        Secure Decisions. Accountable Actions.
      </p>
      <p className="mt-3 text-xs text-muted">
        AegisCore | Internal enterprise workspace
      </p>
    </main>
  );
}
