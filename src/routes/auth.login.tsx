import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Field, PasswordField } from "@/components/app/fields";
import { Input } from "@/components/ui/input";
import { useSession } from "@/hooks/useSession";
import { useStorageAvailable } from "@/hooks/useStorageAvailable";
import { pageMeta } from "@/lib/seo";
import { STORAGE_BLOCKED_MESSAGE } from "@/lib/storage";
import { describeAuthFailure, signInWithEmail, signInWithGoogle } from "@/services/auth.service";
import {
  AuthDivider,
  AuthHeading,
  AuthLegalLinks,
  AuthSwitchLink,
  GoogleSignInButton,
  SubmitButton,
} from "./-auth-parts";

export const Route = createFileRoute("/auth/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string | undefined } => ({
    redirect:
      typeof search["redirect"] === "string" &&
      search["redirect"].startsWith("/") &&
      !search["redirect"].startsWith("//")
        ? search["redirect"]
        : undefined,
  }),
  head: () =>
    pageMeta({
      title: "SAVO — Sign in",
      description: "Sign in to SAVO to manage your shop's sales, stock and daily numbers.",
      path: "/auth/login",
    }),
  component: LoginPage,
});

function LoginPage() {
  const navigate = Route.useNavigate();
  const { redirect } = Route.useSearch();
  const { session, loading } = useSession();
  const storageAvailable = useStorageAvailable();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  // Kept away from `errors` so a Google failure never looks like a bad password.
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  // A signed-in user has no business on this page. A marketplace checkout can
  // send them here with the page to return to; only an internal path is accepted.
  useEffect(() => {
    if (!loading && session) {
      if (redirect) window.location.assign(redirect);
      else void navigate({ to: "/onboarding", replace: true });
    }
  }, [loading, session, navigate, redirect]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    const next: Record<string, string | undefined> = {};
    if (!email.trim()) next["email"] = "Enter your email address.";
    else if (!/^\S+@\S+\.\S+$/.test(email.trim()))
      next["email"] = "That does not look like an email address.";
    if (!password) next["password"] = "Enter your password.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      const { hasSession } = await signInWithEmail(email.trim(), password);
      if (!hasSession) {
        // Credentials were accepted but the browser dropped the session: say so
        // instead of navigating to a page that bounces straight back.
        throw new Error(STORAGE_BLOCKED_MESSAGE);
      }
      if (redirect) window.location.assign(redirect);
      else await navigate({ to: "/onboarding", replace: true });
    } catch (error) {
      setBusy(false);
      const message = error instanceof Error ? error.message : "Could not sign in.";
      setErrors({ ["form"]: message });
      toast.error(message, { duration: 8000 });
    }
  }

  /**
   * Google goes through the project's own Supabase Auth: the browser is sent to
   * Google, Google returns to Supabase, and Supabase returns to /auth/callback
   * with a session for the same user pool email/password uses. The return path
   * is carried in `next` so a marketplace checkout still lands where it was
   * going.
   */
  async function handleGoogle() {
    setGoogleError(null);
    setErrors((current) => ({ ...current, form: undefined }));
    setGoogleBusy(true);
    try {
      await signInWithGoogle(redirect);
      // The browser is leaving for Google; the busy state stays on so the
      // button cannot be pressed twice while the redirect is in flight.
    } catch (error) {
      setGoogleBusy(false);
      const message = describeAuthFailure(error);
      setGoogleError(message);
      toast.error(message, { duration: 8000 });
    }
  }

  return (
    <>
      <AuthHeading title="Sign in" subtitle="Open your shop's till, stock and numbers." />

      <div className="mt-7">
        <GoogleSignInButton busy={googleBusy} disabled={busy} onClick={() => void handleGoogle()} />
        {googleError ? (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-negative/30 bg-negative-soft/60 px-3.5 py-2.5 text-sm text-negative"
          >
            {googleError}
          </p>
        ) : null}
      </div>

      <AuthDivider />

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <Field label="Email" error={errors["email"]} htmlFor="login-email">
          <Input
            id="login-email"
            name="email"
            type="email"
            className="h-12"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setErrors((current) => ({ ...current, email: undefined, form: undefined }));
            }}
            autoComplete="email"
            inputMode="email"
            enterKeyHint="next"
          />
        </Field>

        <PasswordField
          id="login-password"
          name="password"
          label="Password"
          error={errors["password"]}
          value={password}
          onChange={(value) => {
            setPassword(value);
            setErrors((current) => ({ ...current, password: undefined, form: undefined }));
          }}
          autoComplete="current-password"
        />

        <div className="text-right">
          <Link
            to="/auth/forgot-password"
            className="text-sm font-medium text-ink-soft underline-offset-4 hover:underline"
          >
            Forgot password?
          </Link>
        </div>

        {errors["form"] ? (
          <p className="rounded-lg border border-negative/30 bg-negative-soft/60 px-3.5 py-2.5 text-sm text-negative">
            {errors["form"]}
          </p>
        ) : null}

        <SubmitButton busy={busy} label="Sign in" busyLabel="Signing in…" />

        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          Your Google account signs you in to the same SAVO account as your email — a shop you own
          or work in stays exactly as it is.
        </p>

        {storageAvailable === false ? (
          <p className="text-center text-xs text-caution">
            Signing in will not be remembered in this browser.
          </p>
        ) : null}
      </form>

      <AuthSwitchLink leading="New to SAVO?" to="/auth/signup" linkLabel="Create an account" />
      <AuthLegalLinks />
    </>
  );
}
