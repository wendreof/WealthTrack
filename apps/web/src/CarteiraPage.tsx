import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  ASSET_CLASS_LABELS,
  ASSET_CLASSES,
  INDEXERS,
  PRICE_MODE_LABELS,
  PRICE_MODES,
  accountFormSchema,
  assetFormSchema,
  formatBRL,
  formatQty,
  toAccountPayload,
  toAssetPayload,
} from "@/lib/asset-schema"
import {
  ALLOCATION_DIMENSIONS,
  ALLOCATION_DIMENSION_LABELS,
  CHART_COLORS,
  buildAllocation,
  type AllocationDimension,
} from "@/lib/allocation"
import { buildClassGroups } from "@/lib/class-groups"
import {
  computeCarteira,
  type CarteiraRow,
} from "@/lib/portfolio-view"
import { genericError, loadCarteiraData, selectClass, type CarteiraData } from "@/lib/carteira-data"
import { isQuoteStale } from "@/lib/quotes-core"
import { supabase } from "@/lib/supabase"

export function CarteiraTable({ rows }: { rows: CarteiraRow[] }) {
  return (
    <div tabIndex={0} role="region" aria-labelledby="carteira-caption" className="overflow-auto">
      <table className="w-full min-w-[720px] text-sm">
        <caption id="carteira-caption" className="visually-hidden">
          Posição da carteira por ativo
        </caption>
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="sticky top-0 bg-background py-2 pr-3 font-medium">Ativo</th>
            <th className="sticky top-0 bg-background py-2 pr-3 font-medium">Classe</th>
            <th className="sticky top-0 bg-background py-2 pr-3 text-right font-medium">Qtd.</th>
            <th className="sticky top-0 bg-background py-2 pr-3 text-right font-medium">Preço médio</th>
            <th className="sticky top-0 bg-background py-2 pr-3 text-right font-medium">Cotação</th>
            <th className="sticky top-0 bg-background py-2 pr-3 text-right font-medium">Mercado</th>
            <th className="sticky top-0 bg-background py-2 pr-3 text-right font-medium">Resultado</th>
            <th className="sticky top-0 bg-background py-2 text-right font-medium">Part. %</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.asset.id} className="border-b border-border/60">
              <td className="py-2 pr-3 whitespace-nowrap">
                <a href={`/carteira/${r.asset.id}`} className="underline-offset-4 hover:underline">
                  {r.asset.ticker ?? r.asset.name}
                </a>
              </td>
              <td className="py-2 pr-3 whitespace-nowrap">
                {ASSET_CLASS_LABELS[r.asset.asset_class as keyof typeof ASSET_CLASS_LABELS] ?? r.asset.asset_class}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">{formatQty(r.quantity.toString())}</td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">{formatBRL(r.averagePrice.toString())}</td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">
                {formatBRL(r.quote ? r.quote.price : r.asset.manual_price)}
                {r.quote?.source === "coingecko" ? <span className="hint"> CoinGecko</span> : null}
                {r.quote && isQuoteStale(r.quote.fetchedAt, Date.now()) ? (
                  <span className="hint"> (defasada)</span>
                ) : null}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">
                {formatBRL(r.marketValue?.toString())}
                {r.accrualIncomplete ? <span className="hint"> (incompleto)</span> : null}
                {r.matured ? <span className="hint"> (vencido)</span> : null}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap">{formatBRL(r.result.toString())}</td>
              <td className="py-2 text-right whitespace-nowrap">
                {r.weight !== null ? `${r.weight.toFixed(1).replace(".", ",")}%` : "—"}
              </td>
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={8} className="py-4 text-muted-foreground">
                Nenhum ativo cadastrado ainda.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}

