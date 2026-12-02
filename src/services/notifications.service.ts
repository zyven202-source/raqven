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
