-- ============================================================================
-- SAVO — AI stock import
--
-- Why this migration exists
--   The AI import reads a photographed list and produces rows in the browser.
--   Committing those rows one request at a time cannot be made safe: a dropped
--   connection leaves half a delivery on the shelf, and a retry after a lost
--   response adds every unit a second time.
--
--   So the write is one PostgreSQL function. It validates every row itself
--   (the browser and the model are both untrusted), books opening stock through
--   the same ledger columns `record_stock_movement` uses, and stores the result
--   under a client-generated batch id. A repeated submission of the same batch
--   returns the stored answer instead of touching inventory again.
--
--   Per-row savepoints mean one bad line is reported and skipped while the rest
--   of the batch commits — the same behaviour a shopkeeper expects when a list
--   has one illegible price.
--
-- Trust model
--   * SECURITY DEFINER because the batch ledger is deliberately not writable by
--     the browser. The function re-checks membership itself and takes the user
--     from auth.uid(); `p_shop_id` is only ever verified against that identity.
--   * Every price, quantity, unit and name is range-checked here, not trusted
--     from the client or the model.
--   * Existing products are matched only inside the caller's shop. A supplied
--     product id that belongs to another shop is refused, never adopted.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) The batch ledger: one row per confirmed import, keyed by the client's id.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_import_batches (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id         UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  client_batch_id UUID NOT NULL,
  created_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  row_count       INTEGER NOT NULL DEFAULT 0,
  result          JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT stock_import_batches_one_per_client UNIQUE (shop_id, client_batch_id)
);

COMMENT ON TABLE public.stock_import_batches IS
  'One row per confirmed AI stock import. The unique (shop_id, client_batch_id) pair is what makes a retried submission safe: it returns the stored result instead of importing twice.';

ALTER TABLE public.stock_import_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stock_import_batches_select ON public.stock_import_batches;
CREATE POLICY stock_import_batches_select ON public.stock_import_batches
  FOR SELECT TO authenticated
  USING (public.is_shop_member(shop_id));

-- Reads only. The function below is the only writer.
REVOKE ALL ON public.stock_import_batches FROM anon;
REVOKE ALL ON public.stock_import_batches FROM authenticated;
GRANT SELECT ON public.stock_import_batches TO authenticated;

CREATE INDEX IF NOT EXISTS stock_import_batches_shop_created_idx
  ON public.stock_import_batches(shop_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 2) bulk_import_products — validate, create/update/restock, record the batch.
