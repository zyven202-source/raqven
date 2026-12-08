/**
 * SAVO — AI Stock Import (server side).
 *
 * Reads a photographed handwritten stock list with a vision-capable Groq model
 * and returns rows that have passed a strict, independent validation pass.
 *
 * Principles:
 *  - The configured assistant model is inspected, not assumed. If it cannot see
 *    images, a vision model is chosen only from what this Groq account actually
 *    lists. When nothing usable exists, the caller is told plainly — a
 *    text-only model is never asked to "read" a photograph.
 *  - The model's answer is untrusted. Every field is re-typed and range-checked
 *    here before it reaches the browser, and the browser validates again before
 *    the database function accepts anything.
 *  - Only the caller's own shop is used, resolved from `shop_members`.
 *  - The image is never written to storage; it exists only in this request.
 */
import {
  chatCompletion,
  groqConfig,
  listModels,
  type ChatContentPart,
} from "./groq.ts";
import { HttpError } from "./http.ts";

/** Vision models Groq has documented. Order is preference, not a promise. */
const VISION_MODEL_CANDIDATES = [
  "qwen/qwen3.8-27b",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "meta-llama/llama-4-maverick-17b-128e-instruct",
  "meta-models/muse-spark-open",
] as const;

/** A model id that is known to accept image input. */
const VISION_ID = /qwen3(\.\d+)?-(vl|\d)|qwen3-vl|llama-?4-(scout|maverick)|muse-spark|pixtral|llava/i;

const MAX_ITEMS = 60;
const MAX_IMAGE_CHARS = 6_000_000; // ≈4.5 MB of base64; the client sends far less.
const IMAGE_DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=\r\n]+$/;

const UNITS = new Set([
  "pc", "kg", "g", "ltr", "ml", "pack", "crate", "dozen", "metre",
  "bag", "box", "bottle", "sachet", "tin", "bundle", "roll", "pair",
  "set", "tray", "carton", "slice", "bunch", "tin",
]);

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
  gram: "g",
  grams: "g",
  litre: "ltr",
  litres: "ltr",
  liter: "ltr",
  liters: "ltr",
  l: "ltr",
  doz: "dozen",
  packet: "pack",
  packets: "pack",
  pkt: "pack",
  pkts: "pack",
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

const STOCK_IMPORT_SYSTEM = `You read a photographed handwritten stock or price list from a Kenyan shop and return the products written on it.

Return ONE JSON object, no prose and no markdown fence:
{"items":[{"product_name":"","selling_price":null,"purchase_price":null,"quantity":null,"unit":null,"category":null,"barcode":null,"confidence":0.0,"needs_review":false,"crossed_out":false,"note":null}]}

RULES
1. Transcribe only what is visibly written. Never guess, complete or invent a value. Use null when a value is absent, illegible or ambiguous.
2. Prices are Kenyan shillings. Strip "KSh", "KES", "/=" and thousands separators; return a number only.
3. Never swap columns. "SP", "selling", "retail" is selling_price. "BP", "buying", "cost", "wholesale" is purchase_price. A quantity column ("qty", "stock", "no.") is quantity. If two prices appear without a label, set BOTH prices to null, needs_review true, and note "Two unlabelled prices".
4. quantity is the number written, not a computed total. "2 doz" is quantity 2 with unit "dozen"; "500g" as a pack size is NOT a quantity.
5. unit is one of: pc, kg, g, ltr, ml, pack, crate, dozen, metre, bag, box, bottle, sachet, tin, bundle, roll, pair, set, tray, carton. Use null if no unit is written.
6. category is only what the list itself groups items under (a heading, column, or bracket). Otherwise null. Never invent a category.
7. barcode only when digits are explicitly printed and clearly readable. Otherwise null.
8. A crossed-out, struck-through, ticked-as-done or otherwise deleted line: crossed_out true and needs_review true.
9. confidence is 0–1 for the whole row. Below 0.6 means a person must check it. Set needs_review true for crossed-out rows, unreadable values, or any doubt.
10. Ignore the shop name, dates, page numbers, totals, subtotals, phone numbers, addresses, signatures and arithmetic. Do not compute totals.
11. Keep the written spelling of the product, including Swahili or sheng, but remove leading bullets, row numbers and stray punctuation.
12. Return every product line you can see, up to ${MAX_ITEMS}. If the image is not a stock list, return {"items":[]}.`;

