import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  fetchAudienceSize,
  fetchPublishedReleases,
  fetchRecentFanouts,
  publishRelease,
  sendFanout,
  type FanoutDraft,
  type ReleaseDraft,
} from "@/services/notifications.service";
import { notificationKeys } from "@/hooks/useNotifications";

/**
 * The platform console's comms data.
 *
 * Publishing a release or fanning an announcement out is a deliberate, rare
 * action, so nothing here polls. Every read and every write is an RPC that
 * re-checks `app.platform_admins`; this module only stops a normal account from
 * seeing a form it would be refused anyway.
 */

export const adminCommsKeys = {
  releases: ["admin-comms", "releases"] as const,
  audience: ["admin-comms", "audience"] as const,
  fanouts: ["admin-comms", "fanouts"] as const,
};

export function usePublishedReleases(enabled: boolean) {
  return useQuery({
    queryKey: adminCommsKeys.releases,
    queryFn: () => fetchPublishedReleases(30),
    enabled,
    staleTime: 60_000,
    retry: 1,
  });
}

export function useAudienceSize(enabled: boolean) {
  return useQuery({
    queryKey: adminCommsKeys.audience,
    queryFn: fetchAudienceSize,
    enabled,
    staleTime: 60_000,
    retry: 1,
  });
}

export function useRecentFanouts(enabled: boolean) {
  return useQuery({
    queryKey: adminCommsKeys.fanouts,
    queryFn: () => fetchRecentFanouts(20),
    enabled,
    staleTime: 60_000,
    retry: 1,
  });
}

/** What the caller's own bell should show after a publish or a fan-out. */
function invalidateDelivery(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: notificationKeys.feed });
  void queryClient.invalidateQueries({ queryKey: notificationKeys.count });
  void queryClient.invalidateQueries({ queryKey: adminCommsKeys.releases });
  void queryClient.invalidateQueries({ queryKey: adminCommsKeys.fanouts });
  void queryClient.invalidateQueries({ queryKey: adminCommsKeys.audience });
}

export function usePublishRelease() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (draft: ReleaseDraft) => publishRelease(draft),
    onSuccess: () => invalidateDelivery(queryClient),
  });
}

export function useSendFanout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (draft: FanoutDraft) => sendFanout(draft),
    onSuccess: () => invalidateDelivery(queryClient),
  });
}
