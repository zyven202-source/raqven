/**
 * AI Stock Import — the review model.
 *
 * The model and the server are both treated as untrusted here. This module turns
 * a model response into editable draft rows, decides which rows are actually
 * safe to write, and detects duplicates and missing values *before* anything
 * reaches the database. It is deliberately pure so the rules can be checked
 * without a browser or a network.
 */

export const STOCK_UNITS = [
  "pc",
  "kg",
  "g",
  "ltr",
  "ml",
  "pack",
  "crate",
  "dozen",
  "metre",
  "bag",
  "box",
  "bottle",
  "sachet",
  "tin",
  "bundle",
  "roll",
  "pair",
  "set",
  "tray",
  "carton",
] as const;

const UNIT_ALIASES: Record<string, string> = {
  pcs: "pc",
  piece: "pc",
  pieces: "pc",
  ea: "pc",
  each: "pc",
  kilo: "kg",
  kilos: "kg",
  kilogram: "kg",
  kilograms: "kg",
  kgs: "kg",
  gram: "g",
  grams: "g",
  gm: "g",
  gms: "g",
  litre: "ltr",
  litres: "ltr",
  liter: "ltr",
  liters: "ltr",
  ltrs: "ltr",
  lts: "ltr",
  l: "ltr",
  doz: "dozen",
  packet: "pack",
  packets: "pack",
  pkt: "pack",
  pkts: "pack",
  packs: "pack",
  bottles: "bottle",
  bags: "bag",
  tins: "tin",
  sachets: "sachet",
  cartons: "carton",
  metres: "metre",
  meters: "metre",
  meter: "metre",
  rolls: "roll",
  boxes: "box",
  crates: "crate",
};

/** One product as the vision model returned it. */
export interface ExtractedItem {
  product_name: string;
  selling_price: number | null;
  purchase_price: number | null;
  quantity: number | null;
  unit: string | null;
  category: string | null;
  barcode: string | null;
  confidence: number;
  needs_review: boolean;
  crossed_out: boolean;
  note: string | null;
}

export interface ExtractResult {
  items: ExtractedItem[];
  model: string;
  currency: string;
  truncated: boolean;
  dropped: number;
}

/** How a row will be written. `skip` keeps it out of the import. */
export type ImportMode = "create" | "update" | "increase" | "skip";

/** The editable row the screen renders. Money and quantity stay strings. */
export interface DraftRow {
  id: string;
  name: string;
  sellingPrice: string;
  buyingPrice: string;
  quantity: string;
  unit: string;
  category: string;
  barcode: string;
  confidence: number;
  crossedOut: boolean;
  note: string | null;
  mode: ImportMode;
  existingProductId: string | null;
  existingName: string | null;
}

export interface ExistingProduct {
  id: string;
  name: string;
  barcode: string | null;
  selling_price: number;
  buying_price: number;
  unit: string;
}

export interface RowIssues {
  /** Prevents the row from being imported. */
  blocking: string[];
  /** Worth checking, but the row can still be imported. */
  warnings: string[];
}

export interface ImportRowPayload {
  name: string;
  selling_price: number | null;
  buying_price: number | null;
  quantity: number | null;
  unit: string | null;
  category: string | null;
  barcode: string | null;
  mode: ImportMode;
  product_id: string | null;
}

export interface ImportRowResult {
  index: number;
  status: "imported" | "updated" | "restocked" | "skipped" | "failed";
  product_id: string | null;
  name: string;
  error: string | null;
}

export interface ImportSummary {
  batch_id: string;
  row_count: number;
  imported: number;
  updated: number;
  restocked: number;
  skipped: number;
  failed: number;
  results: ImportRowResult[];
  replayed: boolean;
}

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function normalizeUnit(value: string | null | undefined): string {
  if (!value) return "";
  const lower = value.trim().toLowerCase().replace(/\.$/, "");
  const mapped = UNIT_ALIASES[lower] ?? lower;
  return (STOCK_UNITS as readonly string[]).includes(mapped) ? mapped : "";
}

/**
 * Reads a price the model or a person typed: "KSh 1,200", "1200/-", "45.50".
 * Anything that is not a plain non-negative amount is `null`, never NaN and
 * never a guessed number.
 */
