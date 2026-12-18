# Review

Three passes, in this order. An Important finding breaks behavior, leaks data or violates `intent.md`. At most five nits. A human reviews financial calculation, authentication, RLS and secrets. Merging requires that approval.

## Bugs

The phase flow does what the screen promises. Auth errors are generic. The service worker does not store Supabase responses.

## Security

RLS on personal tables. `service_role` and `sb_secret_` outside `apps/web`. The publishable key may ship in the frontend. CSP, HSTS, `nosniff`, Referrer-Policy and `frame-ancestors 'none'` in `apps/web/public/_headers`.

## Spec

The diff fits the current phase and `intent.md`. Phase 1 excludes investments, market data, banking and the assistant.
