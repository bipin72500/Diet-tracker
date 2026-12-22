# PlateLog

Calm, minimal, mobile-first Diet Tracker PWA backed by Supabase and ready for Netlify.

See [`PROJECT.md`](./PROJECT.md) for the locked architecture, database rules, design tokens, and 6-phase roadmap.

## Current Status

- **Phase 1 complete:** Foundation, matte dark/light UI shell, invite-only auth (`diet_allowed_users`), `diet_` Supabase schema, PWA setup (`manifest.webmanifest`, `sw.js`, icons), and `netlify.toml`.
- **Phase 2 complete:** Profile stats, auto Workout/Rest targets, Today hero dashboard, pre-filled plan, Planned/Eaten tick, inline edit, auto-save & UUID guard.
- **Phase 3 complete:** 3-layer food engine (124 curated Indian starter foods, Hinglish search, Open Food Facts/USDA fallback, dynamic units, silent oil auto-estimate, recipes, Smart Defaults).
- **Phase 4 complete:** Progress analytics (`7D/30D/90D`), EMA trend weight, shrinkage-blended adaptive TDEE, smart insights, history search, CSV/JSON backups & protected reset.
- **Phase 5 complete:** 5-layer Smart Photo Scan (**no barcode**), RAM-only processing via Netlify Function (`netlify/functions/scan-meal.ts`), atomic scan quota RPCs, interactive photo pins, 1-line local Hinglish patcher, and self-learning `diet_scan_memory`.

## Local Setup

1. Copy `.env.example` to `.env` and fill in your public Supabase values:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY` (anon/publishable key only — never `service_role`)
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run development server (frontend only):
   ```bash
   npm run dev
   ```
4. To test Smart Photo Scan locally with Netlify Functions, install Netlify CLI and run:
   ```bash
   npx netlify-cli dev
   ```
5. Build production bundle:
   ```bash
   npm run build
   ```

## Netlify Environment Variables (Smart Photo Scan — Phase 5)

Set these in **Netlify → Site settings → Environment variables**. Keep Gemini variables **server-side only** (never prefix with `VITE_`):

- `GEMINI_API_KEY` — API key from [Google AI Studio](https://aistudio.google.com/) (free tier supported).
- `GEMINI_MODEL` — Currently supported Gemini Flash vision model ID from Google AI Studio (configurable so you can update models without code changes).
- `SUPABASE_URL` / `SUPABASE_ANON_KEY` — Optional; `netlify/functions/scan-meal.ts` safely falls back to `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` if already configured on Netlify. Never add `service_role` keys.

Photos are processed strictly **in memory** inside the Netlify Function and discarded immediately — zero Supabase Storage usage.

## Database Schema

Apply in Supabase (all objects strictly use the `diet_` prefix so other apps sharing the database are never affected):

- [`supabase/schema.sql`](./supabase/schema.sql) — Core `diet_*` tables, RLS, triggers, and `diet_is_allowed_user()`
- [`supabase/seed_indian_foods.sql`](./supabase/seed_indian_foods.sql) — Idempotent 124-row global Indian starter food seed
- [`supabase/phase5_scan_rpc.sql`](./supabase/phase5_scan_rpc.sql) — Atomic quota RPCs `diet_try_consume_scan(date)` and `diet_refund_scan(date)`

