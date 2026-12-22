# PlateLog — Master Project Context (`PROJECT.md`)

> Single source of truth for PlateLog's locked architecture, design rules, database conventions, and 6-phase roadmap. Keep every future phase aligned with this document.

## Locked Stack

- **Frontend:** React + Vite + TypeScript (strict mode) + Tailwind CSS
- **Distribution:** Progressive Web App (PWA), standalone display mode, PWABuilder-ready
- **Source & Hosting:** GitHub (`bipin72500/Diet-tracker`, private) + Netlify (static hosting + serverless function in Phase 5)
- **Backend / Auth / DB:** Supabase (`ap-south-1`, free tier)
  - Project ref: `abgkvqlmyblrtpmuextn` (`workout-tracker`) — **shared with IronLog**
  - **Strict `diet_` prefix** on every table, index, trigger, and helper function so existing non-`diet_` tables (`workout_days`, `workout_sessions`, `workout_sets`, `save_workout_session_atomic`) are **NEVER** dropped, altered, or touched.
  - Global Supabase auth signup remains untouched so other apps sharing this project continue working normally.

## Invite-Only Access (2–4 People)

- **No public Sign-Up UI** anywhere in the app (Sign-In only).
- Access is enforced via `public.diet_allowed_users` + `public.diet_is_allowed_user()` + strict Row Level Security (RLS) on every `diet_*` table + server-side checks in Phase 5 serverless functions.
- Inactive or non-listed authenticated users are shown a calm "Invite-only access" screen with a Sign Out action and cannot read or write any `diet_*` user data.

## Photo Scan Rule (Phase 5 — Complete, No Barcode)

- **Strictly NO barcode scanning** anywhere in PlateLog (intentionally excluded per user preference).
- **Zero Supabase Storage usage** and zero persistent client image caching (`localStorage`, `sessionStorage`, `IndexedDB`).
- Uploaded/captured photos are compressed on-device (`src/lib/imagePrep.ts`), processed **in memory** inside `netlify/functions/scan-meal.ts` (Gemini Vision API key & model stored **server-side only** via `GEMINI_API_KEY` / `GEMINI_MODEL`), and discarded immediately after structured extraction.
- Temporary photo pins live only in ephemeral React state (`blob:` URLs revoked on Save, Cancel, Retake, or unmount).
- Atomic daily quota enforcement uses `SECURITY DEFINER` RPCs in `supabase/phase5_scan_rpc.sql`: `public.diet_try_consume_scan(date)` (checks `diet_allowed_users.daily_scan_limit` atomically) and `public.diet_refund_scan(date)` (refunds only on upstream Gemini network/5xx/parse failure).
- Self-learning preferences save compact overrides into `diet_scan_memory` and are editable/deletable under **Profile → Smart defaults**.

## Date Rule (IST / Local Timezone Safety)

- **Always** compute `YYYY-MM-DD` date keys using the user's **local timezone** via helpers in `src/lib/date.ts` (`getLocalDateKey`, `shiftDateKey`, `getLastNDaysKeys`).
- **Never** use `new Date().toISOString().split('T')[0]` or any UTC date slicing, which shifts dates across IST midnight.

## Design System Rules

- **Theme Modes:**
  - **Matte Dark (default):** background `#0B0D10`, card surface `#14171C`, hairline border `rgba(255,255,255,0.06)`
  - **Warm Light:** background `#F7F7F5`, card surface `#FFFFFF`, subtle hairline border `rgba(15,23,42,0.08)`
- **Color Accents:**
  - Primary calm emerald accent: `#10B981`
  - Warm amber for over-target warnings: `#F59E0B`
- **Typography:** `Plus Jakarta Sans` (fallback `Inter`, system sans-serif) with `tabular-nums` for all numeric values, dates, and macro readouts.
- **Navigation Shell:** Mobile-first centered layout with **3 bottom tabs** (`Today`, `Progress`, `Profile`) + floating thumb-friendly **`+` / Camera** action button.
- **Modals / Overlays:** Slide-up **bottom sheets** (drag/tap-to-close, fade backdrop, accessible focus/Escape handling) — avoid heavy centered modals.
- **Data Integrity:** Zero fake or sample meal logs in production views.

## Security & Free-Tier Rules

