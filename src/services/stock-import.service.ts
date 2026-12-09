/**
 * AI Stock Import data access.
 *
 * Two server calls only:
 *   1. `savo-ai` (Supabase Edge Function) reads the photograph. The Groq key
 *      lives in that function's environment and never reaches this bundle.
 *   2. `bulk_import_products` (PostgreSQL) validates and writes the reviewed
 *      rows in one transaction, idempotent per client batch id.
 *
 * The photograph is compressed in the browser and never uploaded to storage:
 * it exists for the length of one request and no longer.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import {
  normalizeExtractedItem,
  type ExtractedItem,
  type ImportRowPayload,
  type ImportSummary,
} from "@/lib/stock-import";
import type { ExtractResult } from "@/lib/stock-import";

export class StockImportError extends Error {
  constructor(
    message: string,
    readonly code:
      | "unauthorized"
      | "forbidden"
      | "bad_request"
      | "not_configured"
      | "rate_limited"
      | "provider_auth"
      | "provider_model"
      | "provider_unavailable"
      | "timeout"
      | "internal"
      | "network"
      | "image",
  ) {
    super(message);
    this.name = "StockImportError";
  }
}

const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
/** Long edge for the model. Handwriting stays legible; a page is ~100–250 KB. */
const MAX_EDGE = 1800;
const TARGET_CHARS = 4_500_000;

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      /* HEIC and a few odd formats only fail here; try the <img> path. */
    }
  }

  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(
        new StockImportError(
          "This photo format cannot be read in the browser. Use a JPG or PNG, or take the photo with the camera.",
          "image",
        ),
      );
    };
    image.src = url;
  });
}

/**
 * Resizes and re-encodes as JPEG. A white ground is painted first because a
 * transparent PNG photographed from a notes app would otherwise become black.
 */
async function compressPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new StockImportError("Choose a photograph of the list.", "image");
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new StockImportError(
      "That photograph is larger than 25 MB. Take it again with the camera.",
      "image",
    );
  }

  const source = await loadBitmap(file);
  const width = "width" in source ? source.width : 0;
  const height = "height" in source ? source.height : 0;
  if (!width || !height) {
    throw new StockImportError("That image could not be read. Try another photo.", "image");
  }

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) {
    throw new StockImportError("This browser cannot prepare the photo.", "image");
  }

  let edge = MAX_EDGE;
  let quality = 0.86;
  let dataUrl = "";

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const scale = Math.min(1, edge / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    dataUrl = canvas.toDataURL("image/jpeg", quality);

    if (dataUrl.length <= TARGET_CHARS) break;
    edge = Math.round(edge * 0.8);
    quality = Math.max(0.62, quality - 0.08);
  }

  if (dataUrl.length > TARGET_CHARS + 1_000_000) {
    throw new StockImportError(
      "That photograph is too detailed to send. Try again with the list filling the frame.",
      "image",
    );
  }

  return dataUrl;
}

export interface StockImportStatus {
  ready: boolean;
  database: boolean;
  provider: boolean;
  model: string | null;
  reason: string | null;
}

/**
 * Whether this deployment can run an import at all.
 *
 * The inventory screen asks before it shows the entry point, so a bundle that
 * ships ahead of the backend never offers a button that cannot work. An older
 * `savo-ai` answers "Unknown action" and this returns not-ready.
 */
export async function stockImportStatus(): Promise<StockImportStatus> {
  const notReady: StockImportStatus = {
    ready: false,
    database: false,
    provider: false,
    model: null,
    reason: "The updated savo-ai function is not deployed yet.",
  };

  const { data, error } = await supabase.functions.invoke("savo-ai", {
    body: { action: "stock_import_status" },
  });

  // A probe that could not reach the server is an error, not a verdict. The
  // caller retries it once, so one dropped request does not hide the button.
  if (error) {
    throw new Error(error.message?.trim() || "The import status could not be checked.");
  }
  if (!data || typeof data !== "object") {
    throw new Error("The import status could not be read.");
  }

  const payload = data as Record<string, unknown>;
  return {
    ready: payload["ready"] === true,
    database: payload["database"] === true,
    provider: payload["provider"] === true,
    model: typeof payload["model"] === "string" ? payload["model"] : null,
    reason: typeof payload["reason"] === "string" ? payload["reason"] : null,
  };
}

