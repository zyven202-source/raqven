/**
 * Bulk Add Products — the spreadsheet model.
 *
 * A shopkeeper's real bulk list lives in a spreadsheet, so this module reads
 * tab-separated paste and CSV into the columns SAVO already stores: name,
 * quantity, buying price and selling price, plus an optional unit and an
 * optional category. A sheet written before those columns existed still reads
 * as single units with no category.
 *
 * The parser and the rules are pure and deliberately conservative: a row that
 * cannot be read is a row in error, never a row that is quietly dropped. The
 * database function `bulk_import_products` is still the authority; these checks
 * exist so the screen can point at the exact row and field before a request is
 * made.
 */
import { STOCK_UNITS, normalizeUnit, type ImportRowPayload } from "@/lib/stock-import";

/** The four columns every sheet must have, in the template's order. */
export const BULK_REQUIRED_COLUMNS = ["Product Name", "Quantity", "Buying Price", "Selling Price"];

/** Optional fifth column: a sheet without it still imports as single units. */
export const BULK_UNIT_COLUMN = "Unit";

/** Optional sixth column: one of the shop's existing categories. */
export const BULK_CATEGORY_COLUMN = "Category";

/** The template's columns, in order. The last two are optional. */
export const BULK_COLUMNS = [...BULK_REQUIRED_COLUMNS, BULK_UNIT_COLUMN, BULK_CATEGORY_COLUMN];

/** The database function refuses more than 100 rows in one call. */
export const BULK_MAX_ROWS = 100;

/** SAVO's default selling unit, the same one single-product entry uses. */
export const BULK_DEFAULT_UNIT = "pc";

export interface BulkRow {
  id: string;
  /** The spreadsheet line this came from, for "row 7" messages. */
  sourceRow: number;
  name: string;
  quantity: string;
  buyingPrice: string;
  sellingPrice: string;
  /** Optional. Empty means the default unit `pc`. */
  unit: string;
  /** Optional. Must match a category the shop already has. */
  category: string;
  /** A column-count or quoting problem found while reading the text. */
  parseError: string | null;
}

export interface BulkRowIssues {
  blocking: string[];
  warnings: string[];
  /** True when the row clashes with the catalogue or another row. */
  duplicate: boolean;
}

export interface BulkParseResult {
  rows: BulkRow[];
  /** Problems with the text as a whole: wrong header, too many rows. */
  errors: string[];
}

export function newBulkId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `bulk-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** The downloadable template: a header row and nothing that could be imported. */
export function bulkTemplateCsv(): string {
  return `${BULK_COLUMNS.join(",")}\n`;
}

/**
 * The text the "Copy ChatGPT prompt" button puts on the clipboard.
 *
 * It asks for the exact shape this screen parses — tab-separated, one product
 * per line, numbers only, and blank cells where the photo did not say. The
 * column names and their order are the same ones the parser accepts, so the
 * answer can be pasted straight back without editing.
 */
export const BULK_CHATGPT_PROMPT = `Read the attached photo of my handwritten shop stock list.

Return only rows I can paste into a spreadsheet — no introduction, no notes, no markdown table, no code block. Use one product per line and separate the cells with a TAB character. Use exactly these six columns in this order and include this header line first:
Product Name\tQuantity\tBuying Price\tSelling Price\tUnit\tCategory