- Never expose `service_role` keys or Gemini API keys in client code or `VITE_*` variables.
- Never commit `.env` or `.env.local` (`.env.example` documents required public keys only).
- Enable RLS on every `diet_*` table; grant `anon`/`authenticated` only as strictly required (no anonymous writes).
- `diet_set_updated_at()` triggers keep `updated_at` current on mutable tables.
- Pin dependency versions via `package-lock.json`.

## Canonical Data Contracts (for Phases 3–5)

- **`NutrientValues`** (`src/lib/nutrition.ts` / `src/types/database.ts`):
  ```ts
  {
    calories: number
    protein_g: number
    carbs_g: number
    fat_g: number
    fiber_g: number
  }
  ```
  Internally keep full decimal precision; round only at display (`formatKcal`, `formatGrams`, `formatQuantity`). Treat missing/null optional values as `0`.
- **Canonical Meal Slots (`src/lib/meals.ts`):** `breakfast` (`Breakfast`), `lunch` (`Lunch`), `snack` (`Snacks / Pre-Workout`), `dinner` (`Post-Workout / Dinner`), `other` (`Extra / Notes`).
- **Oil Styles (`src/lib/targets.ts`):** `'light'` (`Kam tel`), `'normal'` (`Normal`), `'rich'` (`Rich`).
- **`diet_profiles.custom_measures.supplements`:** Optional array of `{ id: string; label: string }`. Today only renders quick-tick chips when at least one supplement is configured; ticks persist in `diet_daily_logs.supplements_done` keyed by supplement `id`.
- **`diet_profiles.custom_measures.measures`:** Optional partial `CustomMeasures` object (merged safely with `supplements` so neither overwrites the other):
  `{ katori_g: 150, bowl_g: 200, plate_g: 300, glass_ml: 250, cup_ml: 200, roti_g: 35, scoop_g: 30, tbsp_ml: 15, tsp_ml: 5 }` (defaults in `src/lib/foodUnits.ts`).
- **`diet_profiles.custom_measures.adaptive`:** Optional metadata merged safely without wiping `supplements` or `measures`:
  `{ snoozed_until?: string | null, dismissed_signature?: string | null, last_applied_at?: string | null, last_applied_delta_kcal?: number | null }`.
- **Day Completeness Rules (`src/lib/analytics.ts`):** `missing` (0 eaten entries — never zero-filled); `partial` (eaten kcal `< 45%` of day target, or `1` entry `< 350 kcal` when target `>= 1200`; fallback without profile: complete if `>= 2` entries or `>= 600 kcal`); `complete` powers averages and adaptive TDEE.
- **EMA & Adaptive TDEE (`src/lib/analytics.ts`, `src/lib/adaptiveEngine.ts`):** Gap-aware EMA `alpha = 0.12` (`effectiveAlpha = 1 - (1 - alpha)^dt`); OLS slope over up to 28d (`>= 7d` span, `>= 4` weigh-ins); `KCAL_PER_KG_APPROX = 7700`; shrinkage blend `w = confidence * 0.85` toward `priorTdee` with observed clamped to `±600 kcal`; suggestion gate `>= 10d` span, `>= 5` weigh-ins, `>= 8` complete days; deadband `75 kcal/day`; step clamp `±100..±200 kcal/day` (conservative for `age < 18`).
- **JSON Export Schema v1 (`src/lib/exportData.ts`):** `platelog-backup-YYYY-MM-DD.json` (local IST date) containing `{ schema_version: 1, exported_at, local_date, profile, personal_foods, recipes, default_plans, daily_logs, entries, scan_memory }`. CSV exports use RFC-4180 escaping with UTF-8 BOM and paginated fetching (`PAGE_SIZE = 1000`).
- **`diet_foods.units` schema:** Array of `{ label: string; grams: number; is_default?: boolean; calibration_key?: CalibrationKey }`. When `calibration_key` is present, `resolveUnitGrams()` applies the user's calibrated household measure.
- **Starter Food Seed:** `supabase/seed_indian_foods.sql` seeds 124 global rows (`user_id = NULL`, `source = 'indian_starter'`) with deterministic UUIDs and `ON CONFLICT (id) DO NOTHING`.
- **Silent Oil Auto-Estimate (`src/lib/oilEstimate.ts`):** Tiers `none | dry | gravy | rich` (approximate internal baseline: `~45 kcal` and `~5g fat` per `1 tsp` / `~5g` oil). Raw, boiled, liquid, dairy, fruits, nuts, and pure fats use `none` to prevent double-counting. Scales gently around `~180g` with higher baseline when `is_outside = true` (`Bahar ka`).
- **`diet_default_plans.items`:** Array of `{ id, title, quantity, unit, is_outside, nutrients: NutrientValues, food_id?, recipe_id?, grams_equiv?, auto_oil_tsp?, source_tag? }`, upserted on `(user_id, plan_type, meal_slot)`.
- **Auto-hydration rule:** Untouched empty days (zero `diet_entries` and no `diet_daily_logs` row) hydrate once from `diet_default_plans` for the day's `day_type` as `is_eaten = false` (`Planned`). Only `is_eaten = true` entries count toward consumed totals.

