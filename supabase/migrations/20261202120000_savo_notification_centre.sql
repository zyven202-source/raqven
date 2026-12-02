-- SAVO Notification Centre
--
-- The marketplace already has a notification inbox (`marketlink_notifications`)
-- with a per-shop and per-customer audience, plus `marketlink_releases` for
-- release notes. This migration adds the second half a general notification
-- centre needs — account and system messages, and release announcements fanned
-- out to every existing account — and one feed function that merges the two
-- sources for the bell in the app header.
--
-- Rules this keeps:
--   * a browser can never write a notification. There is no INSERT grant, and
--     the only writers are SECURITY DEFINER helpers called by the service role.
--   * a browser can only read its own rows, and can only change `read_at`
--     (column-level grant), so a title cannot be edited by its recipient.
--   * a release announcement is fanned out once per version: `dedupe_key` is
--     unique per user, so re-publishing cannot duplicate it.
--   * nothing here invents an event. Order notifications still come from the
--     existing marketplace triggers.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Account, system and release notifications addressed to one person
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.savo_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('system', 'account', 'release')),
  title TEXT NOT NULL,
  body TEXT,
  -- Where the bell sends the reader. Internal paths only: the UI refuses
  -- anything that is not a same-origin path, so a notification cannot become
  -- an open redirect.
  href TEXT,
  dedupe_key TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS savo_notifications_user_idx
  ON public.savo_notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS savo_notifications_unread_idx
  ON public.savo_notifications (user_id) WHERE read_at IS NULL;

ALTER TABLE public.savo_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS savo_notifications_read_own ON public.savo_notifications;
CREATE POLICY savo_notifications_read_own ON public.savo_notifications
  FOR SELECT TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS savo_notifications_mark_own ON public.savo_notifications;
CREATE POLICY savo_notifications_mark_own ON public.savo_notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Row-level security chooses rows; column grants choose columns. A recipient
-- may mark a row read and nothing else.
REVOKE ALL ON public.savo_notifications FROM anon, authenticated;
GRANT SELECT ON public.savo_notifications TO authenticated;
GRANT UPDATE (read_at) ON public.savo_notifications TO authenticated;

