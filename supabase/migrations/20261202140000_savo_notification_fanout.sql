-- SAVO notification fan-out, and the app's release-publishing door
--
-- Two gaps left by `20261202120000_savo_notification_centre.sql`:
--
--   1. A platform admin could publish a release from the deploy script, but the
--      function was executable by `service_role` only. Opening the same
--      function to `authenticated` is safe because it re-checks
--      `is_platform_admin()` itself; the browser cannot become a release
--      manager by calling it.
--   2. There was no way to send one message to everybody. `savo_publish_release`
--      already fans a release out, but only for a release. This adds a general
--      fan-out for system/account announcements, with the same guarantees:
--      one row per existing account, no INSERT grant on the table, and a
--      caller-supplied dedupe key so a retried request cannot send twice.
--
-- Nothing here lets a browser write a notification directly. The only writers
-- are SECURITY DEFINER functions, and every one of them re-checks the caller.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Platform admins may publish a release from the app
-- ---------------------------------------------------------------------------
-- `savo_publish_release` starts with
--   IF auth.role() IS DISTINCT FROM 'service_role' AND NOT public.is_platform_admin()
-- so granting EXECUTE to `authenticated` adds no privilege: a normal account is
-- refused inside the function, by PostgreSQL, on the same line it always was.
GRANT EXECUTE ON FUNCTION public.savo_publish_release(TEXT, TEXT, TEXT, JSONB, JSONB, TEXT)
  TO authenticated;

-- ---------------------------------------------------------------------------
-- 2) How many accounts a fan-out would reach
-- ---------------------------------------------------------------------------
-- The admin form shows this before sending. It is a count, not a list: the
-- console never needs to render 400 people to say "400 people".
CREATE OR REPLACE FUNCTION public.savo_notification_audience_size()
RETURNS INT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count INT;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only a SAVO release manager can address every account'
      USING ERRCODE = '42501';
  END IF;

  SELECT count(*)::int INTO v_count FROM auth.users;
  RETURN COALESCE(v_count, 0);
END;
$$;

-- ---------------------------------------------------------------------------
-- 3) Fan one announcement out to every existing account
-- ---------------------------------------------------------------------------
-- `release` is deliberately not an accepted kind: a release announcement must
-- carry the version it describes, and `savo_publish_release` is the only place
-- that records one. Everything else is a system/account message.
CREATE OR REPLACE FUNCTION public.savo_fanout_notification(
  p_kind TEXT,
  p_title TEXT,
  p_body TEXT DEFAULT NULL,
  p_href TEXT DEFAULT NULL,
  p_dedupe_key TEXT DEFAULT NULL
) RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_key TEXT;
  v_inserted INT := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only a SAVO release manager can address every account'
      USING ERRCODE = '42501';
  END IF;

  IF p_kind IS NULL OR p_kind NOT IN ('system', 'account') THEN
    RAISE EXCEPTION 'A fan-out is a system or account message; publish releases with savo_publish_release'
      USING ERRCODE = '22023';
  END IF;

  IF NULLIF(trim(COALESCE(p_title, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A fan-out needs a title' USING ERRCODE = '22023';
  END IF;
  IF length(trim(p_title)) > 120 THEN
    RAISE EXCEPTION 'A notification title is at most 120 characters' USING ERRCODE = '22023';
  END IF;
  IF p_body IS NOT NULL AND length(p_body) > 400 THEN
    RAISE EXCEPTION 'A notification body is at most 400 characters' USING ERRCODE = '22023';
  END IF;

  -- The same rule the bell applies when it renders a link: a notification is
  -- not an open redirect. Enforced here as well so a hand-written RPC call
  -- cannot store one either.
  IF p_href IS NOT NULL
     AND NULLIF(trim(p_href), '') IS NOT NULL
     AND (left(trim(p_href), 1) <> '/' OR left(trim(p_href), 2) = '//') THEN
    RAISE EXCEPTION 'A notification link must be a SAVO path' USING ERRCODE = '22023';
  END IF;

  v_key := NULLIF(trim(COALESCE(p_dedupe_key, '')), '');
  IF v_key IS NULL THEN
    RAISE EXCEPTION 'A fan-out needs a dedupe key so a retry cannot send it twice'
      USING ERRCODE = '22023';
  END IF;

  WITH inserted AS (
    INSERT INTO public.savo_notifications (user_id, kind, title, body, href, dedupe_key)
    SELECT u.id,
           p_kind,
           trim(p_title),
           NULLIF(trim(COALESCE(p_body, '')), ''),
           NULLIF(trim(COALESCE(p_href, '')), ''),
           'fanout:' || v_key
      FROM auth.users u
    ON CONFLICT (user_id, dedupe_key) DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::int INTO v_inserted FROM inserted;

  RETURN v_inserted;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4) What has already been announced
-- ---------------------------------------------------------------------------
-- Grouped from the delivered rows themselves rather than a second log table:
-- what the bell holds is exactly what this reports, so the two cannot disagree.
CREATE OR REPLACE FUNCTION public.savo_recent_fanouts(p_limit INT DEFAULT 20)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rows JSONB;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only a SAVO release manager can read every fan-out'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'dedupe_key', t.dedupe_key,
           'kind', t.kind,
           'title', t.title,
           'body', t.body,
           'href', t.href,
           'recipients', t.recipients,
           'created_at', t.created_at
         ) ORDER BY t.created_at DESC), '[]'::jsonb)
    INTO v_rows
    FROM (
      SELECT s.dedupe_key,
             s.kind,
             min(s.title) AS title,
             min(s.body) AS body,
             min(s.href) AS href,
             count(*)::int AS recipients,
             max(s.created_at) AS created_at
        FROM public.savo_notifications s
       WHERE s.dedupe_key LIKE 'fanout:%'
       GROUP BY s.dedupe_key, s.kind
       ORDER BY max(s.created_at) DESC
       LIMIT LEAST(GREATEST(p_limit, 1), 50)
    ) t;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.savo_notification_audience_size() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.savo_fanout_notification(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.savo_recent_fanouts(INT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.savo_notification_audience_size() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.savo_fanout_notification(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.savo_recent_fanouts(INT) TO authenticated, service_role;

COMMIT;

-- PostgREST caches the schema; without this the new RPCs answer 404 until the
-- next restart.
NOTIFY pgrst, 'reload schema';
