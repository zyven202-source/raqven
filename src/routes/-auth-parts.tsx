import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Loader2, Lock, Receipt, ShieldCheck } from "lucide-react";

import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { useStorageAvailable } from "@/hooks/useStorageAvailable";
import { cn } from "@/lib/utils";
import { createGoogleNonce, mountGoogleButton } from "@/services/google-identity.service";

/**
 * The frame every auth screen shares.
 *
 * **Why it is a scene, not a card on a plain page.** Signing in is the moment the
 * product stops being a website and becomes the shop's workspace. A white card
 * floating in an empty viewport says the opposite — that nobody thought about
 * this screen. So the page is built as two halves of one environment: an emerald
 * field on the left that establishes the brand, and a paper panel on the right
 * that holds the form. The panel is opaque on purpose: a form is a tool, and
 * translucency behind text you have to type into is a contrast problem dressed
 * up as a style.
 *
 * **On a phone** the same two halves stack — atmosphere on top, form below — and
 * the form panel overlaps the field with a generous radius, so the composition
 * still reads as one scene. The page scrolls naturally when the keyboard opens;
 * nothing is pinned to the viewport bottom where a keyboard would cover it.
 *
 * **What it does not do.** No slogans inside the form, no invented security
 * badge, no row of providers nobody can use. The only social option is Google,
 * because it is the one the project's Supabase Auth actually has enabled — and
 * the button is Google's own, saying exactly what it does.
 *
 * The footnotes on the left describe things the code actually does.
 */
export function AuthLayout({ children }: { children: React.ReactNode }) {
  const storageAvailable = useStorageAvailable();

  return (
    <div className="min-h-dvh bg-background lg:grid lg:grid-cols-[1.02fr_1fr]">
      {/* ------------------------------------------------------- atmosphere */}
      <div className="savo-field on-field relative overflow-hidden">
        <div
          aria-hidden
          className="savo-halo -left-16 top-8 size-72 bg-[var(--savo-emerald-lit)]/45"
        />
        <div aria-hidden className="savo-halo right-4 top-40 size-56 bg-[var(--savo-mint)]/20" />

        <div className="relative mx-auto flex h-full w-full max-w-xl flex-col px-6 py-10 sm:px-10 lg:max-w-none lg:px-14 lg:py-14">
          <Link to="/" aria-label="SAVO home" className="w-fit">
            <Logo tone="light" markSize="size-10" />
          </Link>

          <div className="mt-12 lg:my-auto">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--savo-mint)]">
              Welcome
            </p>
            <h2 className="mt-4 max-w-md text-balance-tight font-display text-[2rem] font-semibold leading-[1.08] tracking-[-0.02em] sm:text-[2.5rem]">
              Your shop.
              <br />
              Your rhythm.
              <br />
              Your SAVO.
            </h2>
            <p className="mt-5 max-w-sm text-[0.9375rem] leading-relaxed text-cream/70">
              Pick up where your business day left off — the sales, the stock and the debts are
              where you left them.
            </p>

            {/* A quiet object, not a fake screenshot: the receipt the sale leaves. */}
            <div className="savo-glass-a mt-9 hidden w-52 -rotate-2 rounded-2xl p-4 lg:block">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-cream/55">
                <Receipt className="size-3" />
                Receipt
              </div>
              <div className="mt-3 space-y-1.5">
                {[70, 84, 58, 74].map((width, index) => (
                  <span
                    key={width}
                    className="block h-1.5 rounded-full bg-cream/25"
                    style={{ width: `${width}%`, opacity: 1 - index * 0.15 }}
                  />
                ))}
              </div>
              <div className="mt-3 border-t border-dashed border-cream/20 pt-2 text-[9px] uppercase tracking-[0.16em] text-cream/40">
                Shop copy
              </div>
            </div>
          </div>

          <ul className="mt-10 hidden gap-4 text-[13px] text-cream/60 lg:mt-auto lg:flex lg:flex-wrap">
            <li className="flex items-center gap-1.5">
              <ShieldCheck className="size-3.5 text-[var(--savo-mint)]" aria-hidden />
              One shop, one set of books
            </li>
            <li className="flex items-center gap-1.5">
              <Lock className="size-3.5 text-[var(--savo-mint)]" aria-hidden />
              Records kept to your shop only
            </li>
          </ul>
        </div>
      </div>

      {/* ------------------------------------------------------------ form */}
      <div className="relative -mt-6 rounded-t-[28px] bg-background px-5 pb-14 pt-8 sm:px-8 lg:mt-0 lg:flex lg:items-center lg:rounded-none lg:px-12">
        <div className="mx-auto w-full max-w-sm">
          {storageAvailable === false ? (
            <p className="mb-6 rounded-xl border border-caution/40 bg-caution-soft/60 px-3.5 py-2.5 text-xs leading-relaxed text-caution">
              This browser is blocking website storage, so signing in here will not stick. Open SAVO
              in its own tab instead of inside an embedded preview.
            </p>
          ) : null}

          {children}

          <p className="mt-8 text-center text-xs text-muted-foreground">
            Need help?{" "}
            <Link to="/support" className="font-medium text-ink underline underline-offset-4">
              Support
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

