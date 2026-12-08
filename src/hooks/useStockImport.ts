import { useMutation, useQueryClient } from "@tanstack/react-query";

import { bulkImportStock, extractStockList } from "@/services/stock-import.service";
import type { ImportRowPayload, ImportSummary } from "@/lib/stock-import";

/**
 * AI Stock Import mutations.
 *
 * Extraction is its own mutation so a failed read can be retried without
 * touching the review. A confirmed import invalidates every surface the write
 * can change — catalogue, ledger, reports and Pulse — exactly like a manual
 * product or stock write does.
 */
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
