# Review

Três passagens, nesta ordem. Achado Important quebra comportamento, vaza dado ou fura `intent.md`. No máximo cinco nits. A pessoa revisa cálculo financeiro, autenticação, RLS e segredos. O merge pede essa aprovação.

## Bugs

O fluxo da fase faz o que a tela promete. Erro de auth é genérico. O service worker não guarda resposta do Supabase.

## Segurança

RLS em tabela pessoal. `service_role` e `sb_secret_` fora de `apps/web`. A chave publishable pode ir no frontend. CSP, HSTS, `nosniff`, Referrer-Policy e `frame-ancestors 'none'` em `apps/web/public/_headers`.

## Spec

O diff cabe na fase em curso e em `intent.md`. Fase 1 não inclui investimentos, mercado, bancos nem assistente.
