-- ============================================================================
-- PlateLog — Supabase Schema (Phase 1)
-- Safe, idempotent migration using strict `diet_` prefix on all objects so
-- existing non-diet tables (e.g. IronLog workout_* tables) are NEVER touched.
-- ============================================================================

-- 1. Helper trigger function to maintain updated_at timestamps
CREATE OR REPLACE FUNCTION public.diet_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 2. Invite-only allowlist (no client writes)
CREATE TABLE IF NOT EXISTS public.diet_allowed_users (
  email text PRIMARY KEY,
  active boolean NOT NULL DEFAULT true,
  role text NOT NULL DEFAULT 'member',
  daily_scan_limit int NOT NULL DEFAULT 10 CHECK (daily_scan_limit >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Allowlist check helper (SECURITY DEFINER to read diet_allowed_users safely)
CREATE OR REPLACE FUNCTION public.diet_is_allowed_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (select auth.uid()) IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.diet_allowed_users a
      WHERE lower(a.email) = lower(coalesce((select auth.jwt())->>'email', ''))
        AND a.active = true
    );
$$;

REVOKE ALL ON FUNCTION public.diet_is_allowed_user() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.diet_is_allowed_user() FROM anon;
GRANT EXECUTE ON FUNCTION public.diet_is_allowed_user() TO authenticated;

-- 4. User profiles & targets
CREATE TABLE IF NOT EXISTS public.diet_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  age int,
  height_cm numeric,
  weight_kg numeric,
  sex text,
  activity_level text,
  gym_days_per_week int,
  goal text,
  oil_style text DEFAULT 'normal',
  workout_targets jsonb,
  rest_targets jsonb,
  manual_override boolean DEFAULT false,
  custom_measures jsonb DEFAULT '{}'::jsonb,
  updated_at timestamptz DEFAULT now()
);

-- 5. Shared starter foods (user_id NULL) + user custom foods
CREATE TABLE IF NOT EXISTS public.diet_foods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  hinglish_aliases text[] DEFAULT '{}',
  category text,
  default_state text,
  per_100g jsonb NOT NULL,
  units jsonb NOT NULL,
  source text,
  created_at timestamptz DEFAULT now()
);

-- 6. User recipes
CREATE TABLE IF NOT EXISTS public.diet_recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  ingredients jsonb NOT NULL,
  servings numeric DEFAULT 1,
  unit_label text DEFAULT 'serving',
  computed_totals jsonb NOT NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- 7. Reusable default daily meal plans (Workout / Rest)
CREATE TABLE IF NOT EXISTS public.diet_default_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_type text NOT NULL,
  meal_slot text NOT NULL,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz DEFAULT now(),
  UNIQUE (user_id, plan_type, meal_slot)
);

-- 8. Daily metadata logs
CREATE TABLE IF NOT EXISTS public.diet_daily_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  log_date date NOT NULL,
  day_type text NOT NULL DEFAULT 'workout',
  water_ml int DEFAULT 0,
  bodyweight_kg numeric,
  supplements_done jsonb DEFAULT '{}'::jsonb,
  daily_note text,
  updated_at timestamptz DEFAULT now(),
  UNIQUE (user_id, log_date)
);

-- 9. Daily meal entries
CREATE TABLE IF NOT EXISTS public.diet_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  log_date date NOT NULL,
  meal_slot text NOT NULL,
  food_id uuid,
  recipe_id uuid,
  title text NOT NULL,
  quantity numeric NOT NULL DEFAULT 1,
  unit text NOT NULL DEFAULT 'serving',
  grams_equiv numeric,
  is_eaten boolean DEFAULT false,
  is_outside boolean DEFAULT false,
  auto_oil_tsp numeric,
  source_tag text DEFAULT 'manual',
  nutrients jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order int DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- 10. Photo scan daily rate-limit tracker (Phase 5)
CREATE TABLE IF NOT EXISTS public.diet_scan_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scan_date date NOT NULL,
  count int DEFAULT 0,
  updated_at timestamptz DEFAULT now(),
  UNIQUE (user_id, scan_date)
);

-- 11. Self-learning scan corrections (Phase 5)
CREATE TABLE IF NOT EXISTS public.diet_scan_memory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pattern_key text NOT NULL,
  correction jsonb NOT NULL,
  updated_at timestamptz DEFAULT now(),
  UNIQUE (user_id, pattern_key)
);

-- ============================================================================
-- Indexes
-- ============================================================================
CREATE INDEX IF NOT EXISTS diet_entries_user_log_date_idx
  ON public.diet_entries (user_id, log_date);

CREATE INDEX IF NOT EXISTS diet_daily_logs_user_log_date_idx
  ON public.diet_daily_logs (user_id, log_date);

