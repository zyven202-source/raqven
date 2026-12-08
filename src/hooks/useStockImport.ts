import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  bulkImportStock,
  extractStockList,
  stockImportStatus,
} from "@/services/stock-import.service";
import type { ImportRowPayload, ImportSummary } from "@/lib/stock-import";

/**
 * AI Stock Import mutations.
 *
 * Extraction is its own mutation so a failed read can be retried without
 * touching the review. A confirmed import invalidates every surface the write
 * can change — catalogue, ledger, reports and Pulse — exactly like a manual
 * product or stock write does.
 */
/**
 * Is the backend ready? The inventory entry point is hidden until it is.
 *
 * Cached briefly and never retried automatically: a failed probe means the
 * function is not deployed, and hammering it helps nobody. Regaining focus asks
 * again, so the button appears after a deploy without a full reload.
 */
export function useStockImportStatus(enabled: boolean) {
  return useQuery({
    queryKey: ["stock-import", "status"],
    queryFn: stockImportStatus,
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: true,
  });
}

export function useStockImport(shopId: string) {
  const queryClient = useQueryClient();

  const extract = useMutation({
    mutationFn: (file: File) => extractStockList({ shopId, file }),
  });

  const importRows = useMutation({
    mutationFn: (input: { batchId: string; rows: ImportRowPayload[] }): Promise<ImportSummary> =>
      bulkImportStock({ shopId, batchId: input.batchId, rows: input.rows }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["products", shopId] });
      void queryClient.invalidateQueries({ queryKey: ["movements", shopId] });
      void queryClient.invalidateQueries({ queryKey: ["transactions", shopId] });
      void queryClient.invalidateQueries({ queryKey: ["report", shopId] });
      void queryClient.invalidateQueries({ queryKey: ["pulse", shopId] });
    },
  });

  return { extract, importRows };
}
