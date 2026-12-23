-- ============================================================================
-- PlateLog — Scan Quota Security Hardening (BUG 01, BUG 02, BUG 03 defense)
-- Strictly `diet_` prefixed. Touches NO non-diet (IronLog) tables.
-- Idempotent: safe to re-run.
-- ============================================================================

-- 1. BUG 01: Lock down public.diet_scan_usage (read-only for authenticated users)
REVOKE INSERT, UPDATE, DELETE ON TABLE public.diet_scan_usage FROM authenticated, anon;
GRANT SELECT ON TABLE public.diet_scan_usage TO authenticated;

DROP POLICY IF EXISTS "diet_scan_usage_insert" ON public.diet_scan_usage;
DROP POLICY IF EXISTS "diet_scan_usage_update" ON public.diet_scan_usage;
DROP POLICY IF EXISTS "diet_scan_usage_delete" ON public.diet_scan_usage;
DROP POLICY IF EXISTS "diet_scan_usage_select" ON public.diet_scan_usage;

CREATE POLICY "diet_scan_usage_select"
  ON public.diet_scan_usage
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id AND public.diet_is_allowed_user());

-- 2. BUG 02: Add scan transaction ledger (server/RPC-managed only)
CREATE TABLE IF NOT EXISTS public.diet_scan_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scan_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('reserved', 'completed', 'refunded')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS diet_scan_ledger_user_date_status_idx
  ON public.diet_scan_ledger (user_id, scan_date, status);

DROP TRIGGER IF EXISTS diet_scan_ledger_set_updated_at ON public.diet_scan_ledger;
CREATE TRIGGER diet_scan_ledger_set_updated_at
  BEFORE UPDATE ON public.diet_scan_ledger
  FOR EACH ROW EXECUTE FUNCTION public.diet_set_updated_at();

ALTER TABLE public.diet_scan_ledger ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.diet_scan_ledger FROM anon, authenticated;
GRANT SELECT ON TABLE public.diet_scan_ledger TO authenticated;

DROP POLICY IF EXISTS "diet_scan_ledger_select" ON public.diet_scan_ledger;
CREATE POLICY "diet_scan_ledger_select"
  ON public.diet_scan_ledger
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id AND public.diet_is_allowed_user());

-- 3. Remove legacy date-only diet_refund_scan(date) overload so it cannot be abused
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'diet_refund_scan'
      AND pg_get_function_identity_arguments(p.oid) = 'p_scan_date date'
  ) THEN
    REVOKE ALL ON FUNCTION public.diet_refund_scan(date) FROM PUBLIC, anon, authenticated;
    DROP FUNCTION public.diet_refund_scan(date);
  END IF;
END
$$;

-- 4. Atomic reserve: diet_try_consume_scan(p_scan_date date)
-- Uses server-side IST date for quota enforcement even if caller passes a spoofed p_scan_date.
CREATE OR REPLACE FUNCTION public.diet_try_consume_scan(p_scan_date date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt()->>'email', ''));
  v_quota_date date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_limit int := 10;
  v_used int := 0;
  v_tx_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.diet_is_allowed_user() THEN
    RAISE EXCEPTION 'Forbidden: invite-only access required' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(a.daily_scan_limit, 10)
    INTO v_limit
  FROM public.diet_allowed_users a
  WHERE lower(a.email) = v_email
    AND a.active = true
  LIMIT 1;

  v_limit := GREATEST(coalesce(v_limit, 10), 0);

  INSERT INTO public.diet_scan_usage (id, user_id, scan_date, count)
  VALUES (gen_random_uuid(), v_uid, v_quota_date, 0)
  ON CONFLICT (user_id, scan_date) DO NOTHING;

  UPDATE public.diet_scan_usage
  SET count = count + 1
  WHERE user_id = v_uid
    AND scan_date = v_quota_date
    AND count < v_limit
  RETURNING count INTO v_used;

  IF FOUND THEN
    INSERT INTO public.diet_scan_ledger (user_id, scan_date, status)
    VALUES (v_uid, v_quota_date, 'reserved')
    RETURNING id INTO v_tx_id;

    RETURN jsonb_build_object(
      'allowed', true,
      'used', v_used,
      'count', v_used,
      'limit', v_limit,
      'remaining', GREATEST(v_limit - v_used, 0),
      'tx_id', v_tx_id,
      'quota_date', v_quota_date
    );
  END IF;

  SELECT count
    INTO v_used
  FROM public.diet_scan_usage
  WHERE user_id = v_uid
    AND scan_date = v_quota_date;

  v_used := coalesce(v_used, 0);

  RETURN jsonb_build_object(
    'allowed', false,
    'used', v_used,
    'count', v_used,
    'limit', v_limit,
    'remaining', GREATEST(v_limit - v_used, 0),
    'tx_id', NULL,
    'quota_date', v_quota_date
  );