-- ---------------------------------------------------------------------------
-- 2) Internal writers (never reachable from a browser)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.savo_notify_user(
  p_user_id UUID,
  p_kind TEXT,
  p_title TEXT,
  p_body TEXT DEFAULT NULL,
  p_href TEXT DEFAULT NULL,
  p_dedupe_key TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF p_user_id IS NULL OR NULLIF(trim(COALESCE(p_title, '')), '') IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_kind NOT IN ('system', 'account', 'release') THEN
    RAISE EXCEPTION 'Unknown notification kind %', p_kind USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.savo_notifications (user_id, kind, title, body, href, dedupe_key)
  VALUES (
    p_user_id,
    p_kind,
    trim(p_title),
    p_body,
    p_href,
    COALESCE(
      NULLIF(trim(COALESCE(p_dedupe_key, '')), ''),
      p_kind || ':' || gen_random_uuid()::text
    )
  )
  ON CONFLICT (user_id, dedupe_key) DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.savo_notify_user(UUID, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) Publishing a release: the release notes row plus one announcement each
-- ---------------------------------------------------------------------------
--
-- `marketlink_publish_release` is the platform-admin door used by the app. This
-- one is the deployment door: it accepts the service role only, records the
-- release in `marketlink_releases` (which the public release page already
-- reads), and fans the announcement out to accounts that exist at that moment.
-- A second call for the same version changes nothing.
CREATE OR REPLACE FUNCTION public.savo_publish_release(
  p_version TEXT,
  p_title TEXT,
  p_summary TEXT DEFAULT NULL,
  p_highlights JSONB DEFAULT '[]'::jsonb,
  p_fixes JSONB DEFAULT '[]'::jsonb,
  p_notes_path TEXT DEFAULT NULL
) RETURNS public.marketlink_releases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_release public.marketlink_releases;
  v_inserted BOOLEAN := false;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only a SAVO release manager can publish a release' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(trim(COALESCE(p_version, '')), '') IS NULL
     OR NULLIF(trim(COALESCE(p_title, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A release needs a version and a title' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.marketlink_releases (
    version, title, summary, highlights, fixes, notes_path, published_by
  ) VALUES (
    trim(p_version), trim(p_title), p_summary,
    COALESCE(p_highlights, '[]'::jsonb), COALESCE(p_fixes, '[]'::jsonb),
    p_notes_path, auth.uid()
  )
  ON CONFLICT (version) DO NOTHING
  RETURNING * INTO v_release;

  v_inserted := v_release.id IS NOT NULL;

  IF NOT v_inserted THEN
    SELECT * INTO v_release FROM public.marketlink_releases WHERE version = trim(p_version);
    RETURN v_release;
  END IF;

  INSERT INTO public.savo_notifications (user_id, kind, title, body, href, dedupe_key)
  SELECT u.id, 'release', trim(p_title), p_summary, '/release-notes',
         'release:' || trim(p_version)
    FROM auth.users u
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;

  RETURN v_release;
END;
$$;

REVOKE ALL ON FUNCTION public.savo_publish_release(TEXT, TEXT, TEXT, JSONB, JSONB, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.savo_publish_release(TEXT, TEXT, TEXT, JSONB, JSONB, TEXT)
  TO service_role;

-- ---------------------------------------------------------------------------
-- 4) One feed for the bell
-- ---------------------------------------------------------------------------
--
-- Marketplace rows keep their own authorization rule (personal recipient, or
-- shop inbox for a member). Account/system/release rows are the caller's own.
-- The merge happens in SQL so the browser never receives a row it could not
-- have read itself.
CREATE OR REPLACE FUNCTION public.savo_notification_feed(p_limit INT DEFAULT 40)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH items AS (
    SELECT 'market:' || n.id::text AS id,
           'market'::text AS source,
           COALESCE(NULLIF(n.kind, ''), 'order_request') AS kind,
           n.title,
           n.body,
           COALESCE(n.target_path, '/account/orders') AS href,
           (n.read_at IS NOT NULL) AS read,
           n.created_at
      FROM public.marketlink_notifications n
     WHERE auth.uid() IS NOT NULL
       AND (n.user_id = auth.uid()
            OR (n.user_id IS NULL AND public.is_shop_member(n.shop_id)))
    UNION ALL
    SELECT 'app:' || s.id::text,
           'app'::text,
           s.kind,
           s.title,
           s.body,
           COALESCE(s.href, '/app/overview'),
           (s.read_at IS NOT NULL),
           s.created_at
      FROM public.savo_notifications s
     WHERE s.user_id = auth.uid()
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'source', t.source,
        'kind', t.kind,
        'title', t.title,
        'body', t.body,
        'href', t.href,
        'read', t.read,
        'created_at', t.created_at
      ) ORDER BY t.created_at DESC
    ),
    '[]'::jsonb
  )
  FROM (
    SELECT * FROM items
    ORDER BY created_at DESC
    LIMIT LEAST(GREATEST(p_limit, 1), 100)
  ) t;
$$;

CREATE OR REPLACE FUNCTION public.savo_notification_counts()
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT count(*)::int FROM (
    SELECT 1 FROM public.marketlink_notifications n
     WHERE n.read_at IS NULL
       AND auth.uid() IS NOT NULL
       AND (n.user_id = auth.uid()
            OR (n.user_id IS NULL AND public.is_shop_member(n.shop_id)))
    UNION ALL
    SELECT 1 FROM public.savo_notifications s
     WHERE s.user_id = auth.uid() AND s.read_at IS NULL
  ) unread;
$$;

CREATE OR REPLACE FUNCTION public.savo_notification_read(p_source TEXT, p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to open your notifications' USING ERRCODE = '42501';
  END IF;

  IF p_source = 'market' THEN
    UPDATE public.marketlink_notifications n
       SET read_at = now()
     WHERE n.id = p_id
       AND n.read_at IS NULL
       AND (n.user_id = auth.uid()
            OR (n.user_id IS NULL AND public.is_shop_member(n.shop_id)));
  ELSE
    UPDATE public.savo_notifications s
       SET read_at = now()
     WHERE s.id = p_id
       AND s.user_id = auth.uid()
       AND s.read_at IS NULL;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.savo_mark_all_notifications_read()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count INT := 0;
  v_part INT := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to open your notifications' USING ERRCODE = '42501';
  END IF;

  WITH updated AS (
    UPDATE public.marketlink_notifications n
       SET read_at = now()
     WHERE n.read_at IS NULL
       AND (n.user_id = auth.uid()
            OR (n.user_id IS NULL AND public.is_shop_member(n.shop_id)))
     RETURNING 1
  )
  SELECT count(*) INTO v_part FROM updated;
  v_count := v_count + v_part;

  WITH updated AS (
    UPDATE public.savo_notifications s
       SET read_at = now()
     WHERE s.user_id = auth.uid() AND s.read_at IS NULL
     RETURNING 1
  )
  SELECT count(*) INTO v_part FROM updated;
  v_count := v_count + v_part;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.savo_notification_feed(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.savo_notification_counts() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.savo_notification_read(TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.savo_mark_all_notifications_read() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.savo_notification_feed(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.savo_notification_counts() TO authenticated;
GRANT EXECUTE ON FUNCTION public.savo_notification_read(TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.savo_mark_all_notifications_read() TO authenticated;

COMMIT;

-- PostgREST caches the schema; without this the new RPCs answer 404 until the
-- next restart.
NOTIFY pgrst, 'reload schema';
