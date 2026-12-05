import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Boxes,
  HandCoins,
  ReceiptText,
  ScanLine,
  TrendingUp,
  Wallet,
} from "lucide-react";

import { ClosingCta } from "@/components/marketing/Scene";
import { PageHero, SiteShell } from "@/components/marketing/SiteShell";
import { SOLUTIONS, solutionPath } from "@/lib/solutions";
import { pageMeta } from "@/lib/seo";

/**
 * The index of the solution pages.
 *
 * It exists for two reasons: a visitor who searched for one of these jobs can
 * see that SAVO covers all of them, and every solution page is linked from a
 * crawlable page rather than only from the sitemap.
 */

const ICONS: Record<string, typeof Boxes> = {
  "inventory-management": Boxes,
  "point-of-sale": ScanLine,
  "sales-tracking": ReceiptText,
  "expense-management": Wallet,
  "debtor-management": HandCoins,
  "business-reports": TrendingUp,
};

export const Route = createFileRoute("/solutions/")({
  head: () =>
    pageMeta({
      title: "Solutions — how shops use SAVO",
      description:
        "How SAVO handles inventory, the till, sales history, expenses, customer credit and reports — one page for each job, with what it does and what it deliberately does not.",
      path: "/solutions",
    }),
  component: SolutionsIndexPage,
});

function SolutionsIndexPage() {
  return (
    <SiteShell>
      <PageHero
        eyebrow="Solutions"
        title={
          <>
            The jobs a shop does,
            <br className="hidden sm:block" /> one page each.
          </>
        }
      >
        <p>
          Each page takes one part of running a shop — the shelf, the counter, the day&rsquo;s
          numbers, the money owed — and says exactly how SAVO handles it, including what it refuses
          to pretend.
        </p>
      </PageHero>

      <section className="bg-background">
        <div className="mx-auto w-full max-w-6xl px-5 py-14">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {SOLUTIONS.map((solution) => {
              const Icon = ICONS[solution.slug] ?? Boxes;
              return (
                <Link
                  key={solution.slug}
                  to={solutionPath(solution.slug)}
                  className="group flex flex-col rounded-2xl border border-border bg-card p-5 transition-colors hover:border-ink/25"
                >
                  <span className="grid size-10 place-items-center rounded-full bg-sunken text-ink-soft">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <h2 className="mt-4 font-display text-xl text-foreground">{solution.navLabel}</h2>
                  <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">
                    {solution.metaDescription}
                  </p>
                  <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-ink">
                    Read the page
                    <ArrowRight
                      className="size-3.5 transition-transform group-hover:translate-x-0.5"
                      aria-hidden
                    />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <ClosingCta
        title="Try it before you sign up."
        description="A guest preview walks through the workspace with a sample shop — no account, and nothing saved."
        secondary={{ to: "/features", label: "See all features" }}
      />
    </SiteShell>
  );
}
