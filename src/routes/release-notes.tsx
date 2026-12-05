import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowRight, Loader2, Megaphone, Sparkles, Wrench } from "lucide-react";

import { PageHero, SiteShell } from "@/components/marketing/SiteShell";
import { fetchReleaseNotes, type ReleaseNote } from "@/lib/release-notes";
import { formatDate } from "@/lib/format";
import { pageMeta } from "@/lib/seo";

/**
 * What's new.
 *
 * Every entry here was published after its deployment was live and checked,
 * from the commit history of that release — the same list the in-app bell
 * announces. An update that was not shipped does not appear, and a release that
 * has already been announced is not repeated.
 */

export const Route = createFileRoute("/release-notes")({
  head: () =>
    pageMeta({
      title: "SAVO release notes — what changed, and when",
      description:
        "Every SAVO update that has gone live, described from the changes it actually made: new features, fixes and improvements, with the version and date.",
      path: "/release-notes",
    }),
  component: ReleaseNotesPage,
});

function ReleaseNotesPage() {
  const [releases, setReleases] = useState<ReleaseNote[] | null>(null);

  useEffect(() => {
    let active = true;
    void fetchReleaseNotes().then((notes) => {
      if (active) setReleases(notes);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <SiteShell>
      <PageHero eyebrow="Release notes" title="What changed, and when.">
        <p>
          SAVO publishes a note after an update is live, not before. Each one is written from the
          changes that release actually made, and the same list appears in the notification bell
          inside the app.
        </p>
      </PageHero>

      <section className="bg-background">
        <div className="mx-auto w-full max-w-3xl px-5 py-12 sm:py-16">
          {releases === null ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Reading the release list…
            </div>
          ) : releases.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-6">
              <Megaphone className="size-5 text-muted-foreground" aria-hidden />
              <p className="mt-3 text-sm font-medium text-ink">
                No release note has been published yet.
              </p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                SAVO only announces an update once it is deployed and checked, and this page is
                built from that published list. Nothing is listed here speculatively.
              </p>
            </div>
          ) : (
            <ol className="space-y-8">
              {releases.map((release) => (
                <li key={release.version}>
                  <article className="rounded-2xl border border-border bg-card p-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h2 className="font-display text-xl text-foreground">{release.title}</h2>
                      <p className="text-xs text-muted-foreground">
                        <span className="font-mono">{release.version}</span> ·{" "}
                        <time dateTime={release.published_at}>
                          {formatDate(release.published_at)}
                        </time>
                      </p>
                    </div>

                    {release.summary ? (
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {release.summary}
                      </p>
                    ) : null}

                    {release.highlights.length > 0 ? (
                      <div className="mt-4">
                        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink-soft">
                          <Sparkles className="size-3.5" aria-hidden /> New and improved
                        </p>
                        <ul className="mt-2 space-y-1.5 text-sm text-foreground/85">
                          {release.highlights.map((item) => (
                            <li key={item} className="flex items-start gap-2">
                              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-positive" />
                              {item}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {release.fixes.length > 0 ? (
                      <div className="mt-4">
                        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink-soft">
                          <Wrench className="size-3.5" aria-hidden /> Fixed
                        </p>
                        <ul className="mt-2 space-y-1.5 text-sm text-foreground/85">
                          {release.fixes.map((item) => (
                            <li key={item} className="flex items-start gap-2">
                              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-caution" />
                              {item}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </article>
                </li>
              ))}
            </ol>
          )}

          <div className="mt-10 flex flex-wrap gap-3 border-t border-border pt-8">
            <Link
              to="/guest"
              className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-background"
            >
              Try the guest preview
              <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link
              to="/features"
              className="inline-flex h-11 items-center rounded-full border border-border bg-card px-5 text-sm font-medium text-ink"
            >
              See what SAVO does
            </Link>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
