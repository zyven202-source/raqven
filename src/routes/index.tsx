import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Banknote, Boxes, Check, HandCoins, ShieldCheck, Store } from "lucide-react";

import { ClosingCta } from "@/components/marketing/Scene";
import { PHOTOGRAPHY, creditLine } from "@/lib/photography";
import { SiteShell } from "@/components/marketing/SiteShell";
import { PAGE_BODY, SectionHeading } from "@/components/marketing/Sections";
import { HOME_EYEBROW, HOME_HEADLINE, HOME_META, SITE_URL, webApplicationJsonLd } from "@/lib/seo";

/*
 * Real captures of the deployed application at 412×728, taken with the shop's
 * header cropped off so the screen — not a test shop's name — is what a visitor
 * sees. They are deliberately unretouched: the same rows, the same empty states
 * and the same numbers the app shows.
 */
const SCREEN_SHOTS = [
  "/showcase/showcase-pos.png",
  "/showcase/showcase-stock.png",
  "/showcase/showcase-debtors.png",
  "/showcase/showcase-reports.png",
] as const;

const GALLERY = [
  { src: "/showcase/showcase-pos.png", label: "Point of sale", note: "Till" },
  { src: "/showcase/showcase-stock.png", label: "Stock", note: "Inventory" },
  { src: "/showcase/showcase-reports.png", label: "Reports", note: "Period" },
  { src: "/showcase/showcase-debtors.png", label: "Customer accounts", note: "Credit" },
  { src: "/showcase/showcase-sales.png", label: "Transactions", note: "Sales" },
  { src: "/showcase/showcase-overview.png", label: "Business overview", note: "Home" },
] as const;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [...HOME_META],
    /*
      Structured data is emitted from `head()` rather than from a `<script>`
      tag in the component, and it goes in `scripts` rather than `meta`.

      Both choices are forced by how this app builds. It prerenders a static
      shell, and that shell carries the `head()` descriptors but **not** the
      route's rendered markup — a `<script>` written inside the route component
      would only exist after JavaScript ran, which is no use to a crawler that
      does not execute it. And the router types `head().meta` as React `<meta>`
      props, where the `script:ld+json` descriptor does not fit; `head().scripts`
      maps to `headScripts`, which is rendered by one shared function for the
      prerender and for the client, so the tag in the static HTML and the tag
      React hydrates are the same element by construction.

      The JSON has to arrive as a string `children`, not as a
      `dangerouslySetInnerHTML` attribute. The router renders a src-less head
      script only when `children` is a string, so the attribute form is dropped
      in silence — no tag in the HTML, no error anywhere.
    */
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify(webApplicationJsonLd()),
      },
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}/` }],
  }),
  component: Landing,
});

/**
 * The public home page.
 *
 * **The photograph.** A real, licensed shop interior — a ceramics and homeware
 * store lit by a single paper lantern — sits beside the copy rather than behind
 * it. On parchment the warm light reads as the subject, and the type keeps the
 * full contrast of the page instead of sitting on a scrim.
 *
 * The photograph is a real boutique interior by Clark Street Mercantile on
 * Unsplash, used under the Unsplash License. Its source page is recorded in
 * `src/lib/photography.ts` and the credit is shown beside it, because a
 * photograph is somebody's work.
 *
 * **Nothing here invents a number.** No customer counts, no testimonials, no
 * fake dashboard figures. Every claim below is a property of the code.
 */
function Landing() {
  return (
    <SiteShell>
      {/* ------------------------------------------------------------ opening */}
      <section className="border-b border-border bg-background">
        <div className="mx-auto grid w-full max-w-6xl gap-12 px-5 pb-16 pt-12 sm:pt-16 lg:grid-cols-[1.02fr_0.98fr] lg:items-center lg:pb-24 lg:pt-20">
          <div>
            <p className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-[var(--brand-accent)]">
              <span aria-hidden className="h-px w-8 bg-[var(--brand-accent)]" />
              {HOME_EYEBROW}
            </p>
            <h1 className="mt-6 text-balance-tight font-display text-[2.75rem] font-semibold leading-[0.98] tracking-[-0.03em] text-foreground sm:text-[4.25rem]">
              {HOME_HEADLINE}
            </h1>
            <p className="mt-6 max-w-md text-[1.0625rem] leading-relaxed text-muted-foreground">
              Manage sales, inventory, expenses and customer accounts in one connected workspace —
              from the counter, the stockroom or wherever the day takes you.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link
                to="/auth/signup"
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-6 text-[0.9375rem] font-semibold text-primary-foreground transition-colors hover:bg-[var(--brand-accent)]"
              >
                Start free
                <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
              <Link
                to="/features"
                className="inline-flex h-12 items-center justify-center rounded-full border border-border px-6 text-[0.9375rem] font-medium text-foreground transition-colors hover:border-[var(--brand-accent)]"
              >
                See how it works
              </Link>
            </div>
            <p className="mt-5 text-[13px] text-muted-foreground">
              No subscription, no trial clock, no card.
            </p>
          </div>

          <figure className="relative">
            <div className="overflow-hidden rounded-2xl border border-border">
              <img
                src={PHOTOGRAPHY.hero.src}
                alt={PHOTOGRAPHY.hero.alt}
                width={PHOTOGRAPHY.hero.width}
                height={PHOTOGRAPHY.hero.height}
                fetchPriority="high"
                decoding="async"
                className="aspect-[4/3] w-full object-cover sm:aspect-[5/4]"
                style={{ objectPosition: PHOTOGRAPHY.hero.focal }}
              />
            </div>
            <figcaption className="mt-3 flex items-center justify-between gap-4 text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              <span>A shop, kept in order</span>
              <a
                href="https://unsplash.com/photos/cozy-shop-interior-with-shelves-and-warm-lighting-uGPIn14r0GM"
                target="_blank"
                rel="noopener noreferrer"
                className="underline-offset-2 hover:text-foreground hover:underline"
              >
                {creditLine(PHOTOGRAPHY.hero)}
              </a>
            </figcaption>
          </figure>
        </div>
      </section>

      {/* ------------------------------------------------------------- promise */}
      <section className="border-b border-border">
        <div className="mx-auto grid w-full max-w-6xl gap-x-8 gap-y-4 px-5 py-7 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Store, label: "For shops of any size" },
            { icon: Banknote, label: "Sell from any device" },
            { icon: Boxes, label: "A stock ledger, not a guess" },
            { icon: ShieldCheck, label: "One shop, one set of books" },
          ].map((item) => (
            <div key={item.label} className="flex items-center gap-3 text-sm text-foreground/80">
              <item.icon className="size-4 shrink-0 text-[var(--brand-accent)]" aria-hidden />
              {item.label}
            </div>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------ the day's work */}
      <section className="bg-background">
        <div className="mx-auto w-full max-w-6xl px-5 py-16 sm:py-24">
          <SectionHeading
            eyebrow="A day at the counter"
            title="The order things happen in is the order they happen in the business."
            description="SAVO follows the working day rather than asking the business to follow the software. Each step below is a screen that already exists."
          />

          <ol className="mt-14 border-t border-border">
            {PAGE_BODY.map((step, index) => (
              <li key={step.title} className="border-b border-border">
                <div
                  className={`grid gap-8 py-10 sm:py-12 lg:grid-cols-2 lg:gap-16 ${
                    index % 2 === 1 ? "lg:[&>figure]:order-1" : ""
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[10px] tabular-nums tracking-[0.16em] text-[var(--brand-accent)]">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span aria-hidden className="h-px w-5 bg-border" />
                      <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                        {step.screen} · {step.time}
                      </span>
                    </div>
                    <h3 className="mt-4 max-w-md font-display text-[1.75rem] font-semibold leading-[1.12] tracking-[-0.02em] text-foreground sm:text-[2.15rem]">
                      {step.title}
                    </h3>
                    <p className="mt-4 max-w-md text-[0.9375rem] leading-relaxed text-muted-foreground">
                      {step.body}
                    </p>
                    <ul className="mt-6 space-y-2.5 border-t border-border pt-5">
                      {step.points.map((point) => (
                        <li
                          key={point}
                          className="flex items-start gap-2.5 text-sm text-foreground/85"
                        >
                          <Check
                            className="mt-0.5 size-4 shrink-0 text-[var(--brand-accent)]"
                            aria-hidden
                          />
                          {point}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-5 max-w-md text-[11px] leading-relaxed text-muted-foreground">
                      {step.caption}
                    </p>
                  </div>

                  <figure className="min-w-0">
                    <div className="overflow-hidden rounded-xl border border-border bg-[var(--surface-warm)] p-5 sm:p-8">
                      <img
                        src={SCREEN_SHOTS[index] ?? SCREEN_SHOTS[0]}
                        alt={`SAVO ${step.screen} screen`}
                        width={412}
                        height={728}
                        loading="lazy"
                        decoding="async"
                        className="mx-auto block w-full max-w-[15rem] rounded-md border border-border"
                      />
                    </div>
                  </figure>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* -------------------------------------------------------------- proof */}
      <section className="border-y border-border bg-[var(--surface-warm)]/60">
        <div className="mx-auto w-full max-w-6xl px-5 py-16 sm:py-24">
          <SectionHeading
            eyebrow="Numbers you can defend"
            title="Every figure can be traced back to what caused it."
            description="Not a dashboard that looks busy — a record that answers the question a business owner actually asks: why is this number what it is?"
          />
          <div className="mt-12 grid gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-3">
            {[
              {
                icon: Boxes,
                title: "Stock explains itself",
                body: "Each unit that moves leaves a reason — a sale, a delivery, a count, a return. When a count looks wrong, the history says why.",
              },
              {
                icon: HandCoins,
                title: "Credit is a balance, not a note",
                body: "A credit sale creates a customer balance. Part payments and repayments update it, and the original sale stays attached.",
              },
              {
                icon: Banknote,
                title: "Expenses sit beside takings",
                body: "Rent, transport, packaging. The period's result is worked out with what was spent, not just what came in.",
              },
            ].map((card) => (
              <div key={card.title} className="bg-card p-7">
                <card.icon className="size-5 text-[var(--brand-accent)]" aria-hidden />
                <h3 className="mt-5 text-base font-semibold text-foreground">{card.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{card.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- free plan */}
      <section className="bg-background">
        <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-5 py-16 sm:py-24 lg:grid-cols-[1fr_0.85fr]">
          <div>
            <SectionHeading
              eyebrow="Pricing"
              title="One account. Nothing to upgrade."
              description="Sales, inventory, customer accounts, expenses, receipts, staff access and reports all work on the free account. There is no paid tier to be sold later."
            />
            <Link
              to="/pricing"
              className="mt-7 inline-flex items-center gap-2 border-b border-[var(--brand-accent)]/40 pb-1 text-sm font-semibold text-foreground transition-colors hover:border-[var(--brand-accent)]"
            >
              What&rsquo;s included
              <ArrowRight className="size-4" />
            </Link>
          </div>
          <div className="rounded-2xl border border-border bg-card p-8">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--brand-accent)]">
              SAVO
            </p>
            <p className="mt-4 font-display text-5xl font-semibold tracking-[-0.02em] text-foreground">
              Free
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              No card, no trial, no subscription.
            </p>
            <ul className="mt-7 space-y-3 border-t border-border pt-6 text-sm text-foreground/85">
              {[
                "Unlimited sales and products",
                "Inventory, customer accounts and expenses",
                "Receipts and CSV reports",
                "Staff access codes with roles",
                "SAVO AI included",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-[var(--brand-accent)]"
                    aria-hidden
                  />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <ClosingCta
        title="Run your business with greater clarity."
        description="Open an account, add a few products and record the first sale. SAVO keeps the stock, the balances and the numbers from there."
      />

      {/* ------------------------------------------------- real product screens */}
      <section className="border-t border-border bg-background py-16 sm:py-24">
        <div className="mx-auto w-full max-w-6xl px-5">
          <SectionHeading
            eyebrow="The real app"
            title="The same screens you get on day one."
            description="Captured from the running application on a phone: the till, the stock ledger, reports, customer balances, transactions and the day's overview. Not illustrations, and no invented figures."
          />

          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {GALLERY.map((shot, index) => (
              <figure
                key={shot.src}
                /* Phones get three screens, not six: six full-height captures
                   put another four thousand pixels between a reader and the
                   footer, and the first three already make the point. */
                className={`overflow-hidden rounded-xl border border-border bg-card ${
                  index > 2 ? "hidden sm:block" : ""
                }`}
              >
                <div className="flex items-baseline justify-between gap-3 border-b border-border px-4 py-3">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-foreground/70">
                    {shot.label}
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                    {shot.note}
                  </span>
                </div>
                <img
                  src={shot.src}
                  alt={`SAVO ${shot.label} screen`}
                  width={412}
                  height={728}
                  loading="lazy"
                  decoding="async"
                  className="block w-full"
                />
              </figure>
            ))}
          </div>
          <p className="mt-6 text-[11px] text-muted-foreground">
            Screens captured from the guest preview of the running application, with its sample shop
            — the demo banner is visible in each one because nothing here is a mock-up. Photograph
            above:{` ${creditLine(PHOTOGRAPHY.hero)}`}
          </p>
        </div>
      </section>
    </SiteShell>
  );
}
