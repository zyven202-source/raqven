import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Check, MinusCircle } from "lucide-react";

import { ClosingCta } from "@/components/marketing/Scene";
import { PageHero, SiteShell } from "@/components/marketing/SiteShell";
import { findSolution, solutionPath, SOLUTIONS } from "@/lib/solutions";
import { pageMeta, SITE_URL } from "@/lib/seo";

/**
 * One solution page.
 *
 * The content lives in `solutions.json` and is also written into a static HTML
 * file at build time by `scripts/prerender-solutions.mjs`, so a crawler that
 * never runs JavaScript receives the same heading, paragraphs and links a
 * visitor sees. Nothing on this page invents a capability: each one carries an
 * explicit line about what the product does not do.
 */

export const Route = createFileRoute("/solutions/$slug")({
  head: ({ params }) => {
    const solution = findSolution(params.slug);
    if (!solution) {
      return pageMeta({
        title: "SAVO solutions",
        description:
          "How SAVO handles inventory, the till, sales, expenses, customer credit and reports.",
        path: "/solutions",
        noindex: true,
      });
    }

    const base = pageMeta({
      title: solution.metaTitle,
      description: solution.metaDescription,
      path: solutionPath(solution.slug),
    });

    return {
      ...base,
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "SAVO", item: `${SITE_URL}/` },
              {
                "@type": "ListItem",
                position: 2,
                name: "Solutions",
                item: `${SITE_URL}/solutions`,
              },
              {
                "@type": "ListItem",
                position: 3,
                name: solution.navLabel,
                item: `${SITE_URL}${solutionPath(solution.slug)}`,
              },
            ],
          }),
        },
      ],
    };
  },
  component: SolutionPage,
});

function SolutionPage() {
  const { slug } = Route.useParams();
  const solution = findSolution(slug);

  if (!solution) {
    return (
      <SiteShell>
        <PageHero eyebrow="Solutions" title="That page is not here">
          <p>The solution pages are listed together. Pick the one that matches what you need.</p>
        </PageHero>
        <div className="mx-auto w-full max-w-3xl px-5 py-14">
          <Link
            to="/solutions"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-ink"
          >
            <ArrowLeft className="size-3.5" aria-hidden /> All solutions
          </Link>
        </div>
      </SiteShell>
    );
  }

  const related = solution.related
    .map((relatedSlug) => findSolution(relatedSlug))
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  return (
    <SiteShell>
      <PageHero eyebrow={solution.eyebrow} title={solution.h1}>
        <p>{solution.lead}</p>
      </PageHero>

      <article className="bg-background">
        <div className="mx-auto w-full max-w-3xl px-5 py-12 sm:py-16">
          <nav aria-label="Breadcrumb" className="mb-8 text-xs text-muted-foreground">
            <ol className="flex flex-wrap items-center gap-1.5">
              <li>
                <Link to="/" className="hover:text-ink">
                  SAVO
                </Link>
              </li>
              <li aria-hidden>/</li>
              <li>
                <Link to="/solutions" className="hover:text-ink">
                  Solutions
                </Link>
              </li>
              <li aria-hidden>/</li>
              <li className="text-ink-soft" aria-current="page">
                {solution.navLabel}
              </li>
            </ol>
          </nav>

          <div className="space-y-10">
            {solution.sections.map((section) => (
              <section key={section.heading}>
                <h2 className="font-display text-[1.5rem] leading-tight text-foreground sm:text-[1.75rem]">
                  {section.heading}
                </h2>
                <p className="mt-3 text-[0.9375rem] leading-relaxed text-muted-foreground">
                  {section.body}
                </p>
                <ul className="mt-4 space-y-2">
                  {section.points.map((point) => (
                    <li key={point} className="flex items-start gap-2.5 text-sm text-foreground/85">
                      <Check className="mt-0.5 size-4 shrink-0 text-positive" aria-hidden />
                      {point}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          <div className="mt-10 rounded-2xl border border-border bg-card p-5">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink">
              <MinusCircle className="size-4 text-caution" aria-hidden />
              What it does not do
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{solution.honest}</p>
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to="/guest"
              className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-background"
            >
              Try the guest preview
              <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link
              to="/auth/signup"
              className="inline-flex h-11 items-center rounded-full border border-border bg-card px-5 text-sm font-medium text-ink"
            >
              Open your shop
            </Link>
          </div>

          {related.length > 0 ? (
            <section className="mt-12 border-t border-border pt-8">
              <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Also part of SAVO
              </h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {related.map((entry) => (
                  <Link
                    key={entry.slug}
                    to={solutionPath(entry.slug)}
                    className="group rounded-xl border border-border bg-card p-4 transition-colors hover:border-ink/25"
                  >
                    <p className="font-medium text-ink">{entry.navLabel}</p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {entry.lead}
                    </p>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          <nav aria-label="All solutions" className="mt-10 text-sm">
            <Link
              to="/solutions"
              className="inline-flex items-center gap-1.5 text-ink-soft hover:text-ink"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              All {SOLUTIONS.length} solutions
            </Link>
          </nav>
        </div>
      </article>

      <ClosingCta
        title="See the whole workspace."
        description="Every screen these pages describe is in the app — and the guest preview walks through it with a sample shop."
        secondary={{ to: "/features", label: "See all features" }}
      />
    </SiteShell>
  );
}
