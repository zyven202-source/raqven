/**
 * Bulk product import data access.
 *
 * One server call: `bulk_import_products` (PostgreSQL) validates and writes the
 * reviewed rows in one transaction, idempotent per client batch id. The browser
 * and the pasted text are both untrusted; the function re-checks membership and
 * every value.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { ImportRowPayload, ImportSummary } from "@/lib/stock-import";

export class BulkImportError extends Error {
  constructor(
    message: string,
    readonly code: "forbidden" | "bad_request" | "not_configured" | "network",
  ) {
    super(message);
    this.name = "BulkImportError";
  }
}

/**
 * Writes the reviewed rows. `batchId` must be stable across retries of the same
 * confirmation — that is what stops a lost response from adding products twice.
 */
export async function bulkImportProducts(input: {
  shopId: string;
  batchId: string;
  rows: ImportRowPayload[];
}): Promise<ImportSummary> {
  if (input.rows.length === 0) {
    throw new BulkImportError("There is nothing ready to import.", "bad_request");
  }

  const { data, error } = await supabase.rpc("bulk_import_products", {
    p_shop_id: input.shopId,
    p_client_batch_id: input.batchId,
    p_rows: input.rows as unknown as Json,
  });

  if (error) {
    const message = error.message?.trim() || "The import could not be saved.";
    if (/access denied|not authenticated/i.test(message)) {
      throw new BulkImportError(
        "You no longer have access to this shop. Sign in again or switch shop.",
        "forbidden",
      );
    }
    throw new BulkImportError(message, "bad_request");
  }

  if (!data || typeof data !== "object") {
    // A missing function (not deployed yet) is a configuration state, not a
    // successful import.
    throw new BulkImportError(
      "The import could not be confirmed by the database, so nothing is being reported as saved.",
      "not_configured",
    );
  }

  return data as unknown as ImportSummary;
}