export function parseAmount(value: string): number | null {
  // A leading minus must be rejected before punctuation is stripped — otherwise
  // "-20" would quietly become "20" and a bad price would pass validation.
  const withoutCurrency = value.replace(/kshs?|kes|shs?|\/[-=]?|,/gi, "").trim();
  if (/^-/.test(withoutCurrency)) return null;
  const cleaned = withoutCurrency.replace(/[^0-9.]/g, "");
  if (!cleaned || cleaned === "." || /\.\./.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function parseQuantity(value: string): number | null {
  const withoutSeparators = value.replace(/,/g, "").trim();
  if (/^-/.test(withoutSeparators)) return null;
  const cleaned = withoutSeparators.replace(/[^0-9.]/g, "");
  if (!cleaned || cleaned === "." || /\.\./.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** Server output is re-typed one field at a time; nothing is trusted. */
export function normalizeExtractedItem(entry: unknown): ExtractedItem | null {
  if (!entry || typeof entry !== "object") return null;
  const row = entry as Record<string, unknown>;
  const name =
    typeof row["product_name"] === "string" ? row["product_name"].replace(/\s+/g, " ").trim() : "";
  if (!name) return null;

  const numeric = (value: unknown, min = 0): number | null => {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) && parsed >= min ? parsed : null;
  };

  const rawConfidence = numeric(row["confidence"], 0);
  return {
    product_name: name.slice(0, 120),
    selling_price: numeric(row["selling_price"]),
    purchase_price: numeric(row["purchase_price"]),
    quantity: numeric(row["quantity"]),
    unit: normalizeUnit(typeof row["unit"] === "string" ? row["unit"] : null) || null,
    category:
      typeof row["category"] === "string" && row["category"].trim()
        ? row["category"].trim().slice(0, 60)
        : null,
    barcode:
      typeof row["barcode"] === "string" && /^[A-Za-z0-9-]{4,64}$/.test(row["barcode"])
        ? row["barcode"]
        : null,
    confidence: rawConfidence === null ? 0.5 : Math.min(1, rawConfidence),
    needs_review: row["needs_review"] === true,
    crossed_out: row["crossed_out"] === true,
    note:
      typeof row["note"] === "string" && row["note"].trim()
        ? row["note"].trim().slice(0, 160)
        : null,
  };
}

function findExisting(
  item: { product_name: string; barcode: string | null },
  products: ExistingProduct[],
): ExistingProduct | null {
  if (item.barcode) {
    const byBarcode = products.find((product) => product.barcode === item.barcode);
    if (byBarcode) return byBarcode;
  }
  const name = item.product_name.trim().toLowerCase();
  return products.find((product) => product.name.trim().toLowerCase() === name) ?? null;
}

export function draftFromExtracted(item: ExtractedItem, products: ExistingProduct[]): DraftRow {
  const existing = findExisting(item, products);
  const hasQuantity = item.quantity !== null && item.quantity > 0;
  return {
    id: newId(),
    name: item.product_name,
    sellingPrice: item.selling_price === null ? "" : String(item.selling_price),
    buyingPrice: item.purchase_price === null ? "" : String(item.purchase_price),
    quantity: item.quantity === null ? "" : String(item.quantity),
    unit: item.unit ?? existing?.unit ?? "pc",
    category: item.category ?? "",
    barcode: item.barcode ?? existing?.barcode ?? "",
    confidence: item.confidence,
    crossedOut: item.crossed_out,
    note: item.note,
    mode: item.crossed_out ? "skip" : existing ? (hasQuantity ? "increase" : "update") : "create",
    existingProductId: existing?.id ?? null,
    existingName: existing?.name ?? null,
  };
}

export function blankDraft(): DraftRow {
  return {
    id: newId(),
    name: "",
    sellingPrice: "",
    buyingPrice: "",
    quantity: "",
    unit: "pc",
    category: "",
    barcode: "",
    confidence: 1,
    crossedOut: false,
    note: null,
    mode: "create",
    existingProductId: null,
    existingName: null,
  };
}

function normalizedName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Validates every row against its chosen mode.
 *
 * The rules mirror `bulk_import_products` deliberately: the function is the
 * authority, but the screen must be able to say what is wrong before a request
 * is made, per row, instead of surfacing one database sentence for the batch.
 */
export function validateRows(
  rows: DraftRow[],
  products: ExistingProduct[],
): Record<string, RowIssues> {
  const issues: Record<string, RowIssues> = {};
  const seen = new Map<string, string>();

  for (const row of rows) {
    const blocking: string[] = [];
    const warnings: string[] = [];
    const name = row.name.trim();

    if (row.mode !== "skip") {
      if (name.length < 2) blocking.push("Give this product a name.");

      const selling = row.sellingPrice.trim() ? parseAmount(row.sellingPrice) : null;
      const buying = row.buyingPrice.trim() ? parseAmount(row.buyingPrice) : null;
      const quantity = row.quantity.trim() ? parseQuantity(row.quantity) : null;

      if (row.sellingPrice.trim() && selling === null) {
        blocking.push("Selling price is not a valid amount.");
      }
      if (row.buyingPrice.trim() && buying === null) {
        blocking.push("Buying price is not a valid amount.");
      }
      if (row.quantity.trim() && quantity === null) {
        blocking.push("Quantity is not a valid number.");
      }

      if (row.mode === "create") {
        if (selling === null) blocking.push("Add the selling price.");
        else if (selling <= 0) blocking.push("Selling price must be above zero.");
        if (quantity === null) blocking.push("Add the quantity on the list.");
        if (name.length >= 2) {
          const existing = findExisting(
            { product_name: name, barcode: row.barcode.trim() || null },
            products,
          );
          if (existing) {
            blocking.push("Already in your catalogue — choose Update or Add stock.");
          }
        }
      }

      if (row.mode === "increase") {
        if (quantity === null || quantity <= 0) blocking.push("Enter how many to add.");
        if (!row.existingProductId) blocking.push("Choose the existing product this matches.");
      }

      if (row.mode === "update" && !row.existingProductId) {
        blocking.push("Choose the existing product this updates.");
      }

      if (selling !== null && selling <= 0) blocking.push("Selling price must be above zero.");
      if (selling !== null && buying !== null && buying > selling) {
        warnings.push("Buying price is higher than the selling price.");
      }
      if (row.buyingPrice.trim() === "" && row.mode === "create") {
        warnings.push("No buying price written — it will be saved as 0.");
      }
      if (row.quantity.trim() === "" && row.mode === "update") {
        warnings.push("Details only — stock is not changed.");
      }
    }

    if (row.barcode.trim() && !/^[A-Za-z0-9-]{4,64}$/.test(row.barcode.trim())) {
      blocking.push("Barcode must be 4–64 letters or digits.");
    }

    if (row.crossedOut) warnings.push("Crossed out on the list — check before importing.");
    if (row.confidence < 0.6) warnings.push("The model was unsure about this row.");
    if (row.note) warnings.push(row.note);

    const key = normalizedName(name);
    if (key) {
      const first = seen.get(key);
      if (first && row.mode !== "skip") {
        warnings.push("Another row has the same name.");
      } else if (!first) {
        seen.set(key, row.id);
      }
    }

    if (row.mode === "skip") {
      warnings.unshift("Will be skipped.");
    }

    issues[row.id] = { blocking, warnings };
  }

  return issues;
}

export function validRowCount(rows: DraftRow[], issues: Record<string, RowIssues>): number {
  return rows.filter((row) => row.mode !== "skip" && (issues[row.id]?.blocking.length ?? 0) === 0)
    .length;
}

/** Builds the RPC payload. Only rows the reviewer left in and that validate. */
export function toImportPayload(
  rows: DraftRow[],
  issues: Record<string, RowIssues>,
): ImportRowPayload[] {
  return rows
    .filter((row) => row.mode !== "skip" && (issues[row.id]?.blocking.length ?? 0) === 0)
    .map((row) => ({
      name: row.name.trim(),
      selling_price: row.sellingPrice.trim() ? parseAmount(row.sellingPrice) : null,
      buying_price: row.buyingPrice.trim() ? parseAmount(row.buyingPrice) : null,
      quantity: row.quantity.trim() ? parseQuantity(row.quantity) : null,
      unit: row.unit || null,
      category: row.category.trim() || null,
      barcode: row.barcode.trim() || null,
      mode: row.mode,
      product_id: row.mode === "create" ? null : row.existingProductId,
    }));
}

export function summarizeSummary(summary: ImportSummary): string {
  const parts: string[] = [];
  if (summary.imported) parts.push(`${summary.imported} added`);
  if (summary.restocked) parts.push(`${summary.restocked} restocked`);
  if (summary.updated) parts.push(`${summary.updated} updated`);
  if (summary.skipped) parts.push(`${summary.skipped} skipped`);
  if (summary.failed) parts.push(`${summary.failed} failed`);
  return parts.join(" · ");
}