END;
$$;

-- 5. Atomic complete: diet_complete_scan(p_tx_id uuid)
CREATE OR REPLACE FUNCTION public.diet_complete_scan(p_tx_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_status text;
BEGIN
  IF v_uid IS NULL OR NOT public.diet_is_allowed_user() THEN
    RAISE EXCEPTION 'Forbidden: invite-only access required' USING ERRCODE = '42501';
  END IF;

  IF p_tx_id IS NULL THEN
    RETURN jsonb_build_object('completed', false, 'status', 'missing');
  END IF;

  UPDATE public.diet_scan_ledger
  SET status = 'completed'
  WHERE id = p_tx_id
    AND user_id = v_uid
    AND status = 'reserved'
  RETURNING status INTO v_status;

  IF FOUND THEN
    RETURN jsonb_build_object('completed', true, 'status', v_status, 'tx_id', p_tx_id);
  END IF;

  SELECT status
    INTO v_status
  FROM public.diet_scan_ledger
  WHERE id = p_tx_id
    AND user_id = v_uid;

  RETURN jsonb_build_object(
    'completed', coalesce(v_status = 'completed', false),
    'status', coalesce(v_status, 'missing'),
    'tx_id', p_tx_id
  );
END;
$$;

-- 6. Atomic single-use refund: diet_refund_scan(p_tx_id uuid)
CREATE OR REPLACE FUNCTION public.diet_refund_scan(p_tx_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_scan_date date;
  v_count int := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.diet_is_allowed_user() THEN
    RAISE EXCEPTION 'Forbidden: invite-only access required' USING ERRCODE = '42501';
  END IF;

  IF p_tx_id IS NULL THEN
    RETURN jsonb_build_object('refunded', false, 'tx_id', NULL);
  END IF;

  -- Row-locked atomic transition: ONLY 'reserved' -> 'refunded' for the owner
  UPDATE public.diet_scan_ledger
  SET status = 'refunded'
  WHERE id = p_tx_id
    AND user_id = v_uid
    AND status = 'reserved'
  RETURNING scan_date INTO v_scan_date;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('refunded', false, 'tx_id', p_tx_id);
  END IF;

  UPDATE public.diet_scan_usage
  SET count = GREATEST(count - 1, 0)
  WHERE user_id = v_uid
    AND scan_date = v_scan_date
  RETURNING count INTO v_count;

  RETURN jsonb_build_object(
    'refunded', true,
    'tx_id', p_tx_id,
    'count', coalesce(v_count, 0),
    'used', coalesce(v_count, 0)
  );
END;
$$;

-- 7. Strict function execution privileges (authenticated only)
REVOKE ALL ON FUNCTION public.diet_try_consume_scan(date) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.diet_try_consume_scan(date) FROM anon;
GRANT EXECUTE ON FUNCTION public.diet_try_consume_scan(date) TO authenticated;

REVOKE ALL ON FUNCTION public.diet_complete_scan(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.diet_complete_scan(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.diet_complete_scan(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.diet_refund_scan(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.diet_refund_scan(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.diet_refund_scan(uuid) TO authenticated;
