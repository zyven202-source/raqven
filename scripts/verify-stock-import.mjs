#!/usr/bin/env node
/**
 * Checks the AI stock import review rules without a browser, a model or a
 * database. These are the decisions that keep bad model output out of
 * inventory: missing prices, invalid amounts, duplicates, crossed-out lines,
 * existing products and the exact payload the RPC receives.
 *
 *   bun scripts/verify-stock-import.mjs
 */
import { parseItem } from "../supabase/functions/savo-ai/stock-import.ts";
import {
  blankDraft,
  draftFromExtracted,
  normalizeExtractedItem,
  parseAmount,
  parseQuantity,
  toImportPayload,
  validRowCount,
  validateRows,
  summarizeSummary,
  STOCK_UNITS,
} from "../src/lib/stock-import.ts";

let passed = 0;
const failures = [];

function check(name, condition, detail = "") {
  if (condition) {
    passed += 1;
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function item(overrides = {}) {
  return {
    product_name: "Sugar 1kg",
    selling_price: 160,
    purchase_price: 140,
    quantity: 12,
    unit: "kg",
    category: null,
    barcode: null,
    confidence: 0.9,
    needs_review: false,
    crossed_out: false,
    note: null,
    ...overrides,
  };
}

const products = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Sugar 1kg",
    barcode: "6161100000011",
    selling_price: 160,
    buying_price: 140,
    unit: "kg",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: "Blue Band 250g",
    barcode: null,
    selling_price: 250,
    buying_price: 210,
    unit: "pc",
  },
];

// ---------------------------------------------------------------- input shape
check("missing name is dropped", normalizeExtractedItem({ product_name: "" }) === null);
check("array input is dropped", normalizeExtractedItem([1, 2]) === null);
check("null input is dropped", normalizeExtractedItem(null) === null);

const normalized = normalizeExtractedItem({
  product_name: "  Omo   500g ",
  selling_price: "150",
  purchase_price: -5,
  quantity: "3",
  unit: "Kilos",
  barcode: "12",
  confidence: 4,
});
check("name is trimmed and collapsed", normalized?.product_name === "Omo 500g");
check("negative buying price is discarded", normalized?.purchase_price === null);
check("unit alias becomes kg", normalized?.unit === "kg");
check("short barcode is discarded", normalized?.barcode === null);
check("confidence is clamped", normalized?.confidence === 1);

// --------------------------------------------------------------------- money
check("plain amount", parseAmount("160") === 160);
check("thousands separators", parseAmount("KSh 1,200.50") === 1200.5);
check("trailing slash-dash", parseAmount("45/-") === 45);
check("empty amount", parseAmount("") === null);
check("letters only", parseAmount("abc") === null);
check("negative amount", parseAmount("-20") === null);
check("quantity parses decimals", parseQuantity("2.5") === 2.5);
check("negative quantity", parseQuantity("-1") === null);

// ------------------------------------------------------------ draft creation
const existingSugar = draftFromExtracted(item(), products);
check(
  "matching name selects the existing product",
  existingSugar.existingProductId === products[0].id,
);
check("existing product with stock defaults to increase", existingSugar.mode === "increase");

const existingByBarcode = draftFromExtracted(
  item({ product_name: "Sukari", barcode: "6161100000011", quantity: 4 }),
  products,
);
check(
  "barcode match wins over a different spelling",
  existingByBarcode.existingProductId === products[0].id,
);

const newProduct = draftFromExtracted(item({ product_name: "Maize flour 2kg" }), products);
check("unmatched row is a new product", newProduct.mode === "create");

const crossed = draftFromExtracted(
  item({ product_name: "Milk 500ml", crossed_out: true }),
  products,
);
check("crossed-out row defaults to skip", crossed.mode === "skip");

// --------------------------------------------------------------- validation
function issuesFor(rows) {
  return validateRows(rows, products);
}

const missingPrice = { ...blankDraft(), name: "Salt 1kg", quantity: "10" };
const missingPriceIssues = issuesFor([missingPrice])[missingPrice.id];
check(
  "missing selling price blocks a new row",
  missingPriceIssues.blocking.some((message) => /selling price/i.test(message)),
);

const zeroPrice = { ...blankDraft(), name: "Salt 1kg", sellingPrice: "0", quantity: "10" };
check(
  "zero selling price blocks",
  issuesFor([zeroPrice])[zeroPrice.id].blocking.some((message) => /above zero/i.test(message)),
);

const negativePrice = { ...blankDraft(), name: "Salt 1kg", sellingPrice: "-10", quantity: "10" };
check(
  "negative selling price blocks",
  issuesFor([negativePrice])[negativePrice.id].blocking.length > 0,
);

const missingQuantity = { ...blankDraft(), name: "Salt 1kg", sellingPrice: "40" };
check(
  "missing quantity blocks a new row",
  issuesFor([missingQuantity])[missingQuantity.id].blocking.some((message) =>
    /quantity/i.test(message),
  ),
);

const duplicateRows = [
  { ...blankDraft(), name: "Salt 1kg", sellingPrice: "40", quantity: "10" },
  { ...blankDraft(), name: " salt   1KG ", sellingPrice: "42", quantity: "5" },
];
const duplicateIssues = issuesFor(duplicateRows);
check(
  "duplicate names are warned",
  duplicateIssues[duplicateRows[1].id].warnings.some((message) => /same name/i.test(message)),
);

