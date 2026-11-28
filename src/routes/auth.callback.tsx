import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useRecordConsent } from "@/hooks/usePrivacy";
import { trackEvent } from "@/lib/analytics-tracker";
import { pageMeta } from "@/lib/seo";
import { ANALYTICS_EVENTS } from "@/services/analytics.service";
import {
  consumeGoogleSignupConsent,
  describeOAuthCallbackError,
  waitForSession,
} from "@/services/auth.service";
import { AuthHeading } from "./-auth-parts";

export const Route = createFileRoute("/auth/callback")({
  validateSearch: (search: Record<string, unknown>): { next?: string | undefined } => ({
    next:
      typeof search["next"] === "string" &&
      search["next"].startsWith("/") &&
      !search["next"].startsWith("//")
        ? search["next"]
        : undefined,
  }),
  head: () =>
    pageMeta({
      title: "SAVO — Finishing sign-in",
      description: "Completing your SAVO sign-in.",
      path: "/auth/callback",
      noindex: true,
    }),
  component: AuthCallbackPage,
});

/**
 * The provider's own failure, if it sent one.
 *
 * Supabase puts tokens in the fragment for the implicit flow and errors either
 * in the query (`?error=access_denied`) or the fragment, depending on where the
 * flow broke. Both are read, because a cancelled consent screen is the single
 * most common way this page is reached and it must not look like a crash.
 */
function readProviderError(): { code: string; description: string | null } | null {
  if (typeof window === "undefined") return null;
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const code = query.get("error") ?? hash.get("error");
  if (!code) return null;
  return {
    code,
    description: query.get("error_description") ?? hash.get("error_description"),
  };
}

/**
 * Where Google lands.
 *
 * Three things happen here and nowhere else: a cancelled or failed consent
 * screen is explained, the session Supabase established is confirmed, and the
 * person is sent to the same place an email sign-in would send them —
 * `/onboarding`, which forwards anyone who already belongs to a shop on to
 * `/dashboard`. Authorization is untouched: the session is a normal Supabase
 * user session, and every shop, employee and owner check still runs against
 * `shop_members` in the database.
 */
function AuthCallbackPage() {
  const { next } = Route.useSearch();
  const record = useRecordConsent();
  const [failure, setFailure] = useState<string | null>(null);
  // One run per mount: React may invoke an effect twice in development, and a
  // second wait or a second consent write would be wrong even though it is
  // harmless-looking. There is deliberately no "cancelled" flag as well: the
  // cleanup of the first invocation would then win over the guard and leave the
  // page on the spinner forever. The work itself is idempotent, and setting
  // state after the navigation away is a no-op.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const providerError = readProviderError();
    if (providerError) {
      setFailure(describeOAuthCallbackError(providerError.code, providerError.description));
      return;
    }

    void (async () => {
      const session = await waitForSession();

      if (!session) {
        setFailure(
          "SAVO did not receive a signed-in session from Google. The sign-in may have been interrupted — try again, or use your email and password.",
        );
        return;
      }

      /**
       * Consent, recorded only when the person ticked the box on the
       * registration page before leaving for Google. A failure to write it is
       * reported later from Settings; it never blocks a real account and it is
       * never assumed.
       */
      if (consumeGoogleSignupConsent()) {
        await record
          .mutateAsync({ type: "terms", granted: true, source: "signup" })
          .catch(() => undefined);
        await record
          .mutateAsync({ type: "privacy_policy", granted: true, source: "signup" })
          .catch(() => undefined);
        trackEvent(ANALYTICS_EVENTS.accountRegistered);
      } else {
        trackEvent(ANALYTICS_EVENTS.loginSuccess);
      }

      /**
       * A full replace, not a router push: it drops the callback URL — and any
       * token that was in its fragment — out of the back button's history.
       */
      window.location.replace(next ?? "/onboarding");
    })();
  }, [next, record]);

  if (!failure) {
    return (
      <>
        <AuthHeading
          title="Finishing sign-in"
          subtitle="Confirming your Google account with SAVO. This takes a second."
        />
        <div
          className="mt-8 flex items-center gap-3 text-sm text-muted-foreground"
          role="status"
          aria-live="polite"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Checking your session…
        </div>
      </>
    );
  }

  return (
    <>
      <AuthHeading
        title="Sign-in didn't finish"
        subtitle="Nothing on your account or your shop has changed."
      />
      <p
        role="alert"
        className="mt-6 rounded-lg border border-negative/30 bg-negative-soft/60 px-3.5 py-2.5 text-sm leading-relaxed text-negative"
      >
        {failure}
      </p>
      <div className="mt-6 flex flex-col gap-2">
        <Button asChild className="h-12 w-full">
          <Link to="/auth/login">Try again</Link>
        </Button>
        <Button asChild variant="outline" className="h-12 w-full">
          <Link to="/auth/signup">Create an account instead</Link>
        </Button>
      </div>
    </>
  );
}
