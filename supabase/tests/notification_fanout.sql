-- ============================================================================
-- Notification fan-out verification — runs inside one transaction, ROLLS BACK.
--
-- The fan-out writes one row per account, so this test must never commit: the
-- ~N rows it creates and the announcement it sends exist only inside the
-- transaction and disappear at the final ROLLBACK. Nothing is left in any real
-- bell and no release is published.
--
-- Run it through the Supabase management SQL endpoint or psql. The last SELECT
-- returns one row per check; every row must be `ok = true`.
-- ============================================================================

BEGIN;

CREATE TEMP TABLE fn_results (name TEXT, ok BOOLEAN, detail TEXT) ON COMMIT DROP;

DO $$
DECLARE
  v_admin UUID;
  v_other UUID;
  v_key TEXT := 'verify-' || gen_random_uuid()::text;
  v_total INT;
  v_n INT;
  v_size INT;
  v_res JSONB;
BEGIN
  SELECT user_id INTO v_admin FROM app.platform_admins ORDER BY granted_at LIMIT 1;

  IF v_admin IS NULL THEN
    INSERT INTO fn_results VALUES
      ('a platform admin exists to test with', false, 'app.platform_admins is empty');
    RETURN;
  END IF;

  SELECT id INTO v_other FROM auth.users WHERE id <> v_admin LIMIT 1;

  SELECT count(*)::int INTO v_total FROM auth.users;
  INSERT INTO fn_results VALUES
    ('there is at least one account to fan out to', v_total > 0, v_total::text);

  -- ---------------------------------------------------------------- a normal account
  IF v_other IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    BEGIN
      PERFORM public.savo_fanout_notification('system', 'Should not send', NULL, NULL, v_key);
      RESET ROLE;
      INSERT INTO fn_results VALUES ('a normal account cannot fan out', false, 'rpc succeeded');
    EXCEPTION WHEN others THEN
      RESET ROLE;
      INSERT INTO fn_results VALUES ('a normal account cannot fan out', SQLSTATE = '42501', SQLERRM);
    END;

    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    BEGIN
      PERFORM public.savo_notification_audience_size();
      RESET ROLE;
      INSERT INTO fn_results VALUES ('a normal account cannot read the audience size', false, 'rpc succeeded');
    EXCEPTION WHEN others THEN
      RESET ROLE;
      INSERT INTO fn_results VALUES ('a normal account cannot read the audience size', SQLSTATE = '42501', SQLERRM);
    END;
  END IF;

  -- ------------------------------------------------------------------ anonymous
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    PERFORM public.savo_fanout_notification('system', 'Should not send', NULL, NULL, v_key);
    RESET ROLE;
    INSERT INTO fn_results VALUES ('an anonymous caller cannot fan out', false, 'rpc succeeded');
  EXCEPTION WHEN others THEN
    RESET ROLE;
    INSERT INTO fn_results VALUES ('an anonymous caller cannot fan out', true, SQLERRM);
  END;

  -- --------------------------------------------------------------- the platform admin
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  EXECUTE 'SET LOCAL ROLE authenticated';
  v_size := public.savo_notification_audience_size();
  RESET ROLE;
  INSERT INTO fn_results VALUES
    ('the audience size is the number of accounts', v_size = v_total, format('%s vs %s', v_size, v_total));

  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.savo_fanout_notification('release', 'Wrong door', NULL, NULL, v_key || '-r');
    RESET ROLE;
    INSERT INTO fn_results VALUES ('the release kind is refused by the fan-out', false, 'rpc succeeded');
  EXCEPTION WHEN others THEN
    RESET ROLE;
    INSERT INTO fn_results VALUES ('the release kind is refused by the fan-out', SQLSTATE = '22023', SQLERRM);
  END;

  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.savo_fanout_notification('system', 'Off-site link', NULL, 'https://example.com/x', v_key || '-h');
    RESET ROLE;
    INSERT INTO fn_results VALUES ('an off-site link is refused', false, 'rpc succeeded');
  EXCEPTION WHEN others THEN
    RESET ROLE;
    INSERT INTO fn_results VALUES ('an off-site link is refused', SQLSTATE = '22023', SQLERRM);
  END;

  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.savo_fanout_notification('system', 'No key', NULL, NULL, '   ');
    RESET ROLE;
    INSERT INTO fn_results VALUES ('a fan-out without a dedupe key is refused', false, 'rpc succeeded');
  EXCEPTION WHEN others THEN
    RESET ROLE;
    INSERT INTO fn_results VALUES ('a fan-out without a dedupe key is refused', SQLSTATE = '22023', SQLERRM);
  END;

  EXECUTE 'SET LOCAL ROLE authenticated';
  v_n := public.savo_fanout_notification('system', 'Verification announcement', 'Sent by the test transaction.', '/release-notes', v_key);
  RESET ROLE;
  INSERT INTO fn_results VALUES
    ('a fan-out delivers one row per account', v_n = v_total, format('%s of %s', v_n, v_total));

  EXECUTE 'SET LOCAL ROLE authenticated';
  v_n := public.savo_fanout_notification('system', 'Verification announcement', 'Sent by the test transaction.', '/release-notes', v_key);
  RESET ROLE;
  INSERT INTO fn_results VALUES ('re-sending the same key delivers nothing', v_n = 0, v_n::text);

  SELECT count(*)::int INTO v_n FROM public.savo_notifications WHERE dedupe_key = 'fanout:' || v_key;
  INSERT INTO fn_results VALUES
    ('the table holds exactly one row per account for that key', v_n = v_total, format('%s of %s', v_n, v_total));

  SELECT count(DISTINCT user_id)::int INTO v_n FROM public.savo_notifications WHERE dedupe_key = 'fanout:' || v_key;
  INSERT INTO fn_results VALUES ('no account received it twice', v_n = v_total, v_n::text);

  EXECUTE 'SET LOCAL ROLE authenticated';
  v_res := public.savo_recent_fanouts(50);
  RESET ROLE;
  SELECT count(*)::int INTO v_n
    FROM jsonb_array_elements(v_res) AS e
   WHERE e->>'dedupe_key' = 'fanout:' || v_key AND (e->>'recipients')::int = v_total;
  INSERT INTO fn_results VALUES ('the history reports the fan-out once with its recipient count', v_n = 1, v_n::text);

  -- ------------------------------------------------------------- one recipient's view
  IF v_other IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_other, 'role', 'authenticated')::text, true);

    EXECUTE 'SET LOCAL ROLE authenticated';
    v_res := public.savo_notification_feed(100);
    RESET ROLE;
    SELECT count(*)::int INTO v_n
      FROM jsonb_array_elements(v_res) AS e
     WHERE e->>'title' = 'Verification announcement' AND (e->>'read')::boolean = false;
    INSERT INTO fn_results VALUES ('the recipient sees the announcement once, unread', v_n = 1, v_n::text);

    EXECUTE 'SET LOCAL ROLE authenticated';
    BEGIN
      UPDATE public.savo_notifications
         SET title = 'Edited by its recipient'
       WHERE user_id = v_other AND dedupe_key = 'fanout:' || v_key;
      RESET ROLE;
      INSERT INTO fn_results VALUES ('a recipient cannot rewrite a notification', false, 'update succeeded');
    EXCEPTION WHEN others THEN
      RESET ROLE;
      INSERT INTO fn_results VALUES ('a recipient cannot rewrite a notification', true, SQLERRM);
    END;

    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM public.savo_notification_read('app',
      (SELECT id FROM public.savo_notifications
        WHERE user_id = v_other AND dedupe_key = 'fanout:' || v_key));
    RESET ROLE;
    SELECT count(*)::int INTO v_n FROM public.savo_notifications
      WHERE user_id = v_other AND dedupe_key = 'fanout:' || v_key AND read_at IS NOT NULL;
    INSERT INTO fn_results VALUES ('a recipient can mark it read', v_n = 1, v_n::text);
  END IF;

  -- ----------------------------------------------------------- releases stay idempotent
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.savo_publish_release(
      'verify-' || v_key, 'Verification release', 'Never committed.', '[]'::jsonb, '[]'::jsonb, '/release-notes');
    RESET ROLE;
    INSERT INTO fn_results VALUES ('a platform admin can reach the release publisher', true, 'executed');
  EXCEPTION WHEN others THEN
    RESET ROLE;
    INSERT INTO fn_results VALUES ('a platform admin can reach the release publisher', false, SQLERRM);
  END;
END $$;

SELECT name, ok, detail FROM fn_results ORDER BY ok, name;

ROLLBACK;