--
--    p_rows: [
--      {
--        "name": text,                 -- required
--        "selling_price": number|null,
--        "buying_price": number|null,
--        "quantity": number|null,
--        "unit": text|null,
--        "category": text|null,
--        "barcode": text|null,
--        "mode": "create"|"update"|"increase"|"skip",
--        "product_id": uuid|null       -- an existing row the user chose
--      }
--    ]
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bulk_import_products(
  p_shop_id         UUID,
  p_client_batch_id UUID,
  p_rows            JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid          UUID := auth.uid();
  v_existing     JSONB;
  v_row          JSONB;
  v_index        INTEGER := -1;
  v_results      JSONB := '[]'::jsonb;
  v_status       TEXT;
  v_error        TEXT;
  v_name         TEXT;
  v_mode         TEXT;
  v_unit         TEXT;
  v_category     TEXT;
  v_barcode      TEXT;
  v_sell         NUMERIC;
  v_buy          NUMERIC;
  v_qty          NUMERIC;
  v_threshold    NUMERIC;
  v_product_id   UUID;
  v_category_id  UUID;
  v_target       public.products;
  v_batch        JSONB;
  v_created      INTEGER := 0;
  v_updated      INTEGER := 0;
  v_restocked    INTEGER := 0;
  v_skipped      INTEGER := 0;
  v_failed       INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  IF p_shop_id IS NULL OR NOT public.is_shop_member(p_shop_id) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;

  IF p_client_batch_id IS NULL THEN
    RAISE EXCEPTION 'An import batch id is required' USING ERRCODE = '22023';
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Rows must be a JSON array' USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(p_rows) = 0 THEN
    RAISE EXCEPTION 'There is nothing to import' USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(p_rows) > 100 THEN
    RAISE EXCEPTION 'A single import is limited to 100 products' USING ERRCODE = '22023';
  END IF;

  -- Serialise retries of the same batch. Without this, two requests arriving
  -- together could both pass the "already imported?" read before either writes.
  PERFORM pg_advisory_xact_lock(
    hashtext('stock_import:' || p_shop_id::text || ':' || p_client_batch_id::text)
  );

  SELECT result INTO v_existing
    FROM public.stock_import_batches
   WHERE shop_id = p_shop_id AND client_batch_id = p_client_batch_id;

  IF v_existing IS NOT NULL THEN
    RETURN v_existing || jsonb_build_object('replayed', true);
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_index := v_index + 1;
    v_status := NULL;
    v_error := NULL;
    v_product_id := NULL;
    v_category_id := NULL;

    BEGIN
      IF v_row IS NULL OR jsonb_typeof(v_row) <> 'object' THEN
        RAISE EXCEPTION 'Row is not an object' USING ERRCODE = '22023';
      END IF;

      v_mode := lower(btrim(COALESCE(v_row->>'mode', 'create')));
      IF v_mode NOT IN ('create', 'update', 'increase', 'skip') THEN
        RAISE EXCEPTION 'Unknown action "%"', v_mode USING ERRCODE = '22023';
      END IF;

      -- Names are display data: strip control characters, collapse whitespace.
      v_name := regexp_replace(COALESCE(v_row->>'name', ''), '[[:cntrl:]]', '', 'g');
      v_name := regexp_replace(btrim(v_name), '\s+', ' ', 'g');
      v_name := left(v_name, 120);

      IF v_mode = 'skip' THEN
        v_status := 'skipped';
      ELSE
        IF length(v_name) < 2 THEN
          RAISE EXCEPTION 'A product name is required' USING ERRCODE = '22023';
        END IF;

        -- Parse and range-check each number independently. A bad price cannot
        -- hide behind a valid quantity.
        v_sell := NULLIF(v_row->>'selling_price', '')::numeric;
        v_buy := NULLIF(v_row->>'buying_price', '')::numeric;
        v_qty := NULLIF(v_row->>'quantity', '')::numeric;
        v_threshold := NULLIF(v_row->>'low_stock_threshold', '')::numeric;

        IF v_sell IS NOT NULL AND (v_sell < 0 OR v_sell > 9999999999.99) THEN
          RAISE EXCEPTION 'Selling price is out of range' USING ERRCODE = '22023';
        END IF;
        IF v_buy IS NOT NULL AND (v_buy < 0 OR v_buy > 9999999999.99) THEN
          RAISE EXCEPTION 'Buying price is out of range' USING ERRCODE = '22023';
        END IF;
        IF v_qty IS NOT NULL AND (v_qty < 0 OR v_qty > 9999999999.999) THEN
          RAISE EXCEPTION 'Quantity is out of range' USING ERRCODE = '22023';
        END IF;
        IF v_threshold IS NOT NULL AND (v_threshold < 0 OR v_threshold > 9999999999.999) THEN
          RAISE EXCEPTION 'Reorder level is out of range' USING ERRCODE = '22023';
        END IF;

        v_unit := lower(btrim(COALESCE(v_row->>'unit', '')));
        v_unit := NULLIF(v_unit, '');
        v_unit := CASE v_unit
          WHEN 'pcs' THEN 'pc'
          WHEN 'piece' THEN 'pc'
          WHEN 'pieces' THEN 'pc'
          WHEN 'kilo' THEN 'kg'
          WHEN 'kilos' THEN 'kg'
          WHEN 'kilogram' THEN 'kg'
          WHEN 'kilograms' THEN 'kg'
          WHEN 'gram' THEN 'g'
          WHEN 'grams' THEN 'g'
          WHEN 'litre' THEN 'ltr'
          WHEN 'litres' THEN 'ltr'
          WHEN 'liter' THEN 'ltr'
          WHEN 'liters' THEN 'ltr'
          WHEN 'l' THEN 'ltr'
          WHEN 'doz' THEN 'dozen'
          WHEN 'box' THEN 'box'
          WHEN 'boxes' THEN 'box'
          WHEN 'packet' THEN 'pack'
          WHEN 'packets' THEN 'pack'
          WHEN 'pkts' THEN 'pack'
          WHEN 'bottles' THEN 'bottle'
          WHEN 'bags' THEN 'bag'
          WHEN 'tins' THEN 'tin'
          WHEN 'sachets' THEN 'sachet'
          WHEN 'cartons' THEN 'carton'
          WHEN 'metres' THEN 'metre'
          WHEN 'meters' THEN 'metre'
          WHEN 'meter' THEN 'metre'
          ELSE v_unit
        END;
        IF v_unit IS NOT NULL AND v_unit !~ '^[a-z][a-z0-9 ./]{0,11}$' THEN
          RAISE EXCEPTION 'Unit "%" is not valid', v_unit USING ERRCODE = '22023';
        END IF;

        v_barcode := regexp_replace(btrim(COALESCE(v_row->>'barcode', '')), '\s+', '', 'g');
        v_barcode := NULLIF(left(v_barcode, 64), '');
        IF v_barcode IS NOT NULL AND length(v_barcode) < 4 THEN
          v_barcode := NULL;
        END IF;

        v_category := regexp_replace(btrim(COALESCE(v_row->>'category', '')), '\s+', ' ', 'g');
        v_category := NULLIF(left(v_category, 60), '');

        -- A category is only created for a row that may write one. An increase
        -- must never invent a category just because the list mentioned one.
        IF v_category IS NOT NULL AND v_mode IN ('create', 'update') THEN
          SELECT id INTO v_category_id
            FROM public.categories
           WHERE shop_id = p_shop_id AND lower(name) = lower(v_category)
           LIMIT 1;

          IF v_category_id IS NULL THEN
            INSERT INTO public.categories (shop_id, name)
            VALUES (p_shop_id, v_category)
            RETURNING id INTO v_category_id;
          END IF;
        END IF;

        -- Resolve the existing product, always inside this shop.
        IF NULLIF(v_row->>'product_id', '') IS NOT NULL THEN
          SELECT * INTO v_target
            FROM public.products
           WHERE id = (v_row->>'product_id')::uuid
             AND shop_id = p_shop_id;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'That product is not in this shop'
              USING ERRCODE = '22023';
          END IF;
        ELSIF v_barcode IS NOT NULL THEN
          SELECT * INTO v_target
            FROM public.products
           WHERE shop_id = p_shop_id AND barcode = v_barcode
           LIMIT 1;
        END IF;

        IF v_target.id IS NULL THEN
          SELECT * INTO v_target
            FROM public.products
           WHERE shop_id = p_shop_id AND lower(name) = lower(v_name)
           ORDER BY is_active DESC, created_at
           LIMIT 1;
        END IF;

        IF v_target.id IS NOT NULL THEN
          IF NOT v_target.is_active THEN
            RAISE EXCEPTION 'An archived product uses this name. Restore it first'
              USING ERRCODE = '22023';
          END IF;

          IF v_mode = 'create' THEN
            RAISE EXCEPTION 'Already in your catalogue' USING ERRCODE = '23505';
          ELSIF v_mode = 'update' THEN
            IF v_sell IS NOT NULL AND v_sell <= 0 THEN
              RAISE EXCEPTION 'Enter a selling price above zero' USING ERRCODE = '22023';
            END IF;

            UPDATE public.products
               SET name              = v_name,
                   selling_price     = COALESCE(round(v_sell, 2), selling_price),
                   buying_price      = COALESCE(round(v_buy, 2), buying_price),
                   unit              = COALESCE(v_unit, unit),
                   barcode           = COALESCE(v_barcode, barcode),
                   category_id       = COALESCE(v_category_id, category_id),
                   low_stock_threshold = COALESCE(v_threshold, low_stock_threshold)
             WHERE id = v_target.id;
            v_product_id := v_target.id;
            v_status := 'updated';

          ELSIF v_mode = 'increase' THEN
            IF v_qty IS NULL OR v_qty <= 0 THEN
              RAISE EXCEPTION 'Enter a quantity above zero' USING ERRCODE = '22023';
            END IF;

            INSERT INTO public.inventory_movements (
              shop_id, product_id, movement_type, quantity, unit_cost,
              balance_after, notes, user_id
            ) VALUES (
              p_shop_id, v_target.id, 'stock_in', round(v_qty, 3),
              round(COALESCE(v_buy, v_target.buying_price), 2),
              v_target.quantity + round(v_qty, 3),
              'AI stock import', v_uid
            );

            UPDATE public.products
               SET quantity = quantity + round(v_qty, 3),
                   buying_price = COALESCE(round(v_buy, 2), buying_price)
             WHERE id = v_target.id;
            v_product_id := v_target.id;
            v_status := 'restocked';
          ELSE
            RAISE EXCEPTION 'That product already exists' USING ERRCODE = '23505';
          END IF;

        ELSE
          IF v_mode <> 'create' THEN
            RAISE EXCEPTION 'That product is no longer in the catalogue'
              USING ERRCODE = 'P0002';
          END IF;

          IF v_sell IS NULL OR v_sell <= 0 THEN
            RAISE EXCEPTION 'Enter a selling price above zero' USING ERRCODE = '22023';
          END IF;
          IF v_qty IS NULL THEN
            RAISE EXCEPTION 'Enter the quantity on the list' USING ERRCODE = '22023';
          END IF;

          INSERT INTO public.products (
            shop_id, category_id, name, barcode, unit,
            buying_price, selling_price, quantity, low_stock_threshold
          ) VALUES (
            p_shop_id, v_category_id, v_name, v_barcode, COALESCE(v_unit, 'pc'),
            round(COALESCE(v_buy, 0), 2), round(v_sell, 2), 0,
            COALESCE(round(v_threshold, 3), 5)
          )
          RETURNING id INTO v_product_id;

          IF round(v_qty, 3) > 0 THEN
            INSERT INTO public.inventory_movements (
              shop_id, product_id, movement_type, quantity, unit_cost,
              balance_after, notes, user_id
            ) VALUES (
              p_shop_id, v_product_id, 'opening', round(v_qty, 3),
              round(COALESCE(v_buy, 0), 2), round(v_qty, 3),
              'Opening stock from AI import', v_uid
            );

            UPDATE public.products
               SET quantity = round(v_qty, 3)
             WHERE id = v_product_id;
          END IF;

          v_status := 'imported';
        END IF;
      END IF;

    EXCEPTION WHEN OTHERS THEN
      -- The inner block is a savepoint: everything this row wrote is rolled
      -- back, while the rows before it stay. SQLERRM is a message, never SQL.
      v_status := 'failed';
      v_error := SQLERRM;
    END;

    IF v_status = 'imported' THEN
      v_created := v_created + 1;
    ELSIF v_status = 'updated' THEN
      v_updated := v_updated + 1;
    ELSIF v_status = 'restocked' THEN
      v_restocked := v_restocked + 1;
    ELSIF v_status = 'skipped' THEN
      v_skipped := v_skipped + 1;
    ELSE
      v_status := 'failed';
      v_failed := v_failed + 1;
    END IF;

    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'index', v_index,
      'status', v_status,
      'product_id', v_product_id,
      'name', v_name,
      'error', v_error
    ));
  END LOOP;

  v_batch := jsonb_build_object(
    'batch_id', p_client_batch_id,
    'row_count', jsonb_array_length(p_rows),
    'imported', v_created,
    'updated', v_updated,
    'restocked', v_restocked,
    'skipped', v_skipped,
    'failed', v_failed,
    'results', v_results
  );

  INSERT INTO public.stock_import_batches (
    shop_id, client_batch_id, created_by, row_count, result
  ) VALUES (
    p_shop_id, p_client_batch_id, v_uid, jsonb_array_length(p_rows), v_batch
  );

  RETURN v_batch || jsonb_build_object('replayed', false);
END;
$$;

COMMENT ON FUNCTION public.bulk_import_products(UUID, UUID, JSONB) IS
  'Atomic-ish bulk import for the AI stock import screen. Validates every row, writes products and their opening/stock-in movements in one call, and returns per-row results. Repeating the same client batch id returns the stored result rather than importing twice.';

REVOKE ALL ON FUNCTION public.bulk_import_products(UUID, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_import_products(UUID, UUID, JSONB) TO authenticated;

COMMIT;