let modelCache: { at: number; models: string[] } | null = null;
let modelRequest: Promise<string[]> | null = null;

async function availableModels(apiKey: string): Promise<string[]> {
  const now = Date.now();
  if (modelCache && now - modelCache.at < 5 * 60_000) return modelCache.models;
  if (!modelRequest) {
    modelRequest = listModels(apiKey)
      .then((models) => {
        modelCache = { at: Date.now(), models };
        return models;
      })
      .finally(() => {
        modelRequest = null;
      });
  }
  return modelRequest;
}

/**
 * Chooses a model that can actually see, and says why when none can.
 *
 * `GROQ_VISION_MODEL` lets the operator pin one. Otherwise the configured
 * assistant model is used only if it is a known vision model and the account
 * lists it; failing that, the first documented vision model the account has.
 */
export async function resolveVisionModel(
  apiKey: string,
  configuredModel: string,
): Promise<string> {
  let models: string[];
  try {
    models = await availableModels(apiKey);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(
      "provider_unavailable",
      "Could not ask Groq which models this account can use. Try again.",
      502,
    );
  }

  const requested = (Deno.env.get("GROQ_VISION_MODEL") ?? "").trim();
  const candidates = [
    ...(requested ? [requested] : []),
    ...(configuredModel && VISION_ID.test(configuredModel) ? [configuredModel] : []),
    ...VISION_MODEL_CANDIDATES,
  ];

  for (const candidate of candidates) {
    if (models.includes(candidate) && VISION_ID.test(candidate)) return candidate;
  }

  throw new HttpError(
    "not_configured",
    "No image-capable Groq model is available on this account. Enable a vision model such as qwen/qwen3.8-27b or set GROQ_VISION_MODEL, then try again.",
    503,
  );
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned ? cleaned.slice(0, max) : null;
}

/** Reads a number the model may have written as a string with separators. */
function number(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[^0-9.\-]/g, "");
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeUnit(value: unknown): string | null {
  const raw = text(value, 16);
  if (!raw) return null;
  const lower = raw.toLowerCase().replace(/\.$/, "");
  const mapped = UNIT_ALIASES[lower] ?? lower;
  if (!UNITS.has(mapped)) return null;
  return mapped;
}

