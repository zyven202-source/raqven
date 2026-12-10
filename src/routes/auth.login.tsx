import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Eye, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Field, PasswordField } from "@/components/app/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSession } from "@/hooks/useSession";
import { useStorageAvailable } from "@/hooks/useStorageAvailable";
import { pageMeta } from "@/lib/seo";
import { STORAGE_BLOCKED_MESSAGE } from "@/lib/storage";
import {
  GOOGLE_CANCELLED_MESSAGE,
  describeAuthFailure,
  discardUnacceptedGoogleSession,
  isNewGoogleAccount,
  signInWithEmail,
  signInWithGoogleIdToken,
  signInWithGoogleRedirect,
} from "@/services/auth.service";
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
   * Google's own account chooser opens over SAVO, and the ID token it returns is
   * exchanged with Supabase for a session in the same user pool email/password
   * uses. Nothing Google says about the person grants access: the session is an
   * ordinary Supabase session, and shop membership is still decided by
   * `shop_members` in the database. The return path is the same internal-only
   * `redirect` the email form uses.
   */
  async function handleGoogleCredential(credential: string, nonce: string) {
    setGoogleError(null);
    setErrors((current) => ({ ...current, form: undefined }));
    setGoogleBusy(true);
    try {
      const { hasSession, user } = await signInWithGoogleIdToken({
        token: credential,
        nonce,
        intent: "signin",
      });
      if (!hasSession) throw new Error(STORAGE_BLOCKED_MESSAGE);

      /**
       * A Google identity that has never signed in before is a brand-new
       * account, and this page has no consent box. Sending it to registration —
       * where the terms are accepted on purpose — is what stops Google sign-in
       * from waiving a tick-box the person never saw.
       */
      if (isNewGoogleAccount(user)) {
        await discardUnacceptedGoogleSession();
        toast.info("Accept the terms to finish", {
          description: "That Google account is new to SAVO. Create your account below.",
        });
        await navigate({ to: "/auth/signup" });
        return;
      }

      if (redirect) window.location.assign(redirect);
      else await navigate({ to: "/onboarding", replace: true });
    } catch (error) {
      setGoogleBusy(false);
      // The person sees one plain sentence; the operator gets the real reason.
      // Supabase's text never contains the credential itself, only the rule that
      // rejected it (audience, nonce, provider disabled), which is exactly what
      // makes a configuration drift diagnosable from the browser console.
      console.error("[auth] Google sign-in was refused:", error);
      const message = describeAuthFailure(error);
      setGoogleError(message);
      toast.error(message, { duration: 8000 });
    }
  }

  /** Google's popup closes without a word, so a cancel has to be said out loud. */
  function handleGoogleCancel() {
    setGoogleBusy(false);
    setGoogleError(GOOGLE_CANCELLED_MESSAGE);
  }

  /**
   * The same Supabase Google provider, without a popup. Offered only after a
   * popup attempt failed or was blocked, so the normal path stays the quick one.
   */
  async function handleGoogleRedirect() {
    setGoogleError(null);
    setGoogleBusy(true);
    try {
      await signInWithGoogleRedirect(redirect);
      // On success the browser is already leaving for Google.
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
        <GoogleSignInButton
          busy={googleBusy}
          disabled={busy}
          onCredential={(credential, nonce) => void handleGoogleCredential(credential, nonce)}
          onCancel={handleGoogleCancel}
          onUnavailable={(message) => {
            setGoogleBusy(false);
            setGoogleError(message);
          }}
        />
        {googleError ? (
          <div className="mt-3">
            <p
              role="alert"
              className="rounded-lg border border-negative/30 bg-negative-soft/60 px-3.5 py-2.5 text-sm text-negative"
            >
              {googleError}
            </p>
            <Button
              type="button"
              variant="outline"
              className="mt-2 h-11 w-full"
              disabled={googleBusy}
              onClick={() => void handleGoogleRedirect()}
            >
              {googleBusy ? <Loader2 className="size-4 animate-spin" /> : null}
              Use Google in this tab instead
            </Button>
            <p className="mt-1.5 text-center text-[11px] leading-relaxed text-muted-foreground">
              Opens Google's account chooser in this tab. No new tab and no popup.
            </p>
          </div>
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

        {/*
          A way in that costs nothing and asks for nothing. It opens the guest
          preview, which runs on sample data in the page and makes no request to
          SAVO's database — so nobody can mistake a demo for their own shop, and
          no account is created just to look around.
        */}
        <div className="pt-1">
          <Link
            to="/guest"
            className="flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-border bg-card text-[0.9375rem] font-medium text-ink transition-colors hover:bg-sunken"
          >
            <Eye className="size-4" aria-hidden />
            Continue as Guest
          </Link>
          <p className="mt-2 text-center text-xs leading-relaxed text-muted-foreground">
            Explore the workspace with a sample shop. Nothing is saved, and no real business records
            are shown.
          </p>
        </div>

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
