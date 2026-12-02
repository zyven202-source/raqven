import { supabase } from "@/integrations/supabase/client";

/**
 * The notification centre's data access.
 *
 * Two sources, one list. Marketplace order events live in
 * `marketlink_notifications` and are already authorized per recipient or per
 * shop membership; account, system and release messages live in
 * `savo_notifications` and belong to one person. Both are merged by a database
 * function (`savo_notification_feed`) written in this deployment's migration,
 * so the browser is never handed a row it could not have read itself and no
 * authorization rule is re-implemented in JavaScript.
 *
 * Everything here is read or "mark read". Nothing creates a notification from
 * the client: there is no INSERT grant on either table, by design.
 */

export type NotificationSource = "market" | "app";

export type NotificationItem = {
  id: string;
  source: NotificationSource;
  kind: string;
  title: string;
  body: string | null;
  href: string;
  read: boolean;
  created_at: string;
};

/**
 * The generated Supabase types predate these functions, and regenerating them
 * needs a live project connection. This narrow cast keeps the call sites typed
 * without weakening any runtime rule: the database still decides who may call
 * each function.
 */
type RpcClient = {
  rpc: (
    name: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

const client = supabase as unknown as RpcClient;

async function callRpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/**
 * A notification may only point inside SAVO. A stored `href` is data, not
 * instruction: an absolute URL (or a protocol-relative one) would turn a
 * notification into an open redirect, so anything unrecognised falls back to
 * the workspace instead.
 */
export function safeNotificationHref(href: unknown): string {
  if (typeof href !== "string") return "/app/overview";
  if (!href.startsWith("/") || href.startsWith("//")) return "/app/overview";
  return href;
}

function toItem(row: unknown): NotificationItem | null {
  if (!row || typeof row !== "object") return null;
  const entry = row as Record<string, unknown>;
  const id = typeof entry["id"] === "string" ? entry["id"] : null;
  const title = typeof entry["title"] === "string" ? entry["title"] : null;
  if (!id || !title) return null;

  return {
    id,
    source: entry["source"] === "market" ? "market" : "app",
    kind: typeof entry["kind"] === "string" && entry["kind"] ? entry["kind"] : "system",
    title,
    body: typeof entry["body"] === "string" && entry["body"] ? entry["body"] : null,
    href: safeNotificationHref(entry["href"]),
    read: entry["read"] === true,
    created_at:
      typeof entry["created_at"] === "string" ? entry["created_at"] : new Date().toISOString(),
  };
}

export async function fetchNotifications(limit = 40): Promise<NotificationItem[]> {
  const data = await callRpc<unknown>("savo_notification_feed", { p_limit: limit });
  if (!Array.isArray(data)) return [];
  return data.map(toItem).filter((item): item is NotificationItem => item !== null);
}

export async function fetchUnreadNotificationCount(): Promise<number> {
  const data = await callRpc<unknown>("savo_notification_counts");
  return typeof data === "number" && Number.isFinite(data) ? data : 0;
}

/**
 * `id` is the row id as the feed reports it (`market:<uuid>` / `app:<uuid>`);
 * `source` says which table it belongs to. The database re-checks ownership
 * before it updates anything.
 */
export async function markNotificationRead(id: string, source: NotificationSource): Promise<void> {
  const rawId = id.replace(/^(market|app):/, "");
  await callRpc("savo_notification_read", { p_source: source, p_id: rawId });
}

export async function markAllNotificationsRead(): Promise<number> {
  const count = await callRpc<unknown>("savo_mark_all_notifications_read");
  return typeof count === "number" && Number.isFinite(count) ? count : 0;
}

/* -------------------------------------------------------------------------- */
/* Platform comms: publishing a release, and fanning an announcement out      */
/* -------------------------------------------------------------------------- */

/**
 * Everything below is called from the platform console, and every function it
 * calls re-checks `app.platform_admins` in PostgreSQL. The console only decides
 * whether a form is drawn; the refusal is in the database.
 *
 * Neither write path is available to a normal account:
 *   * `savo_publish_release` accepts the service role or a platform admin and
 *     refuses a release version that already exists.
 *   * `savo_fanout_notification` refuses the `release` kind (a release must
 *     carry the version it describes) and requires a dedupe key, so a double
 *     submit delivers once.
 */

export type PublishedRelease = {
  id: string;
  version: string;
  title: string;
  summary: string | null;
  highlights: string[];
  fixes: string[];
  notesPath: string | null;
  publishedAt: string | null;
};

export type ReleaseDraft = {
  version: string;
  title: string;
  summary: string;
  highlights: string[];
  fixes: string[];
};

export type FanoutDraft = {
  kind: "system" | "account";
  title: string;
  body: string;
  href: string;
  /** Stable for one send attempt; a retry of the same attempt must deliver once. */
  dedupeKey: string;
};

export type FanoutRecord = {
  dedupeKey: string;
  kind: string;
  title: string;
  body: string | null;
  href: string | null;
  recipients: number;
  createdAt: string | null;
};

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
}

function isoOrNull(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

/** Published releases, newest first. Public read; no admin power needed to see them. */
export async function fetchPublishedReleases(limit = 30): Promise<PublishedRelease[]> {
  const data = await callRpc<unknown>("marketlink_release_feed", { p_limit: limit });
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const entry = row as Record<string, unknown>;
    if (typeof entry["version"] !== "string" || typeof entry["title"] !== "string") return [];
    return [
      {
        id: typeof entry["id"] === "string" ? entry["id"] : entry["version"],
        version: entry["version"],
        title: entry["title"],
        summary: typeof entry["summary"] === "string" ? entry["summary"] : null,
        highlights: stringList(entry["highlights"]),
        fixes: stringList(entry["fixes"]),
        notesPath: typeof entry["notes_path"] === "string" ? entry["notes_path"] : null,
        publishedAt: isoOrNull(entry["published_at"]),
      },
    ];
  });
}