export interface StockImportItem {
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

function extractJson(value: string): Record<string, unknown> | null {
  const cleaned = value.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Validates one model row. Returns null when there is no usable product name.
 * Negative or absurd numbers become null (flagged), never a silent clamp.
 */
export function parseItem(entry: unknown): StockImportItem | null {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const row = entry as Record<string, unknown>;

  const name = text(row["product_name"] ?? row["name"], 120);
  if (!name) return null;

  const price = (key: string) => {
    const value = number(row[key]);
    if (value === null) return null;
    if (value < 0 || value > 9_999_999_999.99) return null;
    return Math.round(value * 100) / 100;
  };

  const rawQuantity = number(row["quantity"]);
  const quantity =
    rawQuantity !== null && rawQuantity >= 0 && rawQuantity <= 9_999_999_999.999
      ? Math.round(rawQuantity * 1000) / 1000
      : null;

  const rawConfidence = number(row["confidence"]);
  const confidence =
    rawConfidence === null ? 0.5 : Math.min(1, Math.max(0, rawConfidence));

  const barcodeRaw = text(row["barcode"], 64)?.replace(/\s+/g, "") ?? null;
  const barcode =
    barcodeRaw && /^[A-Za-z0-9-]{4,64}$/.test(barcodeRaw) ? barcodeRaw : null;

  const note = text(row["note"], 160);
  const crossedOut = row["crossed_out"] === true;

  return {
    product_name: name,
    selling_price: price("selling_price"),
    purchase_price: price("purchase_price"),
    quantity,
    unit: normalizeUnit(row["unit"]),
    category: text(row["category"], 60),
    barcode,
    confidence,
    needs_review:
      row["needs_review"] === true ||
      crossedOut ||
      confidence < 0.6 ||
      price("selling_price") === null,
    crossed_out: crossedOut,
    note,
  };
}

/**
 * One extraction request.
 *
 * The shop has already been proven from membership by the caller. The image is
 * checked for type and size here before it is put on the wire.
 */
export async function handleStockImport(input: {
  image: unknown;
  shopId: string;
  shopName: string | null;
  currency: string;
  consumeTokens: (usage: { input: number; output: number }) => Promise<void>;
}): Promise<Response> {
  const { shopId, shopName, currency } = input;
  void shopId;
  void shopName;

  const image = input.image;
  const dataUrl =
    image && typeof image === "object"
      ? (image as { data?: unknown }).data
      : undefined;

  if (typeof dataUrl !== "string" || !IMAGE_DATA_URL.test(dataUrl)) {
    throw new HttpError(
      "bad_request",
      "Send a JPG, PNG or WebP photograph of the list.",
      400,
    );
  }
  if (dataUrl.length > MAX_IMAGE_CHARS) {
    throw new HttpError(
      "bad_request",
      "That photograph is too large. Take it again with the camera, or choose a smaller image.",
      413,
    );
  }

  const config = groqConfig();
  if (!config.apiKey) {
    throw new HttpError(
      "not_configured",
      "AI stock import is not configured on this deployment.",
      503,
    );
  }

  const model = await resolveVisionModel(config.apiKey, config.model);

  const content: ChatContentPart[] = [
    { type: "text", text: "Read this stock list and return the JSON described." },
    { type: "image_url", image_url: { url: dataUrl } },
  ];

  const messages = [
    { role: "system" as const, content: STOCK_IMPORT_SYSTEM },
    { role: "user" as const, content },
  ];

  let completion;
  try {
    completion = await chatCompletion({
      apiKey: config.apiKey,
      model,
      messages,
      maxTokens: 3000,
      temperature: 0,
      timeoutMs: 55_000,
      jsonMode: true,
    });
  } catch (error) {
    // Not every image model accepts `response_format`; a 400 about it is not a
    // reason to fail the import, so retry once without JSON mode.
    if (
      error instanceof HttpError &&
      error.code === "provider_model" &&
      /response_format|json/i.test(error.message)
    ) {
      completion = await chatCompletion({
        apiKey: config.apiKey,
        model,
        messages,
        maxTokens: 3000,
        temperature: 0,
        timeoutMs: 55_000,
      });
    } else {
      throw error;
    }
  }

  await input.consumeTokens(completion.usage);

  if (completion.finishReason === "length") {
    throw new HttpError(
      "bad_request",
      "That list is too long for one photograph. Split it into two pictures and import each.",
      413,
    );
  }

  const parsed = extractJson(completion.content);
  if (!parsed || !Array.isArray(parsed["items"])) {
    throw new HttpError(
      "provider_unavailable",
      "The model could not read that list. Hold the phone steady, use good light, and try again.",
      502,
    );
  }

  const rawItems = parsed["items"] as unknown[];
  const items: StockImportItem[] = [];
  for (const entry of rawItems) {
    if (items.length >= MAX_ITEMS) break;
    const item = parseItem(entry);
    if (item) items.push(item);
  }

  if (items.length === 0) {
    throw new HttpError(
      "bad_request",
      "No products were legible in that photograph. Try again with the whole list in frame and better light.",
      422,
    );
  }

  return new Response(
    JSON.stringify({
      items,
      model: completion.model || model,
      vision: true,
      currency,
      truncated: rawItems.length > MAX_ITEMS,
      dropped: Math.max(0, rawItems.length - items.length),
    }),
    { status: 200, headers: { "content-type": "application/json; charset=utf-8" } },
  );
}
