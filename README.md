# PlateLog

Calm, minimal, mobile-first Diet Tracker PWA backed by Supabase and ready for Netlify.

See [`PROJECT.md`](./PROJECT.md) for the locked architecture, database conventions, design tokens, and completed 6-phase roadmap.

## Status — All 6 Phases Complete

- **Phase 1:** Foundation, matte dark/light UI shell, invite-only auth (`diet_allowed_users`), `diet_` Supabase schema, PWA setup, and `netlify.toml`.
- **Phase 2:** Profile stats, auto Workout/Rest targets, Today hero dashboard, pre-filled plan, Planned/Eaten tick, inline edit, auto-save & UUID guard.
- **Phase 3:** 3-layer food engine (124 curated Indian starter foods, Hinglish search, Open Food Facts/USDA fallback, dynamic units, silent oil auto-estimate, recipes, Smart Defaults).
- **Phase 4:** Progress analytics (`7D/30D/90D`), EMA trend weight, shrinkage-blended adaptive TDEE, smart insights, history search, CSV/JSON backups & protected reset.
- **Phase 5:** 5-layer Smart Photo Scan (**no barcode**), RAM-only processing via Netlify Function (`netlify/functions/scan-meal.ts`), atomic scan quota RPCs, interactive photo pins, 1-line local Hinglish patcher, and self-learning `diet_scan_memory`.
- **Phase 6:** Final audit, React `ErrorBoundary`, `OfflineBanner`, `BottomSheet` dismiss guard, `React.lazy` code splitting, hardened Service Worker (`platelog-shell-v2`), Netlify security/cache headers & launch checklist.

## Live Launch Checklist (Netlify + PWABuilder)

### 1. Connect GitHub Repo to Netlify
- Import **`bipin72500/Diet-tracker`** (`main` branch) in Netlify.
- Build settings (auto-read from [`netlify.toml`](./netlify.toml)):
  - **Build command:** `npm run build`
  - **Publish directory:** `dist`
  - **Functions directory:** `netlify/functions` (`esbuild` bundler)

### 2. Set Netlify Environment Variables
In **Netlify → Site settings → Environment variables**, add:

| Variable | Scope | Notes |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Client + Function fallback | Public Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Client + Function fallback | Public **anon / publishable** key ONLY (never `service_role`) |
| `GEMINI_API_KEY` | **Server-side ONLY** (never `VITE_`) | Free-tier API key from [Google AI Studio](https://aistudio.google.com/) |
| `GEMINI_MODEL` | **Server-side ONLY** (never `VITE_`) | Currently supported Gemini Flash vision model ID from AI Studio |
| `VITE_USDA_API_KEY` | Optional client | Blank falls back gracefully to `DEMO_KEY` / skips silently on rate limit |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | Optional server-side override | If unset, `scan-meal.ts` falls back to `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` |

> **Privacy note:** Keep camera photos focused strictly on the **plate, kitchen scale, nutrition label, or diet chart** (avoid faces or personal documents). Photos are compressed on-device, processed strictly **in memory** inside the Netlify Function (free AI tier), and discarded immediately — zero Supabase Storage usage.

### 3. Invite a Friend (~30 Seconds)
1. In **Supabase → Authentication → Users**, invite or create the user's account with their email.
2. In **Supabase → SQL Editor**, allowlist them:
   ```sql
   INSERT INTO public.diet_allowed_users (email, role, active, daily_scan_limit)
   VALUES ('friend@example.com', 'member', true, 10)
   ON CONFLICT (email) DO UPDATE SET active = true;
   ```
3. Share your live Netlify URL. They sign in directly (no public Sign-Up UI).

### 4. PWABuilder Check & Phone Install
- Once deployed on HTTPS, paste your Netlify URL into [PWABuilder](https://www.pwabuilder.com/) to verify manifest (`id`, `192x192`, `512x512`, `maskable` icon), service worker (`platelog-shell-v2`), and HTTPS/security headers.
- **Android (Chrome):** Menu → **Install app** / **Add to Home screen**.
- **iPhone (Safari):** Share → **Add to Home Screen** (runs standalone with safe-area padding).

## Local Setup

```bash
cp .env.example .env   # Fill in public VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY
npm install
npm run dev            # Frontend dev server
npx netlify-cli dev    # Test frontend + netlify/functions/scan-meal.ts locally
npm run lint           # oxlint check
npm run build          # Type-check + production Vite build
```

## Regression Self-Checks

```bash
./node_modules/.bin/jiti scripts/verify-phase4-math.mjs
./node_modules/.bin/jiti scripts/verify-phase5-scan.mjs
```

## Database Files (Strict `diet_` Prefix)

- [`supabase/schema.sql`](./supabase/schema.sql) — Core `diet_*` tables, RLS, triggers, and `diet_is_allowed_user()`
- [`supabase/seed_indian_foods.sql`](./supabase/seed_indian_foods.sql) — Idempotent 124-row global Indian starter food seed
- [`supabase/phase5_scan_rpc.sql`](./supabase/phase5_scan_rpc.sql) — Atomic quota RPCs `diet_try_consume_scan(date)` and `diet_refund_scan(date)`
