# WealthTrack

Product source: `intent.md`. Phase 1 only. No quotes, ledger, CSV or assistant yet.

## Commands

At the root, with Corepack (`pnpm` is not on the global PATH):

- `corepack pnpm install`
- `corepack pnpm dev` — Vite in `apps/web`
- `corepack pnpm test` — domain Vitest, line coverage threshold 80
- `corepack pnpm typecheck`
- `corepack pnpm lint`
- `corepack pnpm build`

Local Supabase: CLI + `supabase start`. No API `docker-compose`. The hosted project is `uubmlbtvsqjxmapaihju`. The `profiles` migration lives in the repo and only lands in the DB with `supabase db push`.

## Conventions

- `packages/domain` imports no React, Supabase or `fetch`. Future money uses `decimal.js`. No `number` in calculations.
- The client key is the publishable one (`sb_publishable_`). It goes in `apps/web/.env.local` as `VITE_SUPABASE_ANON_KEY`. Never commit that file.
- `service_role` and `sb_secret_` never enter `apps/web`. CI fails if they appear.
- RLS: `auth.uid() = user_id`. Auth errors on screen are generic.
- Fixed dark theme, pt-BR UI. Baseline Widely available. `.mwgrc` only disables telemetry.
- Docs, issues, PRs and commits in EN-US. UI text (screens, labels, messages) stays pt-BR.
- `HANDOFF.md` stays out of git.

## Architecture

The browser talks to Supabase with the publishable key. The session lives on the client. `profiles` is born at signup. The service worker only precaches HTML, CSS and JS.

## Repeated mistakes

None yet.
