import type { Session, User } from "@supabase/supabase-js";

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
 * Signs in with the ID token Google Identity Services just returned.
 *
 * This is the same Supabase user pool email/password uses. Supabase validates
 * the token itself — signature, issuer, expiry, audience (it must be the SAVO Web
 * client ID configured on the provider) and the nonce — and issues a normal
 * session. There is no second auth system, and the Google credential is used
 * once and never written to browser storage.
 *
 * The `nonce` must be the **raw** value; Google was given its SHA-256 hex hash.
 * The project's "Skip nonce check" setting stays off, so a missing or mismatched
 * nonce fails here instead of being waved through.
 */
export async function signInWithGoogleIdToken(params: {
  token: string;
  nonce: string;
  intent?: "signin" | "signup";
}): Promise<{ hasSession: boolean; user: User | null }> {
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: "google",
    token: params.token,
    nonce: params.nonce,
  });
  if (error) throw error;

  trackEvent(
    params.intent === "signup" ? ANALYTICS_EVENTS.accountRegistered : ANALYTICS_EVENTS.loginSuccess,
  );

  return { hasSession: Boolean(data.session), user: data.user ?? null };
}

/**
 * Google sign-in in this tab, for when Google's popup cannot open.
 *
 * This is the same Supabase provider and the same user pool as the popup
 * flow — only the transport changes. The browser leaves SAVO, shows Google's
 * account chooser, and comes back to `/auth/callback`, which already confirms
 * the session. `prompt=select_account` is sent so a shared shop phone always
 * asks which account to use instead of reusing the last one. Nothing is opened
 * in a new tab, and no token is stored here.
 */
export async function signInWithGoogleRedirect(next?: string): Promise<void> {
  const params = new URLSearchParams();
  if (next && next.startsWith("/") && !next.startsWith("//")) params.set("next", next);
  const query = params.toString();
  const redirectTo = `${window.location.origin}/auth/callback${query ? `?${query}` : ""}`;

  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
      queryParams: { prompt: "select_account" },
    },
  });
  if (error) throw error;
}

/**
 * Whether the Google sign-in it was given just created the account.
 *
 * A first token grant stamps `created_at` and `last_sign_in_at` together; an
 * existing account keeps its original `created_at`. The sign-in page uses this so
 * a brand-new Google identity cannot reach onboarding before accepting the
 * terms: consent for a Google account is only ever recorded on the registration
 * screen, where the box is ticked on purpose.
 */
export function isNewGoogleAccount(user: User | null): boolean {
  if (!user) return false;

  const created = Date.parse(user.created_at ?? "");
  const lastSeen = Date.parse(user.last_sign_in_at ?? "");
  if (!Number.isFinite(created) || !Number.isFinite(lastSeen)) return false;

  // GoTrue stamps both fields in the same write on a first grant. A later
  // sign-in updates `last_sign_in_at` only, so the two drift apart immediately.
  if (Math.abs(lastSeen - created) > 5_000) return false;

  // The account must actually be seconds old. Without this, any account whose
  // two stamps happened to agree would be treated as new no matter its age.
  const age = Date.now() - created;
  if (!Number.isFinite(age) || age < -5_000 || age > 120_000) return false;

  // Every identity on the account has to be that new too. A Google identity
  // linked to an older account must never be mistaken for a fresh one.
  const identities = user.identities ?? [];
  for (const identity of identities) {
    const identityCreated = Date.parse(identity.created_at ?? "");
    if (!Number.isFinite(identityCreated) || Math.abs(identityCreated - created) > 5_000) {
      return false;
    }
  }

  return true;
}

/**
 * Drops a session for an account that has not accepted the terms yet.
 *
 * Local scope on purpose: this is a browser forgetting a session it should never
 * have had, not a global sign-out that would orphan other devices.
 */
export async function discardUnacceptedGoogleSession(): Promise<void> {
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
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
  if (/nonce/i.test(message)) {
    return "Google's security check for this sign-in expired. Press Continue with Google again.";
  }
  if (/invalid (jwt|token)|invalid.*credential|audience|issuer/i.test(message)) {
    return "Google returned a sign-in SAVO could not verify. Try again, or use your email and password.";
  }
  if (/failed to fetch|network|load failed/i.test(message)) {
    return "Could not reach Google. Check your connection and try again.";
  }
  return message || "Could not start Google sign-in. Please try again.";
}
