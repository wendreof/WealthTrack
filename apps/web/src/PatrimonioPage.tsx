import { useEffect, useState } from "react"
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { formatBRL } from "@/lib/asset-schema"
import { genericError, loadCarteiraData } from "@/lib/carteira-data"
import {
  computeComposition,
  computeEvolution,
  linkedAccountIds,
  type Composition,
  type EvolutionPoint,
} from "@/lib/patrimonio"
import { loadPatrimonioExtra } from "@/lib/patrimonio-data"
import { computeDashboard } from "@/lib/portfolio-view"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

const SERIES_COLORS = {
  net: "#16a34a",
  investments: "#0284c7",
  bank: "#d97706",
} as const

interface PatrimonioView {
  composition: Composition
  evolution: EvolutionPoint[]
  hasEntries: boolean
}

function chartValue(value: number): string {
  return formatBRL(Number(value).toFixed(2))
}

export function PatrimonioPage() {
  const [view, setView] = useState<PatrimonioView | null>(null)
  const [message, setMessage] = useState("")

  useEffect(() => {
    void (async () => {
      const [loaded, extra] = await Promise.all([loadCarteiraData(), loadPatrimonioExtra()])
      if (!loaded || !extra) {
        setMessage(genericError)
        return
      }
      const dash = computeDashboard(
        loaded.assets,
        loaded.entries,
        new Date(),
        loaded.quotes,
        loaded.accrual,
      )
      const shared = {
        accounts: extra.accounts,
        bankRows: extra.bankRows,
        otherAssets: extra.otherAssets,
        liabilities: extra.liabilities,
        linkedAccounts: linkedAccountIds(loaded.entries),
      }
      setView({
        composition: computeComposition({ investments: dash.patrimony, ...shared }),
        evolution: computeEvolution({ entries: loaded.entries, ...shared }),
        hasEntries: dash.hasEntries,
      })
    })()
  }, [])

  if (message) {
    return (
      <main className="mx-auto w-full max-w-3xl p-4">
        <p role="alert" className="text-sm">
          {message}
        </p>
      </main>
    )
  }

  if (!view) {
    return (
      <main className="mx-auto w-full max-w-3xl p-4">
        <p className="text-sm text-muted-foreground">Carregando…</p>
      </main>
    )
  }

  const { composition: c, evolution, hasEntries } = view
  const nothingYet =
    !hasEntries && !c.hasBank && !c.hasOther && !c.hasLiabilities

  if (nothingYet) {
    return (
      <main className="mx-auto w-full max-w-3xl p-4">
        <h1 className="mb-4 text-2xl font-semibold">Patrimônio</h1>
        <Card>
          <CardHeader>
            <CardTitle>Nada por aqui ainda</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <p className="text-muted-foreground">
              Investimentos, saldos bancários, outros bens e dívidas aparecem aqui quando você
              cadastrá-los.
            </p>
            <p>
              Comece cadastrando um ativo em{" "}
              <a href="/carteira" className="underline underline-offset-4">
                Carteira
              </a>
              , importando um extrato em{" "}
              <a href="/importar" className="underline underline-offset-4">
                Importar
              </a>{" "}
              ou criando uma conta em{" "}
              <a href="/contas" className="underline underline-offset-4">
                Contas
              </a>
              .
            </p>
          </CardContent>
        </Card>
      </main>
    )
  }

  const missing: string[] = []
  if (!c.hasInvestments) missing.push("sem investimentos (cadastre em Carteira)")
  if (!c.hasBank) missing.push("sem saldos bancários (importe um extrato em Importar)")
  if (!c.hasOther) missing.push("sem outros bens")
  if (!c.hasLiabilities) missing.push("sem dívidas")

  const rows: { label: string; value: string; negative?: boolean; strong?: boolean }[] = []
  if (c.hasInvestments) rows.push({ label: "Investimentos", value: formatBRL(c.investments.toString()) })
  if (c.hasBank) rows.push({ label: "Saldos bancários", value: formatBRL(c.bank.toString()) })
  if (c.hasOther) rows.push({ label: "Outros bens", value: formatBRL(c.other.toString()) })
  if (c.hasLiabilities)
    rows.push({ label: "Dívidas", value: formatBRL(c.liabilities.toString()), negative: true })
  rows.push({
    label: "Patrimônio líquido",
    value: formatBRL(c.net.toString()),
    strong: true,
  })

  const chartData = evolution.map((p) => ({
    label: p.label,
    net: p.net.toNumber(),
    investments: p.investments.toNumber(),
    bank: p.bank.toNumber(),
  }))

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4">
      <h1 className="text-2xl font-semibold">Patrimônio</h1>

      <Card aria-labelledby="composicao-patrimonio-title">
        <CardHeader>
          <CardTitle id="composicao-patrimonio-title">Composição</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2 text-sm">
            {rows.map((row) => (
              <li
                key={row.label}
                className={`flex items-center justify-between gap-3 ${
                  row.strong ? "border-t border-border/60 pt-2 font-semibold" : ""
                }`}
              >
                <span>{row.label}</span>
                <span className={row.negative ? "text-destructive" : undefined}>{row.value}</span>
              </li>
            ))}
          </ul>
          {missing.length > 0 ? (
            <p className="hint mt-3">Ainda {missing.join("; ")}.</p>
          ) : null}
          <p className="hint mt-2">
            Investimentos a valor de mercado quando há cotação; sem cotação, a custo com juros
            acumulados. Contas vinculadas a investimentos contam uma única vez (regra em
            docs/esquema.md).
          </p>
        </CardContent>
      </Card>

      <Card aria-labelledby="evolucao-title">
        <CardHeader>
          <CardTitle id="evolucao-title">Evolução (últimos 12 meses)</CardTitle>
        </CardHeader>
        <CardContent>
          <figure>
            <div className="h-64 w-full" role="img" aria-labelledby="evolucao-title">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border/60" />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis
                    tick={{ fontSize: 12 }}
                    width={72}
                    tickFormatter={(v: number) =>
                      v.toLocaleString("pt-BR", { notation: "compact" })
                    }
                  />
                  <Tooltip formatter={(value) => chartValue(Number(value))} />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="net"
                    name="Patrimônio líquido"
                    stroke={SERIES_COLORS.net}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="investments"
                    name="Investimentos (custo)"
                    stroke={SERIES_COLORS.investments}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="bank"
                    name="Saldos bancários"
                    stroke={SERIES_COLORS.bank}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <figcaption className="visually-hidden">
              Gráfico de linhas mensal do patrimônio líquido, com investimentos a custo e saldos
              bancários. Os valores exatos estão na tabela abaixo.
            </figcaption>
          </figure>

          <div
            className="mt-4 overflow-x-auto"
            role="region"
            aria-labelledby="evolucao-tabela-title"
            tabIndex={0}
          >
            <h3 id="evolucao-tabela-title" className="mb-2 text-sm font-medium">
              Valores por mês
            </h3>
            <table className="w-full text-sm">
              <caption className="visually-hidden">
                Evolução mensal aproximada: investimentos a custo, saldos derivados, outros bens e
                dívidas pela última atualização até o fim do mês, e patrimônio líquido.
              </caption>
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">Mês</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Investimentos</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Saldos</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Outros</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Dívidas</th>
                  <th scope="col" className="py-2 text-right font-medium">Líquido</th>
                </tr>
              </thead>
              <tbody>
                {evolution.map((p) => (
                  <tr key={p.monthEnd} className="border-b border-border/60">
                    <th scope="row" className="py-2 pr-3 text-left font-normal whitespace-nowrap">
                      {p.label}
                    </th>
                    <td className="py-2 pr-3 text-right whitespace-nowrap">
                      {formatBRL(p.investments.toString())}
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap">
                      {formatBRL(p.bank.toString())}
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap">
                      {formatBRL(p.other.toString())}
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap">
                      {formatBRL(p.liabilities.toString())}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap font-medium">
                      {formatBRL(p.net.toString())}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="hint mt-2">
            Evolução aproximada: investimentos a custo (não há preço histórico de mercado), saldos
            derivados até o fim do mês e outros bens/dívidas pela última atualização registrada até
            então.
          </p>
        </CardContent>
      </Card>
    </main>
  )
}