/**
 * Records the release and fans one `release` notification out to every account
 * that exists at this moment. Publishing the same version twice changes
 * nothing: the version is unique and each recipient's dedupe key is
 * `release:<version>`.
 */
export async function publishRelease(draft: ReleaseDraft): Promise<PublishedRelease> {
  const data = await callRpc<unknown>("savo_publish_release", {
    p_version: draft.version.trim(),
    p_title: draft.title.trim(),
    p_summary: draft.summary.trim() || null,
    p_highlights: draft.highlights.filter((item) => item.trim() !== ""),
    p_fixes: draft.fixes.filter((item) => item.trim() !== ""),
    p_notes_path: "/release-notes",
  });
  const entry = (data ?? {}) as Record<string, unknown>;
  return {
    id: typeof entry["id"] === "string" ? entry["id"] : String(draft.version),
    version: typeof entry["version"] === "string" ? entry["version"] : draft.version,
    title: typeof entry["title"] === "string" ? entry["title"] : draft.title,
    summary: typeof entry["summary"] === "string" ? entry["summary"] : null,
    highlights: stringList(entry["highlights"]),
    fixes: stringList(entry["fixes"]),
    notesPath: typeof entry["notes_path"] === "string" ? entry["notes_path"] : null,
    publishedAt: isoOrNull(entry["published_at"]),
  };
}

/** How many accounts a fan-out would reach right now. */
export async function fetchAudienceSize(): Promise<number> {
  const data = await callRpc<unknown>("savo_notification_audience_size");
  return typeof data === "number" && Number.isFinite(data) ? data : 0;
}

/** One message, one row per existing account. Returns how many were delivered. */
export async function sendFanout(draft: FanoutDraft): Promise<number> {
  const data = await callRpc<unknown>("savo_fanout_notification", {
    p_kind: draft.kind,
    p_title: draft.title.trim(),
    p_body: draft.body.trim() || null,
    p_href: draft.href.trim() || null,
    p_dedupe_key: draft.dedupeKey,
  });
  return typeof data === "number" && Number.isFinite(data) ? data : 0;
}

/** Announcements already delivered, grouped by their dedupe key. */
export async function fetchRecentFanouts(limit = 20): Promise<FanoutRecord[]> {
  const data = await callRpc<unknown>("savo_recent_fanouts", { p_limit: limit });
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const entry = row as Record<string, unknown>;
    if (typeof entry["dedupe_key"] !== "string" || typeof entry["title"] !== "string") return [];
    return [
      {
        dedupeKey: entry["dedupe_key"],
        kind: typeof entry["kind"] === "string" ? entry["kind"] : "system",
        title: entry["title"],
        body: typeof entry["body"] === "string" ? entry["body"] : null,
        href: typeof entry["href"] === "string" ? entry["href"] : null,
        recipients:
          typeof entry["recipients"] === "number" && Number.isFinite(entry["recipients"])
            ? entry["recipients"]
            : 0,
        createdAt: isoOrNull(entry["created_at"]),
      },
    ];
  });
}