export function CarteiraPage({ userId }: { userId: string }) {
  const [data, setData] = useState<CarteiraData | null>(null)
  const [message, setMessage] = useState("")
  const [assetClass, setAssetClass] = useState<(typeof ASSET_CLASSES)[number]>("stock_br")
  const [allocDim, setAllocDim] = useState<AllocationDimension>("produto")
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [savingAsset, setSavingAsset] = useState(false)
  const [savingAccount, setSavingAccount] = useState(false)

  const load = useCallback(async () => {
    const loaded = await loadCarteiraData()
    if (!loaded) {
      setMessage(genericError)
      return
    }
    setData(loaded)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function submitAsset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const form = event.currentTarget
    const raw = Object.fromEntries(new FormData(form).entries())
    const parsed = assetFormSchema.safeParse({
      ticker: String(raw.ticker ?? ""),
      name: String(raw.name ?? ""),
      assetClass: String(raw.assetClass ?? "other"),
      currency: String(raw.currency ?? "BRL"),
      institution: raw.institution ? String(raw.institution) : undefined,
      priceMode: String(raw.priceMode ?? "manual"),
      manualPrice: String(raw.manualPrice ?? ""),
      coingeckoId: String(raw.coingeckoId ?? ""),
      indexer: raw.indexer ? String(raw.indexer) : undefined,
      rate: String(raw.rate ?? ""),
      maturity: String(raw.maturity ?? ""),
    })
    if (!parsed.success) {
      setMessage(genericError)
      return
    }
    setSavingAsset(true)
    setMessage("")
    try {
      const { error } = await supabase
        .from("assets")
        .insert({ user_id: userId, ...toAssetPayload(parsed.data) })
      if (error) throw error
      form.reset()
      setAssetClass("stock_br")
      await load()
    } catch {
      setMessage(genericError)
    } finally {
      setSavingAsset(false)
    }
  }

  async function submitAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const form = event.currentTarget
    const raw = Object.fromEntries(new FormData(form).entries())
    const parsed = accountFormSchema.safeParse({
      name: String(raw.name ?? ""),
      institution: String(raw.institution ?? ""),
      currency: String(raw.currency ?? "BRL"),
      type: String(raw.type ?? "other"),
      lastFourDigits: String(raw.lastFourDigits ?? ""),
    })
    if (!parsed.success) {
      setMessage(genericError)
      return
    }
    setSavingAccount(true)
    setMessage("")
    try {
      const { error } = await supabase
        .from("accounts")
        .insert({ user_id: userId, ...toAccountPayload(parsed.data) })
      if (error) throw error
      form.reset()
      await load()
    } catch {
      setMessage(genericError)
    } finally {
      setSavingAccount(false)
    }
  }

  async function deleteAccount(id: string) {
    if (!supabase) return
    const { error } = await supabase.from("accounts").delete().eq("id", id)
    if (error) {
      setMessage(genericError)
      return
    }
    await load()
  }

  const rows = data ? computeCarteira(data.assets, data.entries, data.quotes, data.accrual) : []
  const allocationInputs = rows.map((r) => ({
    asset: r.asset,
    basis: Number(r.marketValue ?? r.totalCost),
  }))
  const allocation = buildAllocation(allocationInputs, allocDim)
  const classGroups = buildClassGroups(allocationInputs)

  const moveAllocFocus = (next: number) => {
    setAllocDim(ALLOCATION_DIMENSIONS[next]!)
    tabRefs.current[next]?.focus()
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-4">
      <h1 className="text-2xl font-semibold">Carteira</h1>

      {rows.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle id="alocacao-title">Alocação</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div
              role="tablist"
              aria-label="Dimensão da alocação"
              className="flex overflow-x-auto"
            >
              {ALLOCATION_DIMENSIONS.map((d, i) => (
                <button
                  key={d}
                  type="button"
                  role="tab"
                  id={`alocacao-tab-${d}`}
                  aria-selected={d === allocDim}
                  tabIndex={d === allocDim ? 0 : -1}
                  className="flex-none"
                  onClick={() => setAllocDim(d)}
                  onKeyDown={(e) => {
                    let next: number | null = null
                    if (e.key === "ArrowRight") next = (i + 1) % ALLOCATION_DIMENSIONS.length
                    else if (e.key === "ArrowLeft")
                      next = (i - 1 + ALLOCATION_DIMENSIONS.length) % ALLOCATION_DIMENSIONS.length
                    else if (e.key === "Home") next = 0
                    else if (e.key === "End") next = ALLOCATION_DIMENSIONS.length - 1
                    if (next === null) return
                    e.preventDefault()
                    moveAllocFocus(next)
                  }}
                  ref={(el) => {
                    tabRefs.current[i] = el
                  }}
                >
                  {ALLOCATION_DIMENSION_LABELS[d]}
                </button>
              ))}
            </div>
            <div
              role="tabpanel"
              aria-labelledby={`alocacao-tab-${allocDim}`}
              tabIndex={0}
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="relative h-56 w-full shrink-0 sm:w-56">
                  <div
                    role="img"
                    aria-label={`Alocação da carteira por ${ALLOCATION_DIMENSION_LABELS[allocDim].toLowerCase()}`}
                    className="h-full w-full"
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={allocation.segments}
                          dataKey="value"
                          nameKey="label"
                          innerRadius="55%"
                          outerRadius="85%"
                          paddingAngle={2}
                        >
                          {allocation.segments.map((entry, i) => (
                            <Cell
                              key={entry.label}
                              fill={CHART_COLORS[i % CHART_COLORS.length]}
                            />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums"
                  >
                    {formatBRL(allocation.total.toFixed(2))}
                  </span>
                </div>
                <ul className="grid flex-1 gap-1 text-sm">
                  {allocation.segments.map((s, i) => (
                    <li
                      key={s.label}
                      className="flex items-center justify-between gap-3 border-b border-border/60 pb-1"
                    >
                      <span className="inline-flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="inline-block h-3 w-3 rounded-sm"
                          style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                        />
                        {s.label}
                      </span>
                      <span className="whitespace-nowrap tabular-nums">
                        {s.pct} — {formatBRL(s.value.toFixed(2))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {classGroups.length > 0 ? (
        <section aria-labelledby="por-classe-title" className="accordion rounded-lg border bg-card p-4">
          <h2 id="por-classe-title" className="text-base font-semibold">
            Por classe
          </h2>
          <ul className="mt-2">
            {classGroups.map((g) => (
              <li key={g.label}>
                <details className="border-b border-border/60">
                  <summary className="py-2 text-sm">
                    <span className="inline-flex items-center gap-2">
                      {g.label}
                      <span className="rounded-full border border-border px-1.5 text-xs text-muted-foreground">
                        {g.count}
                      </span>
                    </span>
                    <span className="ml-auto inline-flex items-center gap-3 whitespace-nowrap tabular-nums">
                      <span>{g.pct}</span>
                      <span>{formatBRL(g.value.toFixed(2))}</span>
                    </span>
                  </summary>
                  <ul className="ml-5 grid gap-1 pb-2 text-sm">
                    {g.holdings.map((h) => (
                      <li key={h.label} className="flex justify-between gap-3">
                        <span>{h.label}</span>
                        <span className="whitespace-nowrap tabular-nums">
                          {h.pct} — {formatBRL(h.value.toFixed(2))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <CarteiraTable rows={rows} />
      <p className="text-sm text-muted-foreground">
        Resultado = realizado + (mercado − custo) quando há cotação manual; sem cotação, só o realizado.
        “—” significa cotação ainda não informada.
      </p>

      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle id="novo-ativo-title">Cadastrar ativo</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            action="/carteira"
            method="post"
            onSubmit={submitAsset}
            aria-labelledby="novo-ativo-title"
            className="grid gap-4 sm:grid-cols-2"
          >
            <div className="field">
              <Label htmlFor="ticker">Ticker</Label>
              <Input id="ticker" name="ticker" type="text" placeholder="Ex.: PETR4" enterKeyHint="next" />
              <span className="hint">Opcional para renda fixa e outros.</span>
            </div>
            <div className="field">
              <Label htmlFor="name">
                Nome <span aria-hidden="true">*</span>
              </Label>
              <Input id="name" name="name" type="text" required enterKeyHint="next" />
            </div>
            <div className="field">
              <Label htmlFor="assetClass">
                Classe <span aria-hidden="true">*</span>
              </Label>
              <select
                id="assetClass"
                name="assetClass"
                required
                className={selectClass}
                value={assetClass}
                onChange={(e) => setAssetClass(e.target.value as (typeof ASSET_CLASSES)[number])}
              >
                {ASSET_CLASSES.map((c) => (
                  <option key={c} value={c}>
                    {ASSET_CLASS_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <Label htmlFor="priceMode">Modo de preço</Label>
              <select id="priceMode" name="priceMode" className={selectClass} defaultValue="manual">
                {PRICE_MODES.map((m) => (
                  <option key={m} value={m}>
                    {PRICE_MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <Label htmlFor="manualPrice">Cotação manual (R$)</Label>
              <Input
                id="manualPrice"
                name="manualPrice"
                type="text"
                inputMode="decimal"
                placeholder="Ex.: 32.50"
                enterKeyHint="done"
              />
              <span className="hint">Usada no modo manual; no modo mercado vale a cotação em cache.</span>
            </div>
            <div className="field">
              <Label htmlFor="currency">Moeda</Label>
              <Input id="currency" name="currency" type="text" defaultValue="BRL" maxLength={3} enterKeyHint="done" />
            </div>
            <div className="field">
              <Label htmlFor="assetInstitution">Instituição</Label>
              <Input id="assetInstitution" name="institution" type="text" enterKeyHint="next" placeholder="Ex.: Corretora X" />
              <span className="hint">Corretora ou banco onde o ativo está. Alimenta a aba Instituição.</span>
            </div>

            {assetClass === "fixed_income" ? (
              <>
                <div className="field">
                  <Label htmlFor="indexer">
                    Indexador <span aria-hidden="true">*</span>
                  </Label>
                  <select id="indexer" name="indexer" required className={selectClass} defaultValue="">
                    <option value="" disabled>
                      Selecione
                    </option>
                    {INDEXERS.map((i) => (
                      <option key={i} value={i}>
                        {i.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <Label htmlFor="rate">
                    Taxa (% a.a.) <span aria-hidden="true">*</span>
                  </Label>
                  <Input id="rate" name="rate" type="text" inputMode="decimal" required placeholder="Ex.: 10.5" enterKeyHint="next" />
                </div>
                <div className="field">
                  <Label htmlFor="maturity">
                    Vencimento <span aria-hidden="true">*</span>
                  </Label>
                  <Input id="maturity" name="maturity" type="date" required enterKeyHint="done" />
                </div>
              </>
            ) : null}

            {assetClass === "crypto" ? (
              <div className="field">
                <Label htmlFor="coingeckoId">
                  ID CoinGecko <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="coingeckoId"
                  name="coingeckoId"
                  type="text"
                  required
                  placeholder="Ex.: bitcoin"
                  enterKeyHint="done"
                />
                <span className="hint">Identificador na CoinGecko, usado nas cotações de mercado.</span>
              </div>
            ) : null}

            <div className="sm:col-span-2">
              <Button type="submit" disabled={savingAsset}>
                {savingAsset ? "Salvando…" : "Cadastrar ativo"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle id="contas-title">Contas</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {data && data.accounts.length > 0 ? (
            <ul className="grid gap-2 text-sm">
              {data.accounts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                  <span>
                    {a.name}
                    {a.institution ? ` — ${a.institution}` : ""}
                    {a.last_four_digits ? ` (•••• ${a.last_four_digits})` : ""}
                  </span>
                  <Button type="button" variant="outline" onClick={() => void deleteAccount(a.id)}>
                    Excluir
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nenhuma conta cadastrada.</p>
          )}

          <form
            action="/carteira"
            method="post"
            onSubmit={submitAccount}
            aria-labelledby="contas-title"
            className="grid gap-4 sm:grid-cols-2"
          >
            <div className="field">
              <Label htmlFor="accountName">
                Nome <span aria-hidden="true">*</span>
              </Label>
              <Input id="accountName" name="name" type="text" required enterKeyHint="next" />
            </div>
            <div className="field">
              <Label htmlFor="institution">Instituição</Label>
              <Input id="institution" name="institution" type="text" enterKeyHint="next" />
            </div>
            <div className="field">
              <Label htmlFor="accountType">Tipo</Label>
              <select id="accountType" name="type" className={selectClass} defaultValue="other">
                <option value="bank">Banco</option>
                <option value="brokerage">Corretora</option>
                <option value="other">Outro</option>
              </select>
            </div>
            <div className="field">
              <Label htmlFor="lastFourDigits">Últimos 4 dígitos</Label>
              <Input
                id="lastFourDigits"
                name="lastFourDigits"
                type="text"
                inputMode="numeric"
                maxLength={4}
                pattern="\d{0,4}"
                enterKeyHint="done"
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={savingAccount}>
                {savingAccount ? "Salvando…" : "Adicionar conta"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