CREATE INDEX IF NOT EXISTS diet_foods_user_name_idx
  ON public.diet_foods (user_id, name);

-- ============================================================================
-- updated_at Triggers
-- ============================================================================
DROP TRIGGER IF EXISTS diet_profiles_set_updated_at ON public.diet_profiles;
CREATE TRIGGER diet_profiles_set_updated_at
  BEFORE UPDATE ON public.diet_profiles
  FOR EACH ROW EXECUTE FUNCTION public.diet_set_updated_at();

DROP TRIGGER IF EXISTS diet_recipes_set_updated_at ON public.diet_recipes;
CREATE TRIGGER diet_recipes_set_updated_at
  BEFORE UPDATE ON public.diet_recipes
  FOR EACH ROW EXECUTE FUNCTION public.diet_set_updated_at();

DROP TRIGGER IF EXISTS diet_default_plans_set_updated_at ON public.diet_default_plans;
CREATE TRIGGER diet_default_plans_set_updated_at
  BEFORE UPDATE ON public.diet_default_plans
  FOR EACH ROW EXECUTE FUNCTION public.diet_set_updated_at();

DROP TRIGGER IF EXISTS diet_daily_logs_set_updated_at ON public.diet_daily_logs;
CREATE TRIGGER diet_daily_logs_set_updated_at
  BEFORE UPDATE ON public.diet_daily_logs
  FOR EACH ROW EXECUTE FUNCTION public.diet_set_updated_at();

DROP TRIGGER IF EXISTS diet_entries_set_updated_at ON public.diet_entries;
CREATE TRIGGER diet_entries_set_updated_at
  BEFORE UPDATE ON public.diet_entries
  FOR EACH ROW EXECUTE FUNCTION public.diet_set_updated_at();

DROP TRIGGER IF EXISTS diet_scan_usage_set_updated_at ON public.diet_scan_usage;
CREATE TRIGGER diet_scan_usage_set_updated_at
  BEFORE UPDATE ON public.diet_scan_usage
  FOR EACH ROW EXECUTE FUNCTION public.diet_set_updated_at();

DROP TRIGGER IF EXISTS diet_scan_memory_set_updated_at ON public.diet_scan_memory;
CREATE TRIGGER diet_scan_memory_set_updated_at
  BEFORE UPDATE ON public.diet_scan_memory
  FOR EACH ROW EXECUTE FUNCTION public.diet_set_updated_at();

-- ============================================================================
-- Explicit Grants + Row Level Security (RLS)
-- ============================================================================
ALTER TABLE public.diet_allowed_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diet_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diet_foods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diet_recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diet_default_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diet_daily_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diet_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diet_scan_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diet_scan_memory ENABLE ROW LEVEL SECURITY;

-- diet_allowed_users: read own row only; no client writes
REVOKE ALL ON TABLE public.diet_allowed_users FROM anon, authenticated;
GRANT SELECT ON TABLE public.diet_allowed_users TO authenticated;

DROP POLICY IF EXISTS "diet_allowed_users_select_own" ON public.diet_allowed_users;
CREATE POLICY "diet_allowed_users_select_own"
  ON public.diet_allowed_users
  FOR SELECT
  TO authenticated
  USING (lower(email) = lower(coalesce((select auth.jwt())->>'email', '')));

-- diet_foods: allowed users can read starter (user_id IS NULL) + own rows; write own rows only
REVOKE ALL ON TABLE public.diet_foods FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.diet_foods TO authenticated;

DROP POLICY IF EXISTS "diet_foods_select" ON public.diet_foods;
CREATE POLICY "diet_foods_select"
  ON public.diet_foods
  FOR SELECT
  TO authenticated
  USING (public.diet_is_allowed_user() AND (user_id IS NULL OR (select auth.uid()) = user_id));

DROP POLICY IF EXISTS "diet_foods_insert" ON public.diet_foods;
CREATE POLICY "diet_foods_insert"
  ON public.diet_foods
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());

DROP POLICY IF EXISTS "diet_foods_update" ON public.diet_foods;
CREATE POLICY "diet_foods_update"
  ON public.diet_foods
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user())
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());

DROP POLICY IF EXISTS "diet_foods_delete" ON public.diet_foods;
CREATE POLICY "diet_foods_delete"
  ON public.diet_foods
  FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());

-- Helper macro pattern applied explicitly to all strictly user-owned tables:
-- diet_profiles
REVOKE ALL ON TABLE public.diet_profiles FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.diet_profiles TO authenticated;

DROP POLICY IF EXISTS "diet_profiles_select" ON public.diet_profiles;
CREATE POLICY "diet_profiles_select" ON public.diet_profiles FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_profiles_insert" ON public.diet_profiles;
CREATE POLICY "diet_profiles_insert" ON public.diet_profiles FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_profiles_update" ON public.diet_profiles;
CREATE POLICY "diet_profiles_update" ON public.diet_profiles FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user())
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_profiles_delete" ON public.diet_profiles;
CREATE POLICY "diet_profiles_delete" ON public.diet_profiles FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());