const existingAsNew = { ...blankDraft(), name: "Sugar 1kg", sellingPrice: "170", quantity: "5" };
check(
  "creating a product that already exists blocks",
  issuesFor([existingAsNew])[existingAsNew.id].blocking.some((message) =>
    /already in your catalogue/i.test(message),
  ),
);

const increaseZero = {
  ...blankDraft(),
  name: "Sugar 1kg",
  mode: "increase",
  existingProductId: products[0].id,
  quantity: "0",
};
check(
  "adding zero stock blocks",
  issuesFor([increaseZero])[increaseZero.id].blocking.some((message) =>
    /how many to add/i.test(message),
  ),
);

const updateWithoutProduct = { ...blankDraft(), name: "Sugar 1kg", mode: "update" };
check(
  "update without an existing product blocks",
  issuesFor([updateWithoutProduct])[updateWithoutProduct.id].blocking.length > 0,
);

const badBarcode = {
  ...blankDraft(),
  name: "Salt 1kg",
  sellingPrice: "40",
  quantity: "1",
  barcode: "12",
};
check(
  "short barcode blocks",
  issuesFor([badBarcode])[badBarcode.id].blocking.some((message) => /barcode/i.test(message)),
);

const warningOnly = {
  ...blankDraft(),
  name: "Salt 1kg",
  sellingPrice: "40",
  quantity: "3",
  buyingPrice: "",
};
const warningIssues = issuesFor([warningOnly])[warningOnly.id];
check("missing buying price only warns", warningIssues.blocking.length === 0);
check(
  "missing buying price is explained",
  warningIssues.warnings.some((message) => /buying price/i.test(message)),
);

const lowConfidence = draftFromExtracted(item({ confidence: 0.3 }), products);
check(
  "low confidence is surfaced",
  issuesFor([lowConfidence])[lowConfidence.id].warnings.some((message) => /unsure/i.test(message)),
);

// ------------------------------------------------------------------ payload
const valid = [
  {
    ...blankDraft(),
    name: "Salt 1kg",
    sellingPrice: "KSh 40",
    buyingPrice: "25",
    quantity: "10",
    unit: "kg",
  },
  { ...blankDraft(), name: "", sellingPrice: "10", quantity: "1" },
  { ...blankDraft(), name: "Crossed", sellingPrice: "10", quantity: "2", mode: "skip" },
];
const validIssues = issuesFor(valid);
check("only valid rows count as ready", validRowCount(valid, validIssues) === 1);
const payload = toImportPayload(valid, validIssues);
check("payload excludes invalid and skipped rows", payload.length === 1);
check("payload parses money", payload[0]?.selling_price === 40 && payload[0]?.buying_price === 25);
check("payload keeps the unit", payload[0]?.unit === "kg");
check("new rows send no product id", payload[0]?.product_id === null);

const increaseRow = {
  ...blankDraft(),
  name: "Sugar 1kg",
  mode: "increase",
  existingProductId: products[0].id,
  quantity: "6",
};
const increasePayload = toImportPayload([increaseRow], issuesFor([increaseRow]));
check("existing rows send their product id", increasePayload[0]?.product_id === products[0].id);
check("existing rows keep their mode", increasePayload[0]?.mode === "increase");

// ------------------------------------------------- server-side output parser
const serverItem = parseItem({
  product_name: "Milk 500ml",
  selling_price: "KSh 60",
  purchase_price: 50,
  quantity: "6",
  unit: "bottles",
  confidence: "0.8",
});
check("server parser reads a string price", serverItem?.selling_price === 60);
check("server parser normalises a unit", serverItem?.unit === "bottle");
check("server parser keeps confidence", serverItem?.confidence === 0.8);

const badServerItem = parseItem({
  product_name: "Bad row",
  selling_price: -20,
  quantity: -3,
  unit: "elephants",
  barcode: "ab",
  confidence: 9,
});
check("server parser drops a negative price", badServerItem?.selling_price === null);
check("server parser drops a negative quantity", badServerItem?.quantity === null);
check("server parser drops an unknown unit", badServerItem?.unit === null);
check("server parser drops a short barcode", badServerItem?.barcode === null);
check("server parser clamps confidence", badServerItem?.confidence === 1);
check("negative price is marked for review", badServerItem?.needs_review === true);
check("nameless model row is dropped", parseItem({ selling_price: 10 }) === null);
check(
  "crossed-out row is flagged",
  parseItem({ product_name: "Old line", crossed_out: true })?.needs_review === true,
);

// -------------------------------------------------------------- other basics
check(
  "every unit option is short",
  STOCK_UNITS.every((unit) => unit.length <= 8),
);
check(
  "summary reads like a sentence",
  /2 added/.test(
    summarizeSummary({
      batch_id: "x",
      row_count: 2,
      imported: 2,
      updated: 0,
      restocked: 0,
      skipped: 0,
      failed: 0,
      results: [],
      replayed: false,
    }),
  ),
);

console.log(`${passed}/${passed + failures.length} stock-import checks passed`);
if (failures.length) {
  console.error(`\n${failures.length} failure(s):\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