Rules:
- Product Name: the item as written. Keep the size in the name, for example "Sugar 2kg".
- Quantity: a number only, no words.
- Buying Price and Selling Price: numbers only, no currency symbol and no commas.
- Unit: one of pc, kg, g, ltr, ml, pack, crate, dozen, metre, bag, box, bottle, sachet, tin, bundle, roll, pair, set, tray, carton. Use pc when the list does not say.
- Category: leave blank. I will pick one of my own categories in SAVO.
- If a value is unreadable, leave that cell blank. Do not guess.
- Do not add products that are not in the photo.`;

/** Header names a real sheet may use instead of the template's exact words. */
const HEADER_ALIASES: string[][] = [
  ["product name", "product", "name", "item", "item name", "description"],
  ["quantity", "qty", "stock", "units", "quantity on hand"],
  ["buying price", "buying", "buy price", "cost", "cost price", "purchase price"],
  ["selling price", "selling", "sell price", "price", "retail price", "sale price"],
];

/** The optional unit column, matched after the four required ones. */
const UNIT_HEADER_ALIASES = ["unit", "units", "uom", "sold by", "measure", "size"];

/** The optional category column, matched after the unit column. */
const CATEGORY_HEADER_ALIASES = [
  "category",
  "categories",
  "category name",
  "type",
  "department",
  "group",
  "section",
];

function normalizeHeaderCell(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Returns the column indexes, or null when this is not a header row.
 * The unit and category columns are optional; a four-column sheet has both
 * as `null`.
 */
function headerMap(cells: string[]): {
  required: number[];
  unit: number | null;
  category: number | null;
} | null {
  const required: number[] = [];
  const used = new Set<number>();
  for (const aliases of HEADER_ALIASES) {
    const index = cells.findIndex(
      (cell, position) => !used.has(position) && aliases.includes(normalizeHeaderCell(cell)),
    );
    if (index === -1) return null;
    required.push(index);
    used.add(index);
  }
  // "Units" is a quantity heading in older sheets. The quantity pass above
  // claims it first, so this only matches a genuinely separate Unit column.
  const unit = cells.findIndex(
    (cell, position) =>
      !used.has(position) && UNIT_HEADER_ALIASES.includes(normalizeHeaderCell(cell)),
  );
  if (unit !== -1) used.add(unit);
  const category = cells.findIndex(
    (cell, position) =>
      !used.has(position) && CATEGORY_HEADER_ALIASES.includes(normalizeHeaderCell(cell)),
  );
  return {
    required,
    unit: unit === -1 ? null : unit,
    category: category === -1 ? null : category,
  };
}

interface DelimitedText {
  rows: string[][];
  /** The quote opened on this line was never closed. */
  unclosedQuoteAt: number | null;
}

/** Splits delimited text, honouring quotes, doubled quotes and newlines. */
function splitDelimited(text: string, delimiter: string): DelimitedText {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let quoteStartRow = 0;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      quoteStartRow = rows.length + 1;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  row.push(field);
  rows.push(row);

  return {
    // A blank line is not a product. It is also not an error.
    rows: rows.filter((cells) => cells.some((cell) => cell.trim() !== "")),
    unclosedQuoteAt: inQuotes ? quoteStartRow : null,
  };
}

/** Tabs mean a spreadsheet copy; commas mean a CSV document. */
export function detectDelimiter(text: string): "\t" | "," {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim() !== "") ?? "";
  return firstLine.includes("\t") ? "\t" : ",";
}

export interface BulkParseOptions {
  /** CSV uploads must have a header row; pasted text may omit it. */
  requireHeader?: boolean;
}

/**
 * Reads pasted or uploaded text into draft rows.
 *
 * Every row keeps its source line number so a message can say "row 7". A row
 * with the wrong number of columns is kept, with the problem attached, so the
 * user can see and fix it instead of wondering where it went.
 */
export function parseBulkText(text: string, options: BulkParseOptions = {}): BulkParseResult {
  const errors: string[] = [];
  const trimmed = text.replace(/^\uFEFF/, "").trim();

  if (!trimmed) {
    return { rows: [], errors: ["Paste your rows or choose a CSV file first."] };
  }

  const delimiter = detectDelimiter(trimmed);
  const parsed = splitDelimited(trimmed, delimiter);
  if (parsed.unclosedQuoteAt !== null) {
    return {
      rows: [],
      errors: [
        `A quotation mark opened on line ${parsed.unclosedQuoteAt} is never closed. Fix the cell and try again.`,
      ],
    };
  }

  const first = parsed.rows[0] ?? [];
  const map = headerMap(first);
  const body = map ? parsed.rows.slice(1) : parsed.rows;
  const lineOffset = map ? 2 : 1;

  if (options.requireHeader && !map) {
    return {
      rows: [],
      errors: [
        `The CSV needs a header row with: ${BULK_REQUIRED_COLUMNS.join(", ")}. The Unit and Category columns are optional. Download the template to see the exact columns.`,
      ],
    };
  }

  if (body.length === 0) {
    return { rows: [], errors: ["There are no product rows under the header."] };
  }

  if (body.length > BULK_MAX_ROWS) {
    errors.push(
      `This has ${body.length} rows. Add at most ${BULK_MAX_ROWS} at a time, then paste the rest.`,
    );
  }

  const indexes = map?.required ?? [0, 1, 2, 3];
  // Without a header, the fifth cell is the optional unit and the sixth the
  // optional category.
  const unitIndex = map ? map.unit : 4;
  const categoryIndex = map ? map.category : 5;
  const minimumColumns = Math.max(...indexes) + 1;
  const headerColumns = map ? first.length : 0;

  const rows: BulkRow[] = body.slice(0, BULK_MAX_ROWS).map((cells, position) => {
    const sourceRow = position + lineOffset;
    const cell = (column: number) => (cells[indexes[column] ?? -1] ?? "").trim();
    const unitCell = unitIndex === null ? "" : (cells[unitIndex] ?? "").trim();
    const categoryCell = categoryIndex === null ? "" : (cells[categoryIndex] ?? "").trim();
    const filled = cells.filter((entry) => entry.trim() !== "").length;
    let parseError: string | null = null;

    if (filled > 0 && cells.length < minimumColumns) {
      parseError = `Row ${sourceRow} has ${cells.length} columns. It needs ${BULK_REQUIRED_COLUMNS.length}: ${BULK_REQUIRED_COLUMNS.join(", ")}.`;
    } else if (filled > 0 && map && cells.length > headerColumns) {
      parseError = `Row ${sourceRow} has ${cells.length} columns but the header has ${headerColumns}.`;
    } else if (filled > 0 && !map && cells.length > BULK_COLUMNS.length) {
      parseError = `Row ${sourceRow} has ${cells.length} columns. It needs ${BULK_REQUIRED_COLUMNS.length}, or ${BULK_COLUMNS.length} with ${BULK_UNIT_COLUMN}: ${BULK_COLUMNS.join(", ")}.`;
    }

    return {
      id: newBulkId(),
      sourceRow,
      name: cell(0).replace(/\s+/g, " "),
      quantity: cell(1),
      buyingPrice: cell(2),
      sellingPrice: cell(3),
      unit: unitCell,
      category: categoryCell.replace(/\s+/g, " "),
      parseError,
    };
  });

  return { rows, errors };
}

export function blankBulkRow(sourceRow: number): BulkRow {
  return {
    id: newBulkId(),
    sourceRow,
    name: "",
    quantity: "",
    buyingPrice: "",
    sellingPrice: "",
    unit: "",
    category: "",
    parseError: null,
  };
}

/** "-5" and "5-" must both fail; a stray minus must never become a price. */
function negativeAmount(value: string): boolean {
  return /^\s*-/.test(value.replace(/[^\d\s,.-]/g, "")) || /-\s*$/.test(value.trim());
}

function parseAmount(value: string): number | null {
  const withoutCurrency = value.replace(/kshs?|kes|shs?|\/[-=]?|,/gi, "").trim();
  if (/^-/.test(withoutCurrency)) return null;
  const cleaned = withoutCurrency.replace(/[^0-9.]/g, "");
  if (!cleaned || cleaned === "." || /\.\./.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function parseQuantity(value: string): number | null {
  const withoutSeparators = value.replace(/,/g, "").trim();
  if (/^-/.test(withoutSeparators)) return null;
  const cleaned = withoutSeparators.replace(/[^0-9.]/g, "");
  if (!cleaned || cleaned === "." || /\.\./.test(cleaned)) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function normalizedName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export interface BulkExistingProduct {
  id: string;
  name: string;
}

/**
 * Checks every row against SAVO's product rules.
 *
 * Names are compared case- and space-insensitively, the same way the database
 * matches them. A clash is blocking, not a silent overwrite: this screen adds
 * products only, so changing an existing one stays a deliberate edit.
 */
export function validateBulkRows(
  rows: BulkRow[],
  existing: BulkExistingProduct[],
  /** The shop's category names. A row may only use one of these. */
  categories: string[] = [],
): Record<string, BulkRowIssues> {
  const issues: Record<string, BulkRowIssues> = {};
  const existingNames = new Map(existing.map((product) => [normalizedName(product.name), product]));
  const categoryNames = new Map(
    categories.map((name) => [normalizedName(name), name.trim()] as const),
  );
  const seen = new Map<string, BulkRow>();

  for (const row of rows) {
    const blocking: string[] = [];
    const warnings: string[] = [];
    let duplicate = false;
    const name = row.name.trim();

    if (row.parseError) blocking.push(row.parseError);
    if (name.length < 2) blocking.push("Product name: add a name.");
    else if (name.length > 120) blocking.push("Product name: use 120 characters or fewer.");

    const quantity = row.quantity.trim() ? parseQuantity(row.quantity) : null;
    if (!row.quantity.trim()) blocking.push("Quantity: add how many you have.");
    else if (negativeAmount(row.quantity)) blocking.push("Quantity: cannot be negative.");
    else if (quantity === null) blocking.push("Quantity: must be a number.");

    const buying = row.buyingPrice.trim() ? parseAmount(row.buyingPrice) : null;
    if (!row.buyingPrice.trim()) blocking.push("Buying price: add what you paid.");
    else if (negativeAmount(row.buyingPrice)) blocking.push("Buying price: cannot be negative.");
    else if (buying === null) blocking.push("Buying price: must be a number.");

    const selling = row.sellingPrice.trim() ? parseAmount(row.sellingPrice) : null;
    if (!row.sellingPrice.trim()) blocking.push("Selling price: add the price you sell at.");
    else if (negativeAmount(row.sellingPrice)) blocking.push("Selling price: cannot be negative.");
    else if (selling === null) blocking.push("Selling price: must be a number.");
    else if (selling <= 0) blocking.push("Selling price: must be above zero.");

    const unitText = row.unit.trim();
    if (unitText && !normalizeUnit(unitText)) {
      blocking.push(
        `Unit: "${unitText}" is not a SAVO unit. Use one of ${STOCK_UNITS.join(", ")}.`,
      );
    }

    const categoryText = row.category.trim();
    if (categoryText && !categoryNames.has(normalizedName(categoryText))) {
      blocking.push(
        categoryNames.size === 0
          ? `Category: this shop has no categories yet. Remove "${categoryText}", or add the category on a product first.`
          : `Category: "${categoryText}" is not one of your categories. Use ${categories.join(", ")}, or leave it blank.`,
      );
    }

    if (buying !== null && selling !== null && buying > selling) {
      warnings.push("Buying price: higher than the selling price. Check the two columns.");
    }

    const key = normalizedName(name);
    if (key) {
      const existingMatch = existingNames.get(key);
      const earlier = seen.get(key);
      if (existingMatch) {
        duplicate = true;
        blocking.push(
          "Product name: already in your catalogue. Remove this row to avoid a duplicate.",
        );
      } else if (earlier) {
        duplicate = true;
        blocking.push(`Product name: the same name is on row ${earlier.sourceRow}.`);
      } else {
        seen.set(key, row);
      }
    }

    issues[row.id] = { blocking, warnings, duplicate };
  }

  return issues;
}

export interface BulkCounts {
  total: number;
  ready: number;
  errors: number;
  duplicates: number;
}

export function countBulkRows(rows: BulkRow[], issues: Record<string, BulkRowIssues>): BulkCounts {
  let ready = 0;
  let errors = 0;
  let duplicates = 0;
  for (const row of rows) {
    const rowIssues = issues[row.id];
    if (rowIssues?.duplicate) duplicates += 1;
    if ((rowIssues?.blocking.length ?? 0) > 0) errors += 1;
    else ready += 1;
  }
  return { total: rows.length, ready, errors, duplicates };
}

/** Builds the RPC payload. Only rows with no blocking problem are sent. */
export function toBulkPayload(
  rows: BulkRow[],
  issues: Record<string, BulkRowIssues>,
): ImportRowPayload[] {
  return rows
    .filter((row) => (issues[row.id]?.blocking.length ?? 0) === 0)
    .map((row) => ({
      name: row.name.trim(),
      selling_price: parseAmount(row.sellingPrice),
      buying_price: parseAmount(row.buyingPrice),
      quantity: parseQuantity(row.quantity),
      unit: normalizeUnit(row.unit) || null,
      category: row.category.trim() || null,
      barcode: null,
      mode: "create" as const,
      product_id: null,
    }));
}
