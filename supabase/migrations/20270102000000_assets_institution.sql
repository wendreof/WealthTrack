-- Tracer 3 (issue #67): institution on assets, for the Carteira allocation tab.
-- Mirrors accounts.institution: nullable text, no constraint.
alter table public.assets add column institution text;
