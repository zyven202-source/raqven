import type { Session } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";
import { trackEvent } from "@/lib/analytics-tracker";
import { ANALYTICS_EVENTS } from "@/services/analytics.service";

/**
 * Authentication data access.
 *
 * All session state lives in Supabase Auth — this module only wraps the
 * calls; session observation happens through useSession(). Email confirmation
 * links and password-recovery links are redirected to /dashboard and
 * /auth/reset-password respectively (configured per call below).
 */

/**
 * Creates an account. When the project has email confirmation switched off
 * (`mailer_autoconfirm`), Supabase returns a live session and the caller can go
 * straight to the dashboard; otherwise the user must confirm by email first.
 */
export async function signUpWithEmail(params: {
  email: string;
  password: string;
  fullName: string;
  phone?: string | null;
}): Promise<{ hasSession: boolean }> {
  const { data, error } = await supabase.auth.signUp({
    email: params.email,
    password: params.password,
    options: {
      emailRedirectTo: `${window.location.origin}/dashboard`,
      data: { full_name: params.fullName, phone: params.phone ?? null },
    },
  });
  if (error) throw error;

  trackEvent(ANALYTICS_EVENTS.accountRegistered);

  return { hasSession: Boolean(data.session) };
}

/**
 * Signs in with email + password.
 * Returns whether a session actually landed, so a caller can tell the user when
 * a browser silently refuses to keep the session instead of navigating into a
 * dead end.
 */
export async function signInWithEmail(
  email: string,
  password: string,
): Promise<{ hasSession: boolean }> {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;

  trackEvent(ANALYTICS_EVENTS.loginSuccess);

  return { hasSession: Boolean(data.session) };
}

/** Sends the recovery email. Supabase redirects the user to /auth/reset-password. */
export async function requestPasswordReset(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/auth/reset-password`,
  });
  if (error) throw error;

  trackEvent(ANALYTICS_EVENTS.passwordResetRequested);
}

/**
 * Exchanges a recovery token from the email link for a session. Call this when
 * the reset page loads with `token_hash` + `type=recovery` in the URL hash;
 * updating the password only works once this session exists.
 */
export async function verifyRecoveryToken(tokenHash: string) {
  const { error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: "recovery",
  });
  if (error) throw error;
}

/** Sets a new password for the signed-in user (after verifyRecoveryToken or sign-in). */
export async function updatePassword(newPassword: string) {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;

  trackEvent(ANALYTICS_EVENTS.logout);
}

// ------------------------------------------------------------- Google sign-in

/**
 * Where Google sends the browser back to.
 *
 * Always this origin — never a value from the URL or a query string — and only
 * an internal path is carried through `next`, so the redirect cannot be turned
 * into an open redirect. The route exists at `/auth/callback` and this exact
 * origin+path has to be in the Supabase redirect allow list (see
 * `docs/google-signin-setup.md`).
 */
export function googleCallbackUrl(next?: string | null): string {
  const base = `${window.location.origin}/auth/callback`;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : null;
  return safeNext ? `${base}?next=${encodeURIComponent(safeNext)}` : base;
}

/**
 * Starts the Google OAuth flow through the project's own Supabase Auth.
 *
 * This is the same Supabase user pool as email/password: no second auth system,
 * no client secret in the browser. The Google provider must be enabled in the
 * Supabase dashboard first; until it is, Supabase answers with
 * "provider is not enabled", which `describeAuthFailure` turns into a sentence
 * a shopkeeper can act on.
 *
 * The promise resolves when the browser is being sent to Google. It never
 * returns a session — the session arrives at `/auth/callback`.
 */
export async function signInWithGoogle(next?: string | null): Promise<void> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: googleCallbackUrl(next),
      // The navigation is done below, after one check, instead of by the SDK.
      skipBrowserRedirect: true,
      // Ask Google for an account choice rather than silently reusing whichever
      // Google session this browser already has. On a shared shop phone that is
      // the difference between signing in and signing in as someone else.
      queryParams: { prompt: "select_account" },
    },
  });
  if (error) throw error;

  if (!data.url) throw new Error("Google sign-in could not be started. Please try again.");

  await assertProviderReady(data.url);
  window.location.assign(data.url);
}

/**
 * One guarded request before leaving SAVO.
 *
 * If the Google provider is not switched on in the Supabase project, the
 * authorize endpoint answers `400 {"msg":"Unsupported provider: provider is not
 * enabled"}` — and navigating straight at it would drop a shopkeeper on a page
 * of raw JSON. This reads that response instead, so the button can explain
 * itself. A working provider answers with a redirect to Google; a CORS refusal
 * (the usual outcome of that cross-origin 302, and of a blocked network) is
 * treated as "proceed", because the real authorization is the navigation and
 * the callback is what reports it.
 *
 * The request is stateless: GoTrue does not store anything for `/authorize`, so
 * discarding it cannot consume the sign-in attempt.
 */
async function assertProviderReady(url: string): Promise<void> {
  let failure: Error | null = null;

  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      credentials: "omit",
      cache: "no-store",
    });

    if (response.type === "opaqueredirect" || response.status === 0 || response.ok) return;

    let detail = "";
    try {
      const body = (await response.json()) as {
        msg?: string;
        error_description?: string;
        message?: string;
      };
      detail = body.msg ?? body.error_description ?? body.message ?? "";
    } catch {
      detail = "";
    }

    failure = new Error(detail || `Google sign-in failed (HTTP ${response.status}).`);
  } catch {
    // Network or CORS: not evidence of a misconfiguration, so let the
    // navigation attempt the real flow.
    return;
  }

  if (failure) throw failure;
}

