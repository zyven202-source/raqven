import { Link } from "@tanstack/react-router";
import { ArrowRight, Menu, X } from "lucide-react";
import { useEffect, useState } from "react";

import { Logo } from "@/components/brand/Logo";
import { BUSINESS_DETAILS, CONTACT_PHONE } from "@/config/legal";
import { cn } from "@/lib/utils";

/**
 * The public site's frame: one navigation bar, one footer, on every page.
 *
 * **Why a shell rather than a layout route.** The landing page, features, about,
 * support and pricing all need the same bar and the same footer. A component
 * keeps the markup visible in the page that uses it (so a page can still choose
 * its own hero), while a route layout would have forced a shared `<Outlet />`
 * and a second place to look when a link is wrong.
 *
 * **The bar.** Warm parchment, one hairline, espresso wordmark: it is a page
 * header, not a floating object, so it is flat and always readable. It sticks,
 * and scrolling only deepens the hairline — no colour shift, no blur.
 *
 * **The menu.** A disclosure, not a modal: it opens beneath the bar, closes on
 * Escape or on navigation, and `aria-expanded`/`aria-controls` say what it is.
 * No focus trap, because nothing is trapped — the page stays available.
 */

const NAV_LINKS = [
  { to: "/market", label: "Marketplace" },
  { to: "/features", label: "Features" },
  { to: "/solutions", label: "Solutions" },
  { to: "/pricing", label: "Pricing" },
  { to: "/about", label: "About" },
  { to: "/support", label: "Support" },
] as const;

export function SiteShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <SiteNav />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

export function SiteNav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header
      className={cn(
        "sticky top-0 z-50 bg-background pt-[env(safe-area-inset-top)]",
        scrolled ? "border-b border-border" : "border-b border-transparent",
      )}
    >
      <div className="mx-auto flex h-[4.5rem] w-full max-w-6xl items-center justify-between gap-4 px-5">
        <Link to="/" aria-label="SAVO home" className="shrink-0">
          <Logo />
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-7 md:flex">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="text-[13px] font-medium text-foreground/70 transition-colors hover:text-foreground"
              activeProps={{ className: "text-foreground" }}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <Link
            to="/auth/login"
            className="text-[13px] font-medium text-foreground/70 transition-colors hover:text-foreground"
          >
            Sign in
          </Link>
          <Link
            to="/auth/signup"
            className="group inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition-colors hover:bg-[var(--brand-accent)]"
          >
            Open your shop
            <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="site-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          className="grid size-11 place-items-center rounded-full text-foreground transition-colors hover:bg-secondary md:hidden"
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>

      {open ? (
        <div id="site-menu" className="border-t border-border bg-background md:hidden">
          <nav aria-label="Mobile" className="mx-auto flex w-full max-w-6xl flex-col px-4 py-3">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => setOpen(false)}
                className="border-b border-border/70 py-3 text-[15px] font-medium text-foreground/80 last:border-0"
                activeProps={{ className: "text-foreground" }}
              >
                {link.label}
              </Link>
            ))}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Link
                to="/auth/login"
                onClick={() => setOpen(false)}
                className="grid h-11 place-items-center rounded-full border border-border text-sm font-medium text-foreground"
              >
                Sign in
              </Link>
              <Link
                to="/auth/signup"
                onClick={() => setOpen(false)}
                className="grid h-11 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
              >
                Open your shop
              </Link>
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}

/**
 * The page's opening band.
 *
 * Every public page starts on the same warm ground with the same composition
 * rules — a bronze eyebrow, one `<h1>` in Fraunces, a short paragraph, then
 * whatever the page needs. Repeating it is the point: it is what makes the
 * pages feel like one site rather than six templates.
 */
export function PageHero({
  eyebrow,
  title,
  children,
  aside,
}: {
  eyebrow: string;
  title: React.ReactNode;
  children?: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <section className="border-b border-border bg-background">
      <div
        className={cn(
          "mx-auto w-full max-w-6xl px-5 pb-14 pt-12 sm:pb-20 sm:pt-16",
          aside ? "grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr]" : "",
        )}
      >
        <div className={aside ? "" : "max-w-2xl"}>
          <p className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-[var(--brand-accent)]">
            <span aria-hidden className="h-px w-8 bg-[var(--brand-accent)]" />
            {eyebrow}
          </p>
          <h1 className="mt-5 text-balance-tight font-display text-[2.35rem] font-semibold leading-[1.03] tracking-[-0.025em] text-foreground sm:text-6xl">
            {title}
          </h1>
          {children ? (
            <div className="mt-6 max-w-xl text-[1.0625rem] leading-relaxed text-muted-foreground">
              {children}
            </div>
          ) : null}
        </div>
        {aside ? <div className="min-w-0">{aside}</div> : null}
      </div>
    </section>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-auto bg-[var(--espresso)] text-cream">
      <div className="mx-auto w-full max-w-6xl px-5 py-14">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Logo tone="light" showTagline />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-cream/60">
              Sales, inventory, expenses and customer accounts in one calm workspace, for
              independent retail businesses.
            </p>
          </div>

          <FooterColumn
            title="Product"
            links={[
              { to: "/market", label: "Marketplace" },
              { to: "/features", label: "Features" },
              { to: "/solutions", label: "Solutions" },
              { to: "/pricing", label: "Pricing" },
              { to: "/release-notes", label: "Release notes" },
              { to: "/guest", label: "Guest preview" },
              { to: "/auth/signup", label: "Open your shop" },
              { to: "/auth/login", label: "Sign in" },
            ]}
          />
          <FooterColumn
            title="Company"
            links={[
              { to: "/about", label: "About" },
              { to: "/support", label: "Support" },
            ]}
          />
          <FooterColumn
            title="Legal"
            links={[
              { to: "/legal/privacy", label: "Privacy" },
              { to: "/legal/terms", label: "Terms" },
              { to: "/legal/refunds", label: "Refunds" },
            ]}
          />
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-cream/15 pt-6 text-sm text-cream/55 sm:flex-row sm:items-center sm:justify-between">
          <p>
            &copy; {new Date().getFullYear()} {BUSINESS_DETAILS.tradingName}
          </p>
          <nav aria-label="Contact" className="flex flex-wrap gap-x-6 gap-y-2">
            <a href={`mailto:${BUSINESS_DETAILS.contactEmail}`} className="hover:text-cream">
              {BUSINESS_DETAILS.contactEmail}
            </a>
            <a href={`tel:${CONTACT_PHONE}`} className="hover:text-cream">
              {CONTACT_PHONE.replace(/^(\d{4})(\d{3})(\d{3})$/, "$1 $2 $3")}
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({
  title,
  links,
}: {
  title: string;
  links: readonly { to: string; label: string }[];
}) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--sand)]/70">
        {title}
      </p>
      <ul className="mt-4 space-y-2.5 text-sm">
        {links.map((link) => (
          <li key={link.to + link.label}>
            <Link to={link.to} className="text-cream/70 transition-colors hover:text-cream">
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
