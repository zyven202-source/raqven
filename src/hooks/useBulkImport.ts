import { useMutation, useQueryClient } from "@tanstack/react-query";

import { bulkImportProducts } from "@/services/bulk-import.service";
import type { ImportRowPayload, ImportSummary } from "@/lib/stock-import";

/**
 * Bulk product import.
 *
 * A confirmed import invalidates every surface the write can change —
 * catalogue, ledger, reports and Pulse — exactly like a manual product write
 * does.
 */
export function useBulkImport(shopId: string) {
  const queryClient = useQueryClient();

  const importRows = useMutation({
    mutationFn: (input: { batchId: string; rows: ImportRowPayload[] }): Promise<ImportSummary> =>
      bulkImportProducts({ shopId, batchId: input.batchId, rows: input.rows }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["products", shopId] });
      void queryClient.invalidateQueries({ queryKey: ["categories", shopId] });
      void queryClient.invalidateQueries({ queryKey: ["movements", shopId] });
      void queryClient.invalidateQueries({ queryKey: ["transactions", shopId] });
      void queryClient.invalidateQueries({ queryKey: ["report", shopId] });
      void queryClient.invalidateQueries({ queryKey: ["pulse", shopId] });
    },
  });

  return { importRows };
}
