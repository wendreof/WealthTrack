import { useEffect, useState } from "react"
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts"
import { accumulateRateFactor, modifiedDietz, type IndexPoint } from "@wealthtrack/domain"
import Decimal from "decimal.js"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { NotificationControl } from "@/components/NotificationControl"
import { ASSET_CLASS_LABELS, formatBRL } from "@/lib/asset-schema"
import { ensureSeries } from "@/lib/bcb-series"
import { genericError, loadCarteiraData, type CarteiraData } from "@/lib/carteira-data"
import { buildHero, sumIncome90d } from "@/lib/hero-copy"
import { buildHighlights } from "@/lib/highlight-cards"
import { computeComposition, linkedAccountIds, type Composition } from "@/lib/patrimonio"
import { loadPatrimonioExtra, type PatrimonioExtra } from "@/lib/patrimonio-data"
import { computeDashboard, toDomainInput, type DashboardData } from "@/lib/portfolio-view"

const CHART_COLORS = ["#22c55e", "#16a34a", "#15803d", "#4ade80", "#86efac", "#14532d", "#a3e635"]

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold">{value}</p>
        {hint ? <p className="hint mt-1">{hint}</p> : null}
      </CardContent>
    </Card>
  )
}

interface PerfRow {
  label: string
  dietz: string
  cdi: string
  ipca: string
  incomplete: boolean
}

function isoToday(now: Date = new Date()): string {
  const mm = String(now.getMonth() + 1).padStart(2, "0")
  const dd = String(now.getDate()).padStart(2, "0")
  return `${now.getFullYear()}-${mm}-${dd}`
}

function formatPct(rate: Decimal | null): string {
  return rate === null ? "—" : `${rate.times(100).toFixed(2).replace(".", ",")}%`
}

function formatIndexPct(factor: Decimal): string {
  return `${factor.minus(1).times(100).toFixed(2).replace(".", ",")}%`
}

async function loadPerformance(
  loaded: CarteiraData,
): Promise<{ rows: PerfRow[]; series: Map<number, IndexPoint[]> }> {
  const today = isoToday()
  const [yyyy, mm] = today.split("-")
  const monthStart = `${yyyy}-${mm}-01`
  const yearStart = `${yyyy}-01-01`
  const firstEntry = loaded.entries.reduce(
    (min, e) => (e.occurred_on < min ? e.occurred_on : min),
    today,
  )
  const neededFrom = firstEntry < yearStart ? firstEntry : yearStart
  const series: Map<number, IndexPoint[]> = loaded.accrual
    ? new Map(loaded.accrual.seriesByCode)
    : await ensureSeries(neededFrom, today)
  const cdiPoints = series.get(12) ?? []
  const ipcaPoints = series.get(433) ?? []
  const domainEntries = loaded.entries.map(toDomainInput)

  const rows = [
    { label: "Mês", from: monthStart },
    { label: "Ano", from: yearStart },
    { label: "Acumulado", from: firstEntry },
  ].map(({ label, from }) => {
    const dietz = modifiedDietz(domainEntries, from, today)
    const cdi = accumulateRateFactor(cdiPoints, from, today, "daily")
    const ipca = accumulateRateFactor(ipcaPoints, from, today, "monthly")
    return {
      label,
      dietz: formatPct(dietz.rate),
      cdi: formatIndexPct(cdi.factor),
      ipca: formatIndexPct(ipca.factor),
      incomplete: !cdi.complete || !ipca.complete,
    }
  })
  return { rows, series }
}

