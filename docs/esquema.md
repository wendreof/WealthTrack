# Esquema Postgres

Tudo que é do usuário tem `user_id uuid references auth.users` e RLS `auth.uid() = user_id`. Mercado compartilhado é leitura para autenticados e escrita só pela Edge Function. Dinheiro é `numeric`, nunca float.

A fase 1 migra só `profiles`. O resto fica documentado para as fases seguintes.

## profiles (fase 1)

Preferências: `locale` pt-BR, `currency` BRL. Uma linha por usuário.

## Pessoais (fases seguintes)

- `accounts` — nome, instituição, moeda, tipo. No máximo 4 últimos dígitos.
- `assets` — ticker, nome, classe (`stock_br`, `bdr`, `etf`, `fii`, `fixed_income`, `crypto`, `other`), moeda, modo de preço (`market`, `manual`, `calculated`). Renda fixa guarda indexador, taxa e vencimento.
- `ledger_entries` — compra, venda, dividendo, JCP, rendimento FII, bonificação, desdobramento, grupamento, taxa, ajuste. Quantidade, preço, taxas, data, `asset_id`.
- `bank_transactions` — data, valor com sinal, descrição, categoria, `account_id`, `transfer_pair_id`, hash de importação único por usuário.
- `categories` — receita, despesa ou transferência.
- `other_assets` e `liabilities` — saldo e data.
- `import_batches` — origem, contagem, erros, `created_at`.
- `push_subscriptions` — endpoint, p256dh, auth. O endpoint não sai para outro usuário.
- `alert_rules` — tipo, limite, horário. O domínio avalia. A Edge Function só envia.

## Mercado (fases seguintes)

- `quote_cache` — símbolo, instante, preço, fonte, atraso.
- `price_history` — símbolo, dia, fechamento, fonte. Único `(symbol, day, source)`.
- `economic_series` — código SGS, dia, valor.
- `provider_usage` — provedor, mês, contagem.

`assistant_facts` não é tabela. O pacote é calculado na hora.

## Índices mínimos

`(user_id, occurred_on)` no razão e no extrato. `(user_id, asset_id)` no razão. Único do hash de importação. `(symbol, day)` no histórico.

## Derivados

Posição, preço médio e patrimônio não têm tabela de saldo. A UI pode memorizar o resultado em memória.

## Apagar a conta

Cascade das tabelas do usuário. Exportação dos dados da própria pessoa. Sem analytics de terceiros.
