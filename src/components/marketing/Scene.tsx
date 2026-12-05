import { Link } from "@tanstack/react-router";
import { Banknote, Boxes, HandCoins, ReceiptText, ScanLine } from "lucide-react";

/**
 * The public site's artwork.
 *
 * **What this is not.** It is not a screenshot with invented numbers in it. This
 * product has real shops with real figures, and a marketing page that draws a
 * fake "KSh 48,320 today" is a lie a shopkeeper can check in one tap once they
 * sign up. So the composition shows the *shape* of the product — a till, a
 * receipt, a stock row — and labels the parts instead of inventing values.
 *
 * **How it is built.** Plain shapes and hairlines in the brand palette. Nothing
 * is an image, so it is sharp at any size, costs no request and inherits the
 * design tokens.
 */
export function TillScene() {
  return (
    <div className="relative mx-auto w-full max-w-md lg:max-w-none" aria-hidden>
      {/* The till. */}
      <div className="relative rounded-2xl border border-border bg-card p-5 shadow-[var(--depth-3)]">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            <ScanLine className="size-3.5 text-[var(--brand-accent)]" />
            Point of sale
          </span>
          <span className="rounded-full border border-[var(--brand-accent)]/30 px-2.5 py-1 text-[10px] font-medium text-[var(--brand-accent)]">
            Ready
          </span>
        </div>

        <ul className="mt-5 space-y-2">
          {[
            { icon: Boxes, label: "Product added to the basket", note: "scanned" },
            { icon: Banknote, label: "Cash · Card · Mobile money · Credit", note: "payment" },
            { icon: HandCoins, label: "Credit sale becomes a debtor", note: "balance" },
          ].map((row) => (
            <li
              key={row.label}
              className="flex items-center gap-3 rounded-lg border border-border bg-background px-3 py-2.5"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-secondary text-foreground">
                <row.icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1 text-[13px] leading-snug text-foreground">
                {row.label}
              </span>
              <span className="shrink-0 text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                {row.note}
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-5 flex items-center justify-between rounded-lg bg-primary px-3.5 py-3 text-primary-foreground">
          <span className="text-[13px] font-semibold">Take payment</span>
          <span className="text-[11px] font-medium opacity-60">one tap</span>
        </div>
      </div>

      {/* The receipt the sale leaves behind. */}
      <div className="mt-3 w-full rounded-xl border border-border bg-card p-3.5 sm:-mt-6 sm:ml-6 sm:w-44 sm:-rotate-2">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          <ReceiptText className="size-3" />
          Receipt
        </div>
        <div className="mt-3 space-y-1.5">
          {[64, 78, 52, 70].map((width, index) => (
            <span
              key={width}
              className="block h-1.5 rounded-sm bg-[var(--sand)]"
              style={{ width: `${width}%`, opacity: 1 - index * 0.17 }}
            />
          ))}
        </div>
        <div className="mt-3 border-t border-dashed border-border pt-2 text-[9px] uppercase tracking-[0.16em] text-muted-foreground">
          Shop copy
        </div>
      </div>

      {/* Stock, behind the till: depth without noise. */}
      <div className="absolute -right-3 -top-12 hidden w-36 rotate-2 rounded-xl border border-border bg-[var(--surface-warm)] p-3 sm:block">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--brand-accent)]">
          <Boxes className="size-3" /> Stock
        </div>
        <div className="mt-2.5 space-y-1.5">
          <span className="block h-1.5 w-4/5 rounded-sm bg-[var(--brand-accent)]/50" />
          <span className="block h-1.5 w-3/5 rounded-sm bg-[var(--brand-accent)]/30" />
          <span className="block h-1.5 w-2/3 rounded-sm bg-[var(--brand-accent)]/20" />
        </div>
      </div>
    </div>
  );
}

/** A closing band: one sentence, one action, on the espresso ground. */
export function ClosingCta({
  title,
  description,
  primary = { to: "/auth/signup", label: "Open your shop" },
  secondary = { to: "/features", label: "See what's inside" },
}: {
  title: string;
  description: string;
  primary?: { to: string; label: string };
  secondary?: { to: string; label: string };
}) {
  return (
    <section className="bg-[var(--espresso)] text-cream">
      <div className="mx-auto w-full max-w-3xl px-5 py-20 text-center sm:py-24">
        <span aria-hidden className="mx-auto block h-px w-10 bg-[var(--brand-accent)]" />
        <h2 className="mt-8 text-balance-tight font-display text-3xl font-semibold leading-[1.1] tracking-[-0.02em] sm:text-[2.75rem]">
          {title}
        </h2>
        <p className="mx-auto mt-5 max-w-md text-[0.9375rem] leading-relaxed text-cream/60">
          {description}
        </p>
        <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            to={primary.to}
            className="inline-flex h-12 items-center justify-center rounded-full bg-[var(--sand)] px-7 text-[0.9375rem] font-semibold text-[var(--espresso)] transition-colors hover:bg-cream"
          >
            {primary.label}
          </Link>
          <Link
            to={secondary.to}
            className="inline-flex h-12 items-center justify-center rounded-full border border-cream/25 px-7 text-[0.9375rem] font-medium text-cream transition-colors hover:border-cream/60"
          >
            {secondary.label}
          </Link>
        </div>
      </div>
    </section>
  );
}