-- diet_recipes
REVOKE ALL ON TABLE public.diet_recipes FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.diet_recipes TO authenticated;

DROP POLICY IF EXISTS "diet_recipes_select" ON public.diet_recipes;
CREATE POLICY "diet_recipes_select" ON public.diet_recipes FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_recipes_insert" ON public.diet_recipes;
CREATE POLICY "diet_recipes_insert" ON public.diet_recipes FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_recipes_update" ON public.diet_recipes;
CREATE POLICY "diet_recipes_update" ON public.diet_recipes FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user())
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_recipes_delete" ON public.diet_recipes;
CREATE POLICY "diet_recipes_delete" ON public.diet_recipes FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());

-- diet_default_plans
REVOKE ALL ON TABLE public.diet_default_plans FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.diet_default_plans TO authenticated;

DROP POLICY IF EXISTS "diet_default_plans_select" ON public.diet_default_plans;
CREATE POLICY "diet_default_plans_select" ON public.diet_default_plans FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_default_plans_insert" ON public.diet_default_plans;
CREATE POLICY "diet_default_plans_insert" ON public.diet_default_plans FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_default_plans_update" ON public.diet_default_plans;
CREATE POLICY "diet_default_plans_update" ON public.diet_default_plans FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user())
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_default_plans_delete" ON public.diet_default_plans;
CREATE POLICY "diet_default_plans_delete" ON public.diet_default_plans FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());

-- diet_daily_logs
REVOKE ALL ON TABLE public.diet_daily_logs FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.diet_daily_logs TO authenticated;

DROP POLICY IF EXISTS "diet_daily_logs_select" ON public.diet_daily_logs;
CREATE POLICY "diet_daily_logs_select" ON public.diet_daily_logs FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_daily_logs_insert" ON public.diet_daily_logs;
CREATE POLICY "diet_daily_logs_insert" ON public.diet_daily_logs FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_daily_logs_update" ON public.diet_daily_logs;
CREATE POLICY "diet_daily_logs_update" ON public.diet_daily_logs FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user())
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_daily_logs_delete" ON public.diet_daily_logs;
CREATE POLICY "diet_daily_logs_delete" ON public.diet_daily_logs FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());

-- diet_entries
REVOKE ALL ON TABLE public.diet_entries FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.diet_entries TO authenticated;

DROP POLICY IF EXISTS "diet_entries_select" ON public.diet_entries;
CREATE POLICY "diet_entries_select" ON public.diet_entries FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_entries_insert" ON public.diet_entries;
CREATE POLICY "diet_entries_insert" ON public.diet_entries FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_entries_update" ON public.diet_entries;
CREATE POLICY "diet_entries_update" ON public.diet_entries FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user())
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_entries_delete" ON public.diet_entries;
CREATE POLICY "diet_entries_delete" ON public.diet_entries FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());

-- diet_scan_usage
REVOKE ALL ON TABLE public.diet_scan_usage FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.diet_scan_usage TO authenticated;

DROP POLICY IF EXISTS "diet_scan_usage_select" ON public.diet_scan_usage;
CREATE POLICY "diet_scan_usage_select" ON public.diet_scan_usage FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_scan_usage_insert" ON public.diet_scan_usage;
CREATE POLICY "diet_scan_usage_insert" ON public.diet_scan_usage FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_scan_usage_update" ON public.diet_scan_usage;
CREATE POLICY "diet_scan_usage_update" ON public.diet_scan_usage FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user())
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_scan_usage_delete" ON public.diet_scan_usage;
CREATE POLICY "diet_scan_usage_delete" ON public.diet_scan_usage FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());

-- diet_scan_memory
REVOKE ALL ON TABLE public.diet_scan_memory FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.diet_scan_memory TO authenticated;

DROP POLICY IF EXISTS "diet_scan_memory_select" ON public.diet_scan_memory;
CREATE POLICY "diet_scan_memory_select" ON public.diet_scan_memory FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_scan_memory_insert" ON public.diet_scan_memory;
CREATE POLICY "diet_scan_memory_insert" ON public.diet_scan_memory FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_scan_memory_update" ON public.diet_scan_memory;
CREATE POLICY "diet_scan_memory_update" ON public.diet_scan_memory FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user())
  WITH CHECK ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
DROP POLICY IF EXISTS "diet_scan_memory_delete" ON public.diet_scan_memory;
CREATE POLICY "diet_scan_memory_delete" ON public.diet_scan_memory FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id AND public.diet_is_allowed_user());
