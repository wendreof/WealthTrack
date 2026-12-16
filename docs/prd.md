# PRD

Fonte: `intent.md`. Sem decisão nova.

## Problema

Acompanhar patrimônio, carteira, extrato e resultado num só lugar, com custo mensal zero.

## Resultado

Carteira com preço médio e Dietz, extrato importado, patrimônio consolidado, gráficos e um assistente que só fala de fatos calculados.

## Quem usa

Uma pessoa, no navegador e no app instalado, em pt-BR e BRL.

## Limites

Serviços gratuitos sem cartão. Dados isolados por RLS. Cotações atrasadas quando a fonte atrasar. Cobertura de linhas acima de 80%.

## Rotas

- `/entrar` — Supabase Auth (e-mail)
- `/` — patrimônio, investido, saldo, resultado, gráfico, classes, CDI e IPCA
- `/carteira` e `/carteira/:id` — posição e lançamentos do ativo
- `/operacoes` — razão com filtros
- `/contas` e `/contas/:id` — saldos, extrato, categorias
- `/patrimonio` — composição, evolução, passivos
- `/importar` — CSV e OFX
- `/assistente` — perguntas fechadas sobre fatos calculados
- `/ajustes` — teto, sync, exportar, instalar, notificação, alertas

## Fases

1. Fundação — monorepo, tema escuro, Supabase local, Auth, RLS, PWA, docs de agente, CI, tela de login.
2. Investimentos — razão, preço médio, carteira, dashboard. Cotação manual.
3. Mercado — Edge Function, cache, brapi, BCB, Dietz versus CDI/IPCA.
4. Bancos e patrimônio — CSV, OFX, categorias, transferência, passivos.
5. Assistente e push — fatos, Ollama opcional, Web Push diário.

Fora do MVP: Open Finance, tempo real, alerta de cotação ao vivo, Ibovespa automático, proventos de mercado, marcação a mercado de Tesouro, app nativo, plano pago.
