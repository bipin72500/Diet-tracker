# PlateLog

Calm, minimal, mobile-first Diet Tracker PWA backed by Supabase and ready for Netlify.

See [`PROJECT.md`](./PROJECT.md) for the locked architecture, database rules, design tokens, and 6-phase roadmap.

## Current Status

- **Phase 1 complete:** Foundation, matte dark/light UI shell, invite-only auth (`diet_allowed_users`), `diet_` Supabase schema, PWA setup (`manifest.webmanifest`, `sw.js`, icons), and `netlify.toml`.

## Local Setup

1. Copy `.env.example` to `.env` and fill in your public Supabase values:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY` (anon/publishable key only — never `service_role`)
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run development server:
   ```bash
   npm run dev
   ```
4. Build production bundle:
   ```bash
   npm run build
   ```

## Database Schema

Apply [`supabase/schema.sql`](./supabase/schema.sql) in Supabase. All tables, indexes, triggers, and helper functions strictly use the `diet_` prefix so other apps sharing the database are never affected.
