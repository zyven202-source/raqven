import { useState } from "react";
import {
  Bell,
  CheckCheck,
  Info,
  Loader2,
  Megaphone,
  MessageSquare,
  PackageCheck,
  ShoppingBag,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";

import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotificationFeed,
  useUnreadNotifications,
} from "@/hooks/useNotifications";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { NotificationItem } from "@/services/notifications.service";

/**
 * The notification bell in the shop bar.
 *
 * It is the app's one place for everything addressed to this person: order
 * requests and order updates for a shop they belong to, account and system
 * messages, and announcements for a release that is already live. The count is
 * the database's count — there is no local "pretend unread" state — so the
 * badge cannot disagree with the list behind it.
 *
 * Nothing here can create a notification. The only writes are "mark this one
 * read" and "mark all read", both re-checked against ownership in PostgreSQL.
 */

const ICONS: Record<string, typeof Bell> = {
  order_request: ShoppingBag,
  order_update: PackageCheck,
  order_status: PackageCheck,
  order_message: MessageSquare,
  message: MessageSquare,
  release: Megaphone,
  account: UserRound,
  system: Info,
};

/** "3 minutes ago", falling back to a real date once it stops being useful. */
function relativeTime(value: string): string {
  const then = Date.parse(value);
  if (!Number.isFinite(then)) return "";
  const seconds = Math.round((then - Date.now()) / 1000);
  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ["minute", 60],
    ["hour", 60 * 60],
    ["day", 60 * 60 * 24],
    ["week", 60 * 60 * 24 * 7],
  ];

  if (Math.abs(seconds) < 60) return "just now";
  let chosen: [Intl.RelativeTimeFormatUnit, number] = steps[0]!;
  for (const step of steps) {
    if (Math.abs(seconds) >= step[1]) chosen = step;
  }
  if (chosen[0] === "week" && Math.abs(seconds) > 60 * 60 * 24 * 28) {
    return formatDateTime(value);
  }
  return formatter.format(Math.round(seconds / chosen[1]), chosen[0]);
}

export function NotificationBell({
  enabled,
  className,
}: {
  enabled: boolean;
  /** Lets a dark header (the workspace hub) keep its own text colour. */
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const counts = useUnreadNotifications(enabled);
  const unread = counts.data ?? 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "relative grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors active:bg-sunken",
          className,
        )}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
      >
        <Bell className="size-5" aria-hidden />
        {unread > 0 ? (
          <span
            aria-hidden
            className="tnum absolute right-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-[var(--brand-accent)] px-1 text-[10px] font-bold leading-4 text-[var(--espresso)]"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>
      <NotificationSheet open={open} onOpenChange={setOpen} enabled={enabled} />
    </>
  );
}

function NotificationSheet({
  open,
  onOpenChange,
  enabled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  enabled: boolean;
}) {
  const feed = useNotificationFeed(enabled && open);
  const markOne = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const items = feed.data ?? [];
  const hasUnread = items.some((item) => !item.read);

  function handleOpen(item: NotificationItem) {
    if (!item.read) void markOne.mutateAsync({ id: item.id, source: item.source }).catch(() => {});
    onOpenChange(false);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full max-w-sm overflow-y-auto px-4 pb-8 pt-4">
        <SheetHeader className="px-0 pb-3 text-left">
          <div className="flex items-center justify-between gap-3">
            <SheetTitle className="text-base">Notifications</SheetTitle>
            {hasUnread ? (
              <button
                type="button"
                disabled={markAll.isPending}
                onClick={() =>
                  void markAll
                    .mutateAsync()
                    .then((count) =>
                      toast.success(count > 0 ? `Marked ${count} read` : "Nothing unread"),
                    )
                    .catch((error: unknown) =>
                      toast.error(
                        error instanceof Error ? error.message : "Could not update notifications.",
                      ),
                    )
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-ink-soft underline underline-offset-4 disabled:opacity-60"
              >
                <CheckCheck className="size-3.5" aria-hidden />
                Mark all read
              </button>
            ) : null}
          </div>
        </SheetHeader>

        {feed.isLoading ? (
          <div className="flex justify-center py-10 text-muted-foreground">
            <Loader2 className="size-5 animate-spin" aria-hidden />
          </div>
        ) : feed.isError ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Notifications could not be loaded just now. Pull the bell again in a moment.
          </p>
        ) : items.length === 0 ? (
          <div className="py-10 text-center">
            <Bell className="mx-auto size-6 text-muted-foreground" aria-hidden />
            <p className="mt-2 text-sm text-muted-foreground">
              Nothing yet. Order requests, account messages and release notes arrive here.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => {
              const Icon = ICONS[item.kind] ?? Info;
              return (
                <li key={item.id}>
                  <a
                    href={item.href}
                    onClick={() => handleOpen(item)}
                    className={cn(
                      "block rounded-xl border p-3 transition-colors",
                      item.read ? "border-border bg-card" : "border-ink/20 bg-sunken",
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        aria-hidden
                        className={cn(
                          "mt-0.5 grid size-7 shrink-0 place-items-center rounded-full",
                          item.read ? "bg-sunken text-muted-foreground" : "bg-ink text-background",
                        )}
                      >
                        <Icon className="size-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className={cn(
                              "text-sm leading-snug",
                              item.read ? "font-medium text-ink" : "font-semibold text-ink",
                            )}
                          >
                            {item.title}
                          </p>
                          {!item.read ? (
                            <span
                              aria-label="Unread"
                              className="mt-1.5 size-2 shrink-0 rounded-full bg-[var(--brand-accent)]"
                            />
                          ) : null}
                        </div>
                        {item.body ? (
                          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                            {item.body}
                          </p>
                        ) : null}
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          <time dateTime={item.created_at}>{relativeTime(item.created_at)}</time>
                          {item.source === "market" ? " · Marketplace" : null}
                        </p>
                      </div>
                    </div>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </SheetContent>
    </Sheet>
  );
}
