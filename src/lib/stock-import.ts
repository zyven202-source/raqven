/**
 * SAVO's selling units and the bulk-import contract.
 *
 * The single source of truth for the units a product may be sold by, the
 * aliases a shopkeeper may type instead, and the payload the database function
 * `bulk_import_products` accepts. Pure on purpose: the rules can be checked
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

/** How a row will be written. `skip` keeps it out of the import. */
export type ImportMode = "create" | "update" | "increase" | "skip";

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

/**
 * Reads a unit a person typed: "Kgs", "litres", "PKT".
 * An unknown word returns an empty string — never a guessed unit.
 */
export function normalizeUnit(value: string | null | undefined): string {
  if (!value) return "";
  const lower = value.trim().toLowerCase().replace(/\.$/, "");
  const mapped = UNIT_ALIASES[lower] ?? lower;
  return (STOCK_UNITS as readonly string[]).includes(mapped) ? mapped : "";
}
