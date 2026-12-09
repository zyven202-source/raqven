# AI Stock Import

Photograph a handwritten stock list, check what SAVO read, then import the rows
into the shop's catalogue. Prices are KES by default because they come from the
shop record, not from the model.

## The flow

1. **Inventory → AI import.** Two inputs: the phone camera (`capture="environment"`)
   and the gallery. The sheet is a bottom drawer, sized for one hand.
2. **The browser compresses the photo** (long edge 1800px, JPEG) and sends it to
   the `savo-ai` edge function. It is not uploaded to storage and is not kept.
3. **Groq reads it with a vision model.** The configured assistant model is
   checked against the account's model list first; if it cannot see images, a
   documented vision model is used instead. If the account has none, the screen
   says so — a text-only model is never asked to read a photograph.
4. **The response is validated twice** — once by the function and again by
   `src/lib/stock-import.ts` — then shown as editable rows.
5. **Nothing is written until “Import N products”.** Closing the sheet or
   cancelling a slow read changes nothing.
6. **`bulk_import_products` writes the batch** in one transaction with per-row
   savepoints, and returns the database's own result for each row.

## Data rules

- Missing stays missing: a value the model cannot read is `null`, and the row is
  marked for review. No price or quantity is invented.
- Selling and buying prices are separate fields and are never inferred from a
  quantity or from each other. Two unlabelled prices become `null` and a review
  flag.
- Crossed-out lines default to **Skip**, and are always labelled.
- Existing products are matched by barcode, then by case-insensitive name,
  inside the caller's shop only. The reviewer chooses **Add stock**, **Update
  details** or **Skip**; nothing is overwritten silently.
- A create row that matches an existing product is blocked in the review screen,
  not left to fail in the database.

## Database

`supabase/migrations/20261208120000_savo_ai_stock_import.sql`

- `stock_import_batches` — one row per confirmed import, uniquely keyed by
  `(shop_id, client_batch_id)`. RLS lets members read it; the client cannot write
  it.
- `bulk_import_products(p_shop_id, p_client_batch_id, p_rows)` —
  `SECURITY DEFINER`, re-checks `is_shop_member(p_shop_id)`, takes the acting user
  from `auth.uid()`, and validates every price, quantity, unit and barcode itself.
  It writes products plus their `opening`/`stock_in` movements, creates a category
  only for a row that may write one, and returns per-row results.
- Repeat submissions with the same batch id return the stored result
  (`replayed: true`) behind an advisory lock, so a lost response cannot add stock
  twice.
- Batches are limited to 100 rows; the model response to 60 products.

## Edge function

`supabase/functions/savo-ai/stock-import.ts` and the `stock_import` action in
`index.ts`.

Limits: JPEG/PNG/WebP data URL only, ~4.5 MB encoded, one image per request, and
the existing per-account daily quota is consumed before the provider is called.
The provider error mapping (timeout, rate limit, missing model, bad key) is the
same one the assistant uses.

Optional environment:

| Variable            | Purpose                                                   |
| ------------------- | --------------------------------------------------------- |
| `GROQ_VISION_MODEL` | Pin a specific vision model id. Otherwise SAVO picks one. |

No new secret is required: the function uses the existing `GROQ_API_KEY`.

## Deploying

One command applies the migration, deploys the function and smoke-tests it:

```bash
bun run backend:deploy   # migrate + deploy + smoke
bun run backend:smoke    # smoke only, against what is already live
```

`SUPABASE_ACCESS_TOKEN` in `.env.local` must be a current personal access token
for the project's account. The script checks it before changing anything, skips
the migration when its version is already recorded, then verifies the table, the
RPC and RLS directly before deploying.

The smoke test always checks that an unauthenticated request is refused. It then
signs in and sends a price list through the vision model. The sign-in needs no
password: the script uses the first active shop owner, or `SAVO_SMOKE_EMAIL`
when it is set, and mints a one-time sign-in link with the project's
`service_role` key (read with `SUPABASE_ACCESS_TOKEN`, or taken from
`SUPABASE_SERVICE_ROLE_KEY`). No email is sent. `SAVO_SMOKE_PASSWORD` still works
if you prefer password sign-in. The test writes no products and stores no
photograph. It only says that no photograph was read when no shop account exists
to sign in as.

The list is drawn by the script, which needs a font with real glyphs on the
machine running it. On a machine with no font the letters come out as empty
boxes, so the script checks the drawing first and reports a missing font instead
of a backend failure. Point
`SAVO_SMOKE_IMAGE` at a photograph of a real written list to smoke-test with
handwriting instead of the drawn one:

```bash
SAVO_SMOKE_IMAGE=/path/to/list.jpg bun run backend:smoke
```

The inventory screen asks the function's `stock_import_status` action before it
renders the AI import entry point, so a site deployed ahead of the backend shows
no dead button — and the button appears on the next load after the command runs.
The answer is reused for one minute, and a failed probe retries once after a
second, so one dropped request cannot hide the button. While the probe has no
ready answer it checks again every minute, so after a real outage the button
returns within a minute without a reload.

## Verification

```bash
bun scripts/verify-stock-import.mjs   # 53 review/validation checks
```

The checks cover missing and invalid prices, missing quantities, duplicates,
crossed-out rows, existing products, mode selection and the exact RPC payload.
They do not call a model. A real extraction and a real import need the deployed
function and migration.