type FunctionErrorBody = { error?: { code?: string; message?: string } };

/**
 * `functions.invoke` collapses a non-2xx body into a generic error. The useful
 * sentence — quota, permission, vision model missing — is on the response.
 */
async function describeFailure(error: unknown): Promise<StockImportError> {
  const context = (error as { context?: unknown }).context;
  if (context instanceof Response) {
    try {
      const body = (await context.clone().json()) as FunctionErrorBody;
      const message = body.error?.message;
      const code = body.error?.code;
      if (typeof message === "string" && message.trim()) {
        if (/unknown action/i.test(message)) {
          return new StockImportError(
            "AI stock import is not enabled on this server yet. The updated savo-ai function still needs to be deployed.",
            "not_configured",
          );
        }
        return new StockImportError(
          message,
          code === "unauthorized" ||
            code === "forbidden" ||
            code === "bad_request" ||
            code === "not_configured" ||
            code === "rate_limited" ||
            code === "provider_auth" ||
            code === "provider_model" ||
            code === "provider_unavailable" ||
            code === "timeout"
            ? code
            : "internal",
        );
      }
    } catch {
      /* not JSON — fall through */
    }
  }

  if (error instanceof Error && /fetch|network|load failed/i.test(error.message)) {
    return new StockImportError(
      "The list could not be sent. Check the connection and try again.",
      "network",
    );
  }

  return new StockImportError("The list could not be read. Try again.", "internal");
}

/** Sends one compressed photograph and returns validated rows. */
export async function extractStockList(input: {
  shopId: string;
  file: File;
}): Promise<ExtractResult> {
  const data = await compressPhoto(input.file);

  const { data: response, error } = await supabase.functions.invoke("savo-ai", {
    body: {
      action: "stock_import",
      shopId: input.shopId,
      image: { mimeType: "image/jpeg", data },
    },
  });

  if (error) throw await describeFailure(error);
  if (!response || typeof response !== "object") {
    throw new StockImportError("The server did not return a list. Try again.", "internal");
  }

  const payload = response as Record<string, unknown>;
  const rawItems = Array.isArray(payload["items"]) ? payload["items"] : [];
  const items = rawItems
    .map(normalizeExtractedItem)
    .filter((item): item is ExtractedItem => item !== null);

  if (items.length === 0) {
    throw new StockImportError(
      "No products were legible in that photograph. Try again with better light and the whole list in frame.",
      "bad_request",
    );
  }

  return {
    items,
    model: typeof payload["model"] === "string" ? payload["model"] : "unknown",
    currency: typeof payload["currency"] === "string" ? payload["currency"] : "KES",
    truncated: payload["truncated"] === true,
    dropped: typeof payload["dropped"] === "number" ? payload["dropped"] : 0,
  };
}

/**
 * Writes the reviewed rows. `batchId` must be stable across retries of the same
 * confirmation — that is what stops a lost response from adding stock twice.
 */
export async function bulkImportStock(input: {
  shopId: string;
  batchId: string;
  rows: ImportRowPayload[];
}): Promise<ImportSummary> {
  if (input.rows.length === 0) {
    throw new StockImportError("There is nothing ready to import.", "bad_request");
  }

  const { data, error } = await supabase.rpc("bulk_import_products", {
    p_shop_id: input.shopId,
    p_client_batch_id: input.batchId,
    p_rows: input.rows as unknown as Json,
  });

  if (error) {
    const message = error.message?.trim() || "The import could not be saved.";
    if (/access denied|not authenticated/i.test(message)) {
      throw new StockImportError(
        "You no longer have access to this shop. Sign in again or switch shop.",
        "forbidden",
      );
    }
    throw new StockImportError(message, "bad_request");
  }

  if (!data || typeof data !== "object") {
    // A missing function (not deployed yet) is a configuration state, not a
    // successful import.
    throw new StockImportError(
      "The import could not be confirmed by the database, so nothing is being reported as saved.",
      "not_configured",
    );
  }

  return data as unknown as ImportSummary;
}
