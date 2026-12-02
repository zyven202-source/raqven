import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  fetchNotifications,
  fetchUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationSource,
} from "@/services/notifications.service";

/**
 * The notification bell's live data.
 *
 * A minute is the right refresh for a shop: an order request is worth seeing
 * while the page is open, and a tighter poll would be a query every few seconds
 * on a phone at the counter. Focus and reconnect also refetch, so returning to
 * the app shows the current count rather than a stale one.
 */
const LIVE = {
  staleTime: 30_000,
  refetchInterval: 60_000,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  retry: 1,
} as const;

export const notificationKeys = {
  feed: ["notifications", "feed"] as const,
  count: ["notifications", "count"] as const,
};

export function useNotificationFeed(enabled: boolean) {
  return useQuery({
    queryKey: notificationKeys.feed,
    queryFn: () => fetchNotifications(40),
    enabled,
    ...LIVE,
  });
}

export function useUnreadNotifications(enabled: boolean) {
  return useQuery({
    queryKey: notificationKeys.count,
    queryFn: fetchUnreadNotificationCount,
    enabled,
    ...LIVE,
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, source }: { id: string; source: NotificationSource }) =>
      markNotificationRead(id, source),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.feed });
      void queryClient.invalidateQueries({ queryKey: notificationKeys.count });
    },
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.feed });
      void queryClient.invalidateQueries({ queryKey: notificationKeys.count });
    },
  });
}