/** The heading block shared by sign-in, sign-up and recovery. */
export function AuthHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div>
      <h1 className="font-display text-[1.75rem] font-semibold leading-tight tracking-[-0.01em] text-ink">
        {title}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
    </div>
  );
}

export function SubmitButton({
  busy,
  label,
  busyLabel = "Working…",
}: {
  busy: boolean;
  label: string;
  busyLabel?: string;
}) {
  return (
    <Button type="submit" className="h-12 w-full text-[0.9375rem]" disabled={busy}>
      {busy ? <Loader2 className="size-4 animate-spin" /> : null}
      {busy ? busyLabel : label}
    </Button>
  );
}

/**
 * "Continue with Google", drawn by Google.
 *
 * Google's branding guidelines require their own rendered button for this
 * Identity Services flow, so the mark, the wording and the localisation are
 * Google's and everything around them is SAVO's. The button is mounted here
 * once the script and a fresh nonce are ready; while that happens — and while a
 * credential is being exchanged with Supabase — an overlay in SAVO's own type
 * holds the layout and says what is happening.
 */
export function GoogleSignInButton({
  busy,
  disabled,
  onCredential,
  onCancel,
  onUnavailable,
  blocked = false,
  onBlocked,
}: {
  busy: boolean;
  disabled?: boolean;
  onCredential: (credential: string, nonce: string) => void;
  onCancel: () => void;
  onUnavailable: (message: string) => void;
  /**
   * Refuse the attempt before Google opens at all. Google's popup is a separate
   * window, so a rule enforced after the credential arrives would let someone
   * pick an account and only then be told the terms were never accepted.
   */
  blocked?: boolean;
  onBlocked?: () => void;
}) {
  const holderRef = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "unavailable">("loading");
  // Bumped after every credential so the next attempt gets a new nonce instead
  // of replaying one Google has already spent.
  const [epoch, setEpoch] = useState(0);
  const awaitingRef = useRef(false);
  // Whether Google's button (its iframe) had focus, which is what makes a blur
  // a real sign-in attempt rather than a stray tab switch.
  const buttonFocusedRef = useRef(false);
  const buttonFocusedAtRef = useRef(0);
  // The width Google's button was rendered at, so a later reflow can rebuild it
  // instead of leaving it wider than the column it sits in.
  const usedWidthRef = useRef(0);

  // Callbacks live in refs, so a parent re-render never re-initialises Google.
  const onCredentialRef = useRef(onCredential);
  const onCancelRef = useRef(onCancel);
  const onUnavailableRef = useRef(onUnavailable);
  useEffect(() => {
    onCredentialRef.current = onCredential;
    onCancelRef.current = onCancel;
    onUnavailableRef.current = onUnavailable;
  }, [onCredential, onCancel, onUnavailable]);

  useEffect(() => {
    const container = holderRef.current;
    if (!container) return;
    let disposed = false;
    let observer: ResizeObserver | null = null;
    let unmountGoogle: (() => void) | null = null;
    setPhase("loading");

    void (async () => {
      try {
        const nonce = await createGoogleNonce();
        // Measured after a frame: the first layout pass can report the column
        // before the stylesheet has narrowed it, which renders Google's button
        // wider than the form.
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const measured = container.getBoundingClientRect().width;
        usedWidthRef.current = measured;
        unmountGoogle = await mountGoogleButton(container, {
          nonce,
          width: measured > 0 ? measured : 320,
          onCredential: (response) => {
            if (disposed) return;
            awaitingRef.current = false;
            setEpoch((value) => value + 1);
            if (!response.credential) {
              onCancelRef.current();
              return;
            }
            onCredentialRef.current(response.credential, nonce.raw);
          },
        });
        if (disposed) return;

        /**
         * Fonts and the grid settle after the first paint, and a phone can
         * rotate. Now that the button exists at a known width, rebuild it when
         * the column really changes; a few pixels of jitter is ignored so it
         * does not rebuild on every frame. The observer is attached only after
         * the mount, so its first reading is compared with a real width rather
         * than with the zero initial state.
         */
        observer = new ResizeObserver(() => {
          const next = container.getBoundingClientRect().width;
          if (next > 0 && Math.abs(next - usedWidthRef.current) > 8) setEpoch((value) => value + 1);
        });
        observer.observe(container);

        setPhase("ready");
      } catch (error) {
        if (disposed) return;
        setPhase("unavailable");
        onUnavailableRef.current(
          error instanceof Error ? error.message : "Google sign-in could not load.",
        );
      }
    })();

    return () => {
      disposed = true;
      observer?.disconnect();
      unmountGoogle?.();
      container.innerHTML = "";
      container.style.height = "";
    };
  }, [epoch]);

  /**
   * Google reports nothing when its popup closes, so a cancel has to be
   * inferred — but only a *plausible* one counts.
   *
   * The guard is which element had focus when the page lost it. Clicking
   * Google's button focuses its iframe inside this document before the popup
   * steals focus, so a blur that began there is a sign-in attempt whose result
   * never arrived. A blur that began in a form field, on the page background or
   * in another tab is just the person looking elsewhere, and saying "sign-in was
   * cancelled" for that would be a lie.
   */
  useEffect(() => {
    function handleFocusIn(event: FocusEvent) {
      const target = event.target;
      const ownButton =
        target instanceof HTMLIFrameElement && Boolean(holderRef.current?.contains(target));
      buttonFocusedRef.current = ownButton;
      if (ownButton) buttonFocusedAtRef.current = Date.now();
    }

    function armIfFromGoogle() {
      const active = document.activeElement;
      const ownButton = (element: Element | null) =>
        element instanceof HTMLIFrameElement && Boolean(holderRef.current?.contains(element));
      // The focus must have been on Google's own button, and recently: a blur
      // minutes later is somebody switching tabs, not an abandoned sign-in.
      const recent = Date.now() - buttonFocusedAtRef.current < 30_000;
      if (recent && (buttonFocusedRef.current || ownButton(active))) awaitingRef.current = true;
    }

    function settleAfterReturn() {
      if (!awaitingRef.current) return;
      // A credential that arrived in the same moment has already cleared this.
      window.setTimeout(() => {
        if (!awaitingRef.current) return;
        awaitingRef.current = false;
        // The attempt is spent; do not let this focus state arm the next blur.
        buttonFocusedRef.current = false;
        buttonFocusedAtRef.current = 0;
        onCancelRef.current();
      }, 1500);
    }

    function handleVisibility() {
      if (document.visibilityState === "hidden") armIfFromGoogle();
      else settleAfterReturn();
    }

    document.addEventListener("focusin", handleFocusIn);
    window.addEventListener("blur", armIfFromGoogle);
    window.addEventListener("focus", settleAfterReturn);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("focusin", handleFocusIn);
      window.removeEventListener("blur", armIfFromGoogle);
      window.removeEventListener("focus", settleAfterReturn);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  const overlay = busy || disabled || phase !== "ready";

  return (
    <div className="relative h-11 w-full">
      <div
        ref={holderRef}
        className="flex h-11 w-full items-center justify-center overflow-hidden"
        aria-hidden={overlay || undefined}
      />
      {blocked ? (
        <button
          type="button"
          onClick={() => onBlocked?.()}
          aria-label="Continue with Google"
          className="absolute inset-0 z-10 cursor-pointer rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        />
      ) : null}
      {overlay ? (
        <div
          className={cn(
            "absolute inset-0 flex items-center justify-center gap-2 rounded-md border border-border bg-background px-3 text-[0.9375rem] font-medium",
            busy ? "text-ink" : "text-muted-foreground",
          )}
          role={busy ? "status" : undefined}
          aria-live="polite"
        >
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          {busy
            ? "Signing in…"
            : phase === "loading"
              ? "Loading Google…"
              : phase === "unavailable"
                ? "Google sign-in unavailable"
                : "Continue with Google"}
        </div>
      ) : null}
    </div>
  );
}

/** The "or" rule between the Google button and the email form. */
export function AuthDivider({ label = "or use your email" }: { label?: string }) {
  return (
    <div className="my-6 flex items-center gap-3">
      <span aria-hidden className="h-px flex-1 bg-border" />
      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </span>
      <span aria-hidden className="h-px flex-1 bg-border" />
    </div>
  );
}

/**
 * The two policies every auth screen must make reachable.
 *
 * They are the same pages SAVO registers with Google as its privacy-policy and
 * terms URLs, and the same ones the sign-up checkbox links to — a person can
 * read what they are agreeing to before they have an account, which is the only
 * point at which the agreement is still optional.
 */
export function AuthLegalLinks({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        "mt-5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-muted-foreground",
        className,
      )}
    >
      <Link
        to="/legal/privacy"
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-4 hover:text-ink"
      >
        Privacy policy
      </Link>
      <span aria-hidden>·</span>
      <Link
        to="/legal/terms"
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-4 hover:text-ink"
      >
        Terms of service
      </Link>
    </p>
  );
}

/** Footer link row: switches mode or steps back. */
export function AuthSwitchLink({
  leading,
  to,
  linkLabel,
}: {
  leading: string;
  to: "/auth/login" | "/auth/signup" | "/auth/forgot-password";
  linkLabel: string;
}) {
  return (
    <p className="mt-6 text-sm text-muted-foreground">
      {leading}{" "}
      <Link
        to={to}
        className="font-medium text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink"
      >
        {linkLabel}
      </Link>
    </p>
  );
}
