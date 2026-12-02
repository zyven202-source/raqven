import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  Loader2,
  Megaphone,
  Rocket,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { LoadingState, StateBlock } from "@/components/app/AppChrome";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  useAudienceSize,
  usePublishRelease,
  usePublishedReleases,
  useRecentFanouts,
  useSendFanout,
} from "@/hooks/useAdminComms";
import { fetchIsPlatformAdmin } from "@/services/analytics.service";
import { BUILD_ID } from "@/lib/build";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Platform console → Releases.
 *
 * Two ways to reach people, both writing through functions that re-check
 * `app.platform_admins`:
 *
 *   * a release note, which records the version and sends one `release`
 *     notification per account (deduplicated by version);
 *   * a one-off announcement, fanned out to every existing account with a
 *     dedupe key minted for that one send.
 *
 * The page never invents copy. A release title and its bullets are what the
 * person typed; the count under the announcement form is the database's count.
 */

export const Route = createFileRoute("/_authenticated/admin/releases")({
  head: () => ({ meta: [{ title: "SAVO — Releases and announcements" }] }),
  component: AdminReleasesPage,
});

function AdminReleasesPage() {
  const access = useQuery({
    queryKey: ["platform-admin"],
    queryFn: fetchIsPlatformAdmin,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  if (access.isLoading) return <LoadingState label="Checking access…" />;

  if (!access.data) {
    return (
      <div className="min-h-screen bg-background">
        <ConsoleHeader />
        <main className="mx-auto w-full max-w-3xl px-4 py-10">
          <StateBlock
            icon={<ShieldAlert className="size-5" aria-hidden />}
            title="Not available"
            body="Releases and announcements are limited to the platform owner. Your shop workspace is unaffected."
            action={
              <Button asChild variant="outline">
                <Link to="/dashboard">Back to my shops</Link>
              </Button>
            }
          />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <ConsoleHeader />
      <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 sm:py-8">
        <ReleaseForm />
        <FanoutForm />
        <History />
      </main>
    </div>
  );
}

function ConsoleHeader() {
  return (
    <header className="border-b border-border bg-card/70">
      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-4 py-3">
        <Logo compact />
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Platform</p>
          <h1 className="truncate text-[1.0625rem] leading-tight">Releases</h1>
        </div>
        <Button asChild variant="ghost" className="h-9 gap-1.5 px-2.5 text-sm">
          <Link to="/dashboard">
            <ArrowLeft className="size-4" aria-hidden />
            <span className="hidden sm:inline">Workspace</span>
          </Link>
        </Button>
      </div>
    </header>
  );
}

/** One line per bullet, blanks dropped. */
function lines(value: string): string[] {
  return value
    .split("\n")
    .map((line) => line.replace(/^[-*•]\s*/, "").trim())
    .filter(Boolean);
}

const panel = "rounded-2xl border border-border bg-card p-4 sm:p-5";

function ReleaseForm() {
  const releases = usePublishedReleases(true);
  const publish = usePublishRelease();
  const [version, setVersion] = useState(() => BUILD_ID.split("+")[0] ?? BUILD_ID);
  const [title, setTitle] = useState(
    () =>
      `SAVO update — ${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(new Date())}`,
  );
  const [summary, setSummary] = useState(
    "An update to SAVO that is already live: the changes below are in the deployed application.",
  );
  const [highlights, setHighlights] = useState("");
  const [fixes, setFixes] = useState("");

  const existing = releases.data ?? [];
  const duplicate = existing.some(
    (release) => release.version.toLowerCase() === version.trim().toLowerCase(),
  );
  const canSubmit =
    !publish.isPending &&
    !duplicate &&
    version.trim().length > 0 &&
    title.trim().length > 0 &&
    (lines(highlights).length > 0 || lines(fixes).length > 0);

  async function handlePublish() {
    try {
      const result = await publish.mutateAsync({
        version,
        title,
        summary,
        highlights: lines(highlights),
        fixes: lines(fixes),
      });
      toast.success(`Published ${result.version}. Every account has one notice in its bell.`);
      setHighlights("");
      setFixes("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The release was not published.");
    }
  }

  return (
    <section className={panel}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-ink text-background">
          <Rocket className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold">Publish a release</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Records the release on{" "}
            <Link to="/release-notes" className="underline underline-offset-4">
              /release-notes
            </Link>{" "}
            and sends one notification to every account. A version can be announced once.
          </p>
        </div>
      </div>

      <div className="mt-5 space-y-4">
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <div className="space-y-1.5">
            <Label htmlFor="release-version">Version</Label>
            <Input
              id="release-version"
              value={version}
              onChange={(event) => setVersion(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="font-mono text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="release-title">Title</Label>
            <Input
              id="release-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={120}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="release-summary">Summary</Label>
          <Textarea
            id="release-summary"
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            rows={2}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="release-highlights">What was added or improved</Label>
            <Textarea
              id="release-highlights"
              value={highlights}
              onChange={(event) => setHighlights(event.target.value)}
              rows={4}
              placeholder={"One change per line:\nA notification bell in the header"}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="release-fixes">What was fixed</Label>
            <Textarea
              id="release-fixes"
              value={fixes}
              onChange={(event) => setFixes(event.target.value)}
              rows={4}
              placeholder={"One fix per line:\nThe dashboard bell now opens the feed"}
            />
          </div>
        </div>

        {duplicate ? (
          <p className="flex items-start gap-2 rounded-lg bg-sunken p-3 text-xs leading-relaxed text-ink-soft">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Version <span className="font-mono">{version.trim()}</span> is already published.
              Publishing it again would announce nothing new, so it is disabled.
            </span>
          </p>
        ) : (
          <p className="flex items-start gap-2 rounded-lg bg-sunken p-3 text-xs leading-relaxed text-ink-soft">
            <Bell className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              After publishing, the public page catches up on the next build. The bell shows it
              immediately.
            </span>
          </p>
        )}

        <Button onClick={() => void handlePublish()} disabled={!canSubmit} className="h-11">
          {publish.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          Publish release
        </Button>
      </div>
    </section>
  );
}

function FanoutForm() {
  const audience = useAudienceSize(true);
  const send = useSendFanout();
  const [kind, setKind] = useState<"system" | "account">("system");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [href, setHref] = useState("");
  // One key per send attempt: a double click, or a retry after a dropped
  // response, delivers once. A deliberate second announcement gets a fresh key.
  const [dedupeKey, setDedupeKey] = useState(() => crypto.randomUUID());

  const size = audience.data ?? 0;
  const validHref =
    href.trim() === "" || (href.trim().startsWith("/") && !href.trim().startsWith("//"));
  const canSubmit =
    !send.isPending &&
    title.trim().length > 0 &&
    title.trim().length <= 120 &&
    body.trim().length <= 400 &&
    validHref;

  async function handleSend() {
    try {
      const delivered = await send.mutateAsync({
        kind,
        title,
        body,
        href,
        dedupeKey,
      });
      toast.success(
        delivered > 0
          ? `Sent to ${delivered} ${delivered === 1 ? "account" : "accounts"}.`
          : "Already sent: that announcement is in every bell with this key.",
      );
      setTitle("");
      setBody("");
      setHref("");
      setDedupeKey(crypto.randomUUID());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The announcement was not sent.");
    }
  }

  return (
    <section className={panel}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-ink text-background">
          <Megaphone className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold">Send an announcement</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            One message to every existing account, delivered into the notification bell.
          </p>
        </div>
      </div>

      <div className="mt-5 space-y-4">
        <div className="space-y-1.5">
          <Label>Kind</Label>
          <div className="flex gap-2">
            {(
              [
                ["system", "System update"],
                ["account", "Account notice"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setKind(value)}
                aria-pressed={kind === value}
                className={cn(
                  "h-9 rounded-md border px-3 text-sm transition-colors",
                  kind === value
                    ? "border-ink bg-ink text-background"
                    : "border-border bg-card text-ink-soft hover:border-ink/30",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="fanout-title">Title</Label>
            <span className="text-[11px] text-muted-foreground">{title.length}/120</span>
          </div>
          <Input
            id="fanout-title"
            value={title}
            onChange={(event) => setTitle(event.target.value.slice(0, 120))}
            placeholder="Scheduled maintenance on Sunday"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="fanout-body">Message</Label>
            <span className="text-[11px] text-muted-foreground">{body.length}/400</span>
          </div>
          <Textarea
            id="fanout-body"
            value={body}
            onChange={(event) => setBody(event.target.value.slice(0, 400))}
            rows={3}
            placeholder="SAVO will be read-only between 02:00 and 03:00 EAT. Recorded sales sync afterwards."
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="fanout-href">Link inside SAVO (optional)</Label>
          <Input
            id="fanout-href"
            value={href}
            onChange={(event) => setHref(event.target.value)}
            placeholder="/release-notes"
            spellCheck={false}
          />
          {!validHref ? (
            <p className="text-xs text-destructive">
              A link must be a path inside SAVO, such as /release-notes.
            </p>
          ) : null}
        </div>

        <p className="flex items-start gap-2 rounded-lg bg-sunken p-3 text-xs leading-relaxed text-ink-soft">
          <Bell className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {audience.isLoading
              ? "Counting recipients…"
              : audience.isError
                ? "The recipient count could not be read."
                : `This reaches ${size} ${size === 1 ? "account" : "accounts"} — everyone who has signed up.`}
          </span>
        </p>

        <Button onClick={() => void handleSend()} disabled={!canSubmit} className="h-11">
          {send.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          Send to everyone
        </Button>
      </div>
    </section>
  );
}

function History() {
  const releases = usePublishedReleases(true);
  const fanouts = useRecentFanouts(true);

  const published = useMemo(() => releases.data ?? [], [releases.data]);
  const sent = fanouts.data ?? [];

  return (
    <section className={panel}>
      <h2 className="text-base font-semibold">What has been announced</h2>

      {releases.isLoading && fanouts.isLoading ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Loading…
        </p>
      ) : (
        <div className="mt-4 space-y-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Releases
            </p>
            {releases.isError ? (
              <p className="mt-2 text-sm text-muted-foreground">The release list could not load.</p>
            ) : published.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                No release has been published yet.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {published.map((release) => (
                  <li
                    key={release.id}
                    className="flex items-start gap-2 rounded-lg border border-border px-3 py-2"
                  >
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-positive" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{release.title}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        <span className="font-mono">{release.version}</span>
                        {release.publishedAt ? ` · ${formatDate(release.publishedAt)}` : ""}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Announcements
            </p>
            {fanouts.isError ? (
              <p className="mt-2 text-sm text-muted-foreground">
                The announcement history could not load.
              </p>
            ) : sent.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                No one-off announcement has been sent.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {sent.map((entry) => (
                  <li key={entry.dedupeKey} className="rounded-lg border border-border px-3 py-2">
                    <p className="text-sm font-medium">{entry.title}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {entry.recipients} {entry.recipients === 1 ? "recipient" : "recipients"}
                      {entry.createdAt ? ` · ${formatDateTime(entry.createdAt)}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
