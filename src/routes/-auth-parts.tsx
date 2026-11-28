import { Link } from "@tanstack/react-router";
import { Loader2, Lock, Receipt, ShieldCheck } from "lucide-react";

import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { useStorageAvailable } from "@/hooks/useStorageAvailable";
import { cn } from "@/lib/utils";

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
 * because it is the one the project's Supabase Auth actually has enabled once
 * the owner adds the OAuth client — and the button says what it does.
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
 * The Google mark, at the size and contrast Google's button guidelines ask for.
 * Drawn inline so the button carries no third-party request and no icon-font
 * dependency — a sign-in screen should not need another origin to paint.
 */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-[18px] shrink-0" aria-hidden focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

/**
 * "Continue with Google". A real button, not a link, so the disabled and busy
 * states are visible and a double tap during the redirect cannot start two
 * authorizations.
 */
export function GoogleSignInButton({
  busy,
  disabled,
  onClick,
  label = "Continue with Google",
}: {
  busy: boolean;
  disabled?: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      className="h-12 w-full gap-2.5 text-[0.9375rem] font-medium"
      onClick={onClick}
      disabled={busy || disabled}
      aria-busy={busy || undefined}
    >
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <GoogleMark />}
      {busy ? "Opening Google…" : label}
    </Button>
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