## 6-Phase Roadmap

1. **Phase 1 (Complete):** Foundation, UI shell, invite-only auth, `diet_` Supabase schema, PWA & `netlify.toml`
2. **Phase 2 (Complete):** Profile stats, auto Workout/Rest targets, Today hero dashboard, pre-filled plan, Planned/Eaten tick, inline edit, auto-save & UUID guard
3. **Phase 3 (Complete):** 3-layer manual food engine (Indian starter DB + Hinglish + Open Food Facts/USDA + dynamic units + silent oil auto-estimate + recipes + Smart Defaults)
4. **Phase 4 (Complete):** Progress charts (7D/30D/90D, no zero-fill), EMA trend weight, adaptive TDEE & suggestion, smart insights, history search, CSV/JSON backup & protected reset
5. **Phase 5 (Complete):** 5-layer Smart Photo Scan (**no barcode**), RAM-only Netlify Function (`netlify/functions/scan-meal.ts`), atomic scan RPCs, temporary photo pins, 1-line local Hinglish patcher & self-learning `diet_scan_memory`
6. **Phase 6 (Complete):** Final audit, `ErrorBoundary`, `OfflineBanner`, `BottomSheet` dismiss guard, `React.lazy` code splitting (`ProgressTab`, `ScanCaptureSheet`, `ScanReviewSheet`), hardened SW (`platelog-shell-v2`), Netlify security/cache headers & live launch checklist

## Final Architecture Snapshot

- **Shell & Resilience:** `ErrorBoundary` wraps `AuthGate` → `AppShell`; `OfflineBanner` monitors `online`/`offline`; `TodayTab` stays eager for instant first paint while `ProgressTab` (with `recharts`), `ScanCaptureSheet`, and `ScanReviewSheet` lazy-load with matching skeletons.
- **PWA & Caching:** `public/sw.js` (`platelog-shell-v2`) strictly skips `/.netlify/`, `/rest/`, `/auth/`, `/sw.js`, `/manifest.webmanifest`, cross-origin, and non-`GET` requests; network-first for HTML navigation, cache-first for immutable `/assets/*`, stale-while-revalidate for `/icons/*`. `netlify.toml` enforces baseline security headers and strict `no-cache` on `sw.js`/`manifest.webmanifest`.
- **Database & Security:** 9 `diet_*` tables with RLS enabled (`diet_allowed_users` invite-only); 3 `SECURITY DEFINER` RPCs (`diet_is_allowed_user`, `diet_try_consume_scan`, `diet_refund_scan`) executable strictly by `authenticated`; zero IronLog or global Auth modifications.

## Local Dev & Deployment Notes

- Local env file: `.env` (git-ignored) with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (anon/publishable only).
- Optional Layer 2 env var: `VITE_USDA_API_KEY` (blank falls back gracefully to `DEMO_KEY` or skips silently on rate limit).
- Server-side Netlify Function env vars (NEVER `VITE_` prefixed): `GEMINI_API_KEY`, `GEMINI_MODEL` (plus optional `SUPABASE_URL` / `SUPABASE_ANON_KEY`, falling back to `VITE_SUPABASE_*`).
- Build command: `npm run build` -> outputs `dist/`.
- Netlify config: `netlify.toml` with `[functions] directory = "netlify/functions"`, `node_bundler = "esbuild"`, security/cache headers, and SPA fallback `/* -> /index.html 200`.
