/**
 * Release notes as the public site reads them.
 *
 * The list is written at build time from `marketlink_releases` — the rows a
 * release manager publishes *after* a deployment is live — into
 * `/release-notes.json` by `scripts/generate-release-notes.mjs`. Reading the
 * static file here means the page works for a signed-out visitor and for a
 * crawler without a database round trip, and it can never show a release that
 * the database did not publish.
 */

export type ReleaseNote = {
  version: string;
  title: string;
  summary: string | null;
  highlights: string[];
  fixes: string[];
  published_at: string;
};

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "");
}

export async function fetchReleaseNotes(): Promise<ReleaseNote[]> {
  try {
    const response = await fetch("/release-notes.json", { cache: "no-cache" });
    if (!response.ok) return [];
    const payload: unknown = await response.json();
    const releases =
      payload &&
      typeof payload === "object" &&
      Array.isArray((payload as { releases?: unknown }).releases)
        ? (payload as { releases: unknown[] }).releases
        : [];

    return releases
      .map((entry): ReleaseNote | null => {
        if (!entry || typeof entry !== "object") return null;
        const row = entry as Record<string, unknown>;
        if (typeof row["version"] !== "string" || typeof row["title"] !== "string") return null;
        return {
          version: row["version"],
          title: row["title"],
          summary: typeof row["summary"] === "string" ? row["summary"] : null,
          highlights: stringList(row["highlights"]),
          fixes: stringList(row["fixes"]),
          published_at:
            typeof row["published_at"] === "string"
              ? row["published_at"]
              : new Date().toISOString(),
        };
      })
      .filter((entry): entry is ReleaseNote => entry !== null);
  } catch {
    return [];
  }
}