export function DashboardPage({ userId }: { userId: string }) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [extra, setExtra] = useState<PatrimonioExtra | null>(null)
  const [linked, setLinked] = useState<ReadonlySet<string>>(new Set())
  const [message, setMessage] = useState("")
  const [perf, setPerf] = useState<PerfRow[] | null>(null)
  const [perfError, setPerfError] = useState(false)
  const [dividends90d, setDividends90d] = useState(() => new Decimal(0))
  const [hidden, setHidden] = useState(
    () => typeof localStorage !== "undefined" && localStorage.getItem("wt-hide-balances") === "1",
  )

  const toggleHidden = () => {
    setHidden((prev) => {
      const next = !prev
      try {
        localStorage.setItem("wt-hide-balances", next ? "1" : "0")
      } catch {
        // Storage unavailable (private mode): toggle still works for this session.
      }
      return next
    })
  }

  useEffect(() => {
    void (async () => {
      const [loaded, extraData] = await Promise.all([loadCarteiraData(), loadPatrimonioExtra()])
      if (!loaded) {
        setMessage(genericError)
        return
      }
      setExtra(extraData)
      setLinked(linkedAccountIds(loaded.entries))
      setDividends90d(sumIncome90d(loaded.entries, new Date()))
      setData(
        computeDashboard(loaded.assets, loaded.entries, new Date(), loaded.quotes, loaded.accrual),
      )
      if (loaded.entries.length > 0) {
        try {
          const { rows, series } = await loadPerformance(loaded)
          setPerf(rows)
          if (!loaded.accrual) {
            setData(
              computeDashboard(loaded.assets, loaded.entries, new Date(), loaded.quotes, {
                seriesByCode: series,
                asOf: isoToday(),
              }),
            )
          }
        } catch {
          setPerfError(true)
        }
      }
    })()
  }, [])

  if (message) {
    return (
      <main className="mx-auto w-full max-w-4xl p-4">
        <p role="alert" className="text-sm">
          {message}
        </p>
      </main>
    )
  }

  if (!data) {
    return (
      <main className="mx-auto w-full max-w-4xl p-4">
        <p className="text-sm text-muted-foreground">Carregando…</p>
      </main>
    )
  }

  const composition: Composition | null =
    extra && data
      ? computeComposition({
          investments: data.patrimony,
          accounts: extra.accounts,
          bankRows: extra.bankRows,
          otherAssets: extra.otherAssets,
          liabilities: extra.liabilities,
          linkedAccounts: linked,
        })
      : null
  const netWorth = composition ? composition.net : data.patrimony
  const hasExtra =
    composition !== null &&
    (composition.hasBank || composition.hasOther || composition.hasLiabilities)

  if (!data.hasEntries && !hasExtra) {
    return (
      <main className="mx-auto w-full max-w-4xl p-4">
        <Card>
          <CardHeader>
            <CardTitle>Nada por aqui ainda</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <p className="text-muted-foreground">
              O painel mostra patrimônio, investido e resultado a partir dos seus lançamentos e
              contas.
            </p>
            <p>
              Comece cadastrando um ativo em <a href="/carteira" className="underline underline-offset-4">Carteira</a>
              , lançando a primeira compra em <a href="/operacoes" className="underline underline-offset-4">Operações</a>{" "}
              ou importando um extrato em <a href="/importar" className="underline underline-offset-4">Importar</a>.
            </p>
          </CardContent>
        </Card>
      </main>
    )
  }

  const totalClass = data.byClass.reduce((sum, c) => sum + c.value, 0)
  const hero = buildHero({
    patrimony: netWorth,
    monthNet: data.month.net,
    dividends90d,
    asOf: isoToday(),
    hidden,
  })
  const monthToneClass =
    hero.monthTone === "positive"
      ? "text-primary"
      : hero.monthTone === "negative"
        ? "text-destructive"
        : ""
  const highlights = data.hasEntries
    ? buildHighlights(
        data.byClass.map((c) => ({
          label: ASSET_CLASS_LABELS[c.label as keyof typeof ASSET_CLASS_LABELS] ?? c.label,
          value: c.value,
        })),
        hidden,
      )
    : []
  const patrimonyHint = [
    hasExtra
      ? "Investimentos + saldos + outros bens − dívidas."
      : "Investimentos. Sem saldos bancários, outros bens ou dívidas ainda.",
    data.unpricedCount > 0
      ? `${data.unpricedCount} sem cotação entram pelo custo.`
      : "",
    data.staleCount > 0 ? `${data.staleCount} com cotação defasada.` : "",
    data.accrualIncompleteCount > 0
      ? `${data.accrualIncompleteCount} em renda fixa a custo (cálculo incompleto).`
      : "",
  ]
    .filter(Boolean)
    .join(" ")

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">Painel</h1>

      <section
        aria-label="Resumo do patrimônio"
        className="rounded-lg border bg-card p-4 sm:p-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm text-muted-foreground">Seu patrimônio</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums">{hero.patrimony}</p>
          </div>
          <button
            type="button"
            aria-pressed={hidden}
            onClick={toggleHidden}
            className="shrink-0 rounded-md px-2 py-1 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            {hidden ? "Mostrar valores" : "Ocultar valores"}
          </button>
        </div>
        {data.hasEntries ? (
          <p className="mt-3 text-sm leading-6">
            Resultado no mês:{" "}
            <span className={monthToneClass}>
              {hero.monthVerb}
              {hero.monthTone === "neutral" ? " em" : ""} {hero.monthValue}
              {hero.monthPct ? ` (${hero.monthPct})` : ""}
            </span>
            .
          </p>
        ) : null}
        {hero.proventosVisible ? (
          <p className="mt-1 text-sm leading-6">
            Você recebeu <span className="text-primary">{hero.proventos}</span> em proventos nos
            últimos 90 dias.
          </p>
        ) : null}
        <p className="hint mt-2">Atualizado em {hero.asOf}</p>
      </section>

      {highlights.length > 0 ? (
        <section aria-label="Destaques de alocação" className="flex flex-wrap gap-3">
          {highlights.map((h) => (
            <Card key={h.label} className="min-w-44 grow basis-44">
              <CardHeader className="pb-1">
                <CardTitle className="text-sm font-medium text-muted-foreground">{h.label}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">{h.pct}</p>
                <p className="hint mt-1">{h.value}</p>
                <div
                  aria-hidden="true"
                  className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${h.share}%` }}
                  />
                </div>
              </CardContent>
            </Card>
          ))}
        </section>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Patrimônio"
          value={formatBRL(netWorth.toString())}
          hint={patrimonyHint}
        />
        {/* Result cards read ledger entries only: bank statement rows and
            paired transfers never enter income/expense (tracer 5 rules). */}
        {data.hasEntries ? (
          <>
            <StatCard label="Investido" value={formatBRL(data.invested.toString())} hint="Custo total das posições." />
            <StatCard
              label="Resultado no mês"
              value={formatBRL(data.month.net.toString())}
              hint="Realizado + renda − taxas do mês."
            />
            <StatCard
              label="Resultado no ano"
              value={formatBRL(data.year.net.toString())}
              hint="Realizado + renda − taxas do ano."
            />
            <StatCard
              label="Resultado acumulado"
              value={formatBRL(data.allTime.net.toString())}
              hint="Realizado + renda − taxas, desde o início."
            />
          </>
        ) : null}
      </div>

      {data.hasEntries ? (
      <Card>
        <CardHeader>
          <CardTitle id="desempenho-title">Desempenho vs. CDI/IPCA</CardTitle>
        </CardHeader>
        <CardContent>
          {perfError ? (
            <p className="text-sm text-muted-foreground">Séries econômicas indisponíveis no momento.</p>
          ) : perf === null ? (
            <p className="text-sm text-muted-foreground">Carregando séries do BCB…</p>
          ) : (
            <>
              <div className="overflow-x-auto" role="region" aria-labelledby="desempenho-title" tabIndex={0}>
                <table className="w-full text-sm">
                  <caption className="visually-hidden">
                    Rentabilidade de Dietz sobre custo comparada à acumulação de CDI e IPCA do BCB por período
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" className="pb-2 text-left font-medium text-muted-foreground">Período</th>
                      <th scope="col" className="pb-2 text-right font-medium text-muted-foreground">Dietz</th>
                      <th scope="col" className="pb-2 text-right font-medium text-muted-foreground">CDI</th>
                      <th scope="col" className="pb-2 text-right font-medium text-muted-foreground">IPCA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {perf.map((row) => (
                      <tr key={row.label} className="border-t">
                        <th scope="row" className="py-2 text-left font-normal">
                          {row.label}
                          {row.incomplete ? " *" : ""}
                        </th>
                        <td className="py-2 text-right">{row.dietz}</td>
                        <td className="py-2 text-right">{row.cdi}</td>
                        <td className="py-2 text-right">{row.ipca}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="hint mt-2">
                Rentabilidade de Dietz sobre custo — estimativa que não inclui a valorização não realizada das
                posições. * Comparação incompleta: lacunas nas séries do período.
              </p>
            </>
          )}
        </CardContent>
      </Card>
      ) : null}

      {data.hasEntries ? (
      <Card>
        <CardHeader>
          <CardTitle id="composicao-title">Composição por classe</CardTitle>
        </CardHeader>
        <CardContent>
          <figure>
            <div className="h-64 w-full" role="img" aria-labelledby="composicao-title">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.byClass}
                    dataKey="value"
                    nameKey="label"
                    innerRadius="55%"
                    outerRadius="85%"
                    paddingAngle={2}
                  >
                    {data.byClass.map((entry, i) => (
                      <Cell key={entry.label} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value) => formatBRL(String(value))}
                    labelFormatter={(label) =>
                      ASSET_CLASS_LABELS[label as keyof typeof ASSET_CLASS_LABELS] ?? label
                    }
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <figcaption className="visually-hidden">
              Gráfico de pizza da composição da carteira por classe de ativo. Os valores estão na lista
              ao lado do gráfico.
            </figcaption>
          </figure>
          <ul className="mt-3 grid gap-1 text-sm">
            {data.byClass.map((c, i) => (
              <li key={c.label} className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-block h-3 w-3 rounded-sm"
                    style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                  />
                  {ASSET_CLASS_LABELS[c.label as keyof typeof ASSET_CLASS_LABELS] ?? c.label}
                </span>
                <span>
                  {formatBRL(c.text)} (
                  {totalClass > 0 ? ((c.value / totalClass) * 100).toFixed(1).replace(".", ",") : "0,0"}%)
                </span>
              </li>
            ))}
          </ul>
          <p className="hint mt-2">
            Valor de mercado quando há cotação manual; sem cotação, pelo custo investido.
          </p>
          </CardContent>
        </Card>
      ) : null}

      <NotificationControl userId={userId} />
    </div>
  )
}