/**
 * Waits for the browser client to finish reading the session Supabase put in
 * the callback URL, either as tokens in the fragment (implicit flow, the
 * project default) or after a PKCE code exchange.
 *
 * `getSession()` is the first read because the client may already have
 * completed; the subscription covers the case where it finishes a moment later.
 * Resolving `null` after the timeout is a real outcome, not an error: it means
 * the browser arrived with nothing usable and the caller must say so.
 */
export async function waitForSession(timeoutMs = 12_000): Promise<Session | null> {
  const first = await supabase.auth.getSession().catch(() => null);
  if (first?.data.session) return first.data.session;

  return new Promise<Session | null>((resolve) => {
    // Held in one object because the auth client may invoke the subscription
    // callback before both the subscription and the timer have been assigned.
    const control: {
      subscription?: { unsubscribe: () => void };
      timer?: ReturnType<typeof setTimeout>;
    } = {};
    let settled = false;

    const finish = (session: Session | null) => {
      if (settled) return;
      settled = true;
      if (control.timer) clearTimeout(control.timer);
      control.subscription?.unsubscribe();
      resolve(session);
    };

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) finish(session);
    });
    control.subscription = data.subscription;

    // The exchange may have completed between the read above and subscribing,
    // in which case no further event is coming.
    void supabase.auth
      .getSession()
      .then(({ data: again }) => {
        if (again.session) finish(again.session);
      })
      .catch(() => undefined);

    control.timer = setTimeout(() => finish(null), timeoutMs);
  });
}

/**
 * Session flag set when someone starts a Google sign-up from the registration
 * page after accepting the terms.
 *
 * It is what lets the callback record the same consent rows an email sign-up
 * records, without trusting anything Google returns. A blocked sessionStorage
 * simply means no flag: the account still works, the consent row is then
 * written from Settings — never silently assumed.
 */
export const GOOGLE_SIGNUP_CONSENT_KEY = "savo:google-signup-consent";

export function markGoogleSignupConsent(): void {
  try {
    window.sessionStorage.setItem(GOOGLE_SIGNUP_CONSENT_KEY, "1");
  } catch {
    /* Private mode: the sign-up still proceeds, the record is written later. */
  }
}

export function clearGoogleSignupConsent(): void {
  try {
    window.sessionStorage.removeItem(GOOGLE_SIGNUP_CONSENT_KEY);
  } catch {
    /* Nothing to clear if storage is blocked. */
  }
}

export function consumeGoogleSignupConsent(): boolean {
  try {
    const marked = window.sessionStorage.getItem(GOOGLE_SIGNUP_CONSENT_KEY) === "1";
    window.sessionStorage.removeItem(GOOGLE_SIGNUP_CONSENT_KEY);
    return marked;
  } catch {
    return false;
  }
}

/** The one sentence a cancelled Google consent screen gets. */
export const GOOGLE_CANCELLED_MESSAGE =
  "Google sign-in was cancelled, so nothing changed. Try again, or sign in with your email and password.";

/**
 * Turns whatever the provider handed back in the callback URL into something
 * that explains itself. `error_description` is provider text, so it is only
 * used when it is short enough to read and never as the whole message.
 */
export function describeOAuthCallbackError(code: string, description?: string | null): string {
  if (code === "access_denied") return GOOGLE_CANCELLED_MESSAGE;
  if (code === "server_error" || code === "temporarily_unavailable") {
    return "Google could not complete the sign-in just now. Please try again in a moment.";
  }
  if (code === "invalid_request") {
    return "Google rejected the sign-in request. Please try again, or use your email and password.";
  }
  const detail = (description ?? "").trim();
  if (detail && detail.length <= 160) {
    return `Google could not complete the sign-in: ${detail}`;
  }
  return "Google could not complete the sign-in. Please try again, or use your email and password.";
}

/**
 * A failure raised in the page, before the browser ever leaves SAVO — the
 * provider being switched off, a redirect the project does not allow, or the
 * network. Supabase's own text is kept when it is already plain English.
 */
export function describeAuthFailure(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const message = raw.trim();

  if (/provider is not enabled|unsupported provider/i.test(message)) {
    return "Google sign-in is not switched on for this SAVO deployment yet. Sign in with your email and password — the project owner has to finish the Google configuration.";
  }
  if (/redirect|not allowed|allow.?list/i.test(message)) {
    return "SAVO is not allowed to return to this address after Google sign-in. If you are on a preview link, use https://savo.freebuff.page instead.";
  }
  if (/failed to fetch|network|load failed/i.test(message)) {
    return "Could not reach Google. Check your connection and try again.";
  }
  return message || "Could not start Google sign-in. Please try again.";
}
