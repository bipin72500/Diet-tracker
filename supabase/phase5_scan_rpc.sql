-- ============================================================================
-- PlateLog — Phase 5: Atomic Photo Scan Quota RPCs
-- Strictly `diet_` prefixed. Touches NO non-diet tables.
-- ============================================================================

-- 1. Atomically consume 1 scan slot for (auth.uid(), p_scan_date)
CREATE OR REPLACE FUNCTION public.diet_try_consume_scan(p_scan_date date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt()->>'email', ''));
  v_limit int := 10;
  v_count int := 0;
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

  -- Ensure row exists atomically without race errors
  INSERT INTO public.diet_scan_usage (id, user_id, scan_date, count)
  VALUES (gen_random_uuid(), v_uid, p_scan_date, 0)
  ON CONFLICT (user_id, scan_date) DO NOTHING;

  -- Conditional atomic increment protected by Postgres row lock
  UPDATE public.diet_scan_usage
  SET count = count + 1
  WHERE user_id = v_uid
    AND scan_date = p_scan_date
    AND count < v_limit
  RETURNING count INTO v_count;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'allowed', true,
      'count', v_count,
      'limit', v_limit,
      'remaining', GREATEST(v_limit - v_count, 0)
    );
  END IF;

  SELECT count
    INTO v_count
  FROM public.diet_scan_usage
  WHERE user_id = v_uid
    AND scan_date = p_scan_date;

  v_count := coalesce(v_count, 0);

  RETURN jsonb_build_object(
    'allowed', false,
    'count', v_count,
    'limit', v_limit,
    'remaining', GREATEST(v_limit - v_count, 0)
  );
END;
$$;

-- 2. Refund 1 scan slot on upstream AI failure / timeout / invalid response
CREATE OR REPLACE FUNCTION public.diet_refund_scan(p_scan_date date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_count int := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.diet_is_allowed_user() THEN
    RAISE EXCEPTION 'Forbidden: invite-only access required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.diet_scan_usage
  SET count = GREATEST(count - 1, 0)
  WHERE user_id = v_uid
    AND scan_date = p_scan_date
  RETURNING count INTO v_count;

  IF FOUND THEN
    RETURN jsonb_build_object('refunded', true, 'count', v_count);
  END IF;

  RETURN jsonb_build_object('refunded', false, 'count', 0);
END;
$$;

REVOKE ALL ON FUNCTION public.diet_try_consume_scan(date) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.diet_try_consume_scan(date) FROM anon;
GRANT EXECUTE ON FUNCTION public.diet_try_consume_scan(date) TO authenticated;

REVOKE ALL ON FUNCTION public.diet_refund_scan(date) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.diet_refund_scan(date) FROM anon;
GRANT EXECUTE ON FUNCTION public.diet_refund_scan(date) TO authenticated;
