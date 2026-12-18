import { useCallback, useEffect, useState, type FormEvent } from "react"
import { computePortfolio, type LedgerEntryInput } from "@wealthtrack/domain"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  ENTRY_TYPE_LABELS,
  ENTRY_TYPES,
  entryFormSchema,
  toInsertPayload,
  type EntryTypeForm,
} from "@/lib/ledger-schema"
import { supabase } from "@/lib/supabase"

const genericError = "Não foi possível concluir. Tente de novo."

interface AssetRow {
  id: string
  ticker: string | null
  name: string
}

interface EntryRow {
  id: string
  asset_id: string
  entry_type: string
  quantity: string
  unit_price: string
  fees: string
  factor: string | null
  net_amount: string
  occurred_on: string
}

function toDomainInput(row: EntryRow): LedgerEntryInput {
  return {
    id: row.id,
    assetId: row.asset_id,
    type: row.entry_type as LedgerEntryInput["type"],
    quantity: row.quantity,
    unitPrice: row.unit_price,
    fees: row.fees,
    netAmount: row.net_amount,
    occurredOn: row.occurred_on,
    factor: row.factor ?? undefined,
  }
}

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"

export function OperacoesPage({ userId }: { userId: string }) {
  const [assets, setAssets] = useState<AssetRow[]>([])
  const [entries, setEntries] = useState<EntryRow[]>([])
  const [filterFrom, setFilterFrom] = useState("")
  const [filterTo, setFilterTo] = useState("")
  const [filterAsset, setFilterAsset] = useState("")
  const [filterType, setFilterType] = useState("")
  const [type, setType] = useState<EntryTypeForm>("buy")
  const [message, setMessage] = useState("")
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    if (!supabase) return
    const [assetsRes, entriesRes] = await Promise.all([
      supabase.from("assets").select("id,ticker,name").order("ticker"),
      supabase
        .from("ledger_entries")
        .select("id,asset_id,entry_type,quantity,unit_price,fees,factor,net_amount,occurred_on")
        .order("occurred_on", { ascending: false })
        .limit(500),
    ])
    if (!assetsRes.error) setAssets(assetsRes.data ?? [])
    if (!entriesRes.error) setEntries((entriesRes.data ?? []) as EntryRow[])
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const form = event.currentTarget
    const raw = Object.fromEntries(new FormData(form).entries())
    const parsed = entryFormSchema.safeParse({
      assetId: String(raw.assetId ?? ""),
      type: String(raw.type ?? "buy"),
      occurredOn: String(raw.occurredOn ?? ""),
      quantity: String(raw.quantity ?? "0"),
      unitPrice: String(raw.unitPrice ?? "0"),
      factor: String(raw.factor ?? "0"),
      fees: String(raw.fees ?? "0"),
      netAmount: String(raw.netAmount ?? "0"),
    })
    if (!parsed.success) {
      setMessage(genericError)
      return
    }
    const values = parsed.data
    setSaving(true)
    setMessage("")
    try {
      // Domain rule first: the candidate must keep the ledger computable
      // (e.g. a sell larger than the held position is rejected here).
      const { data: assetEntries, error: fetchError } = await supabase
        .from("ledger_entries")
        .select("id,asset_id,entry_type,quantity,unit_price,fees,factor,net_amount,occurred_on")
        .eq("asset_id", values.assetId)
        .order("occurred_on", { ascending: true })
      if (fetchError) throw fetchError
      const candidate: LedgerEntryInput = {
        id: "new",
        assetId: values.assetId,
        type: values.type,
        quantity: values.quantity,
        unitPrice: values.unitPrice,
        fees: values.fees,
        netAmount: toInsertPayload(values).net_amount,
        occurredOn: values.occurredOn,
        factor: values.factor !== "0" ? values.factor : undefined,
      }
      computePortfolio([...((assetEntries ?? []) as EntryRow[]).map(toDomainInput), candidate])

      const { error } = await supabase.from("ledger_entries").insert({
        user_id: userId,
        ...toInsertPayload(values),
      })
      if (error) throw error
      form.reset()
      setType("buy")
      await load()
    } catch {
      setMessage(genericError)
    } finally {
      setSaving(false)
    }
  }

  const tickerOf = (id: string) => assets.find((a) => a.id === id)?.ticker ?? "—"
  const filtered = entries.filter(
    (e) =>
      (!filterFrom || e.occurred_on >= filterFrom) &&
      (!filterTo || e.occurred_on <= filterTo) &&
      (!filterAsset || e.asset_id === filterAsset) &&
      (!filterType || e.entry_type === filterType),
  )

  const showsQuantity = type === "buy" || type === "sell" || type === "bonus"
  const showsPrice = type === "buy" || type === "sell"
  const showsFactor = type === "split" || type === "reverse_split"
  const showsNet = type === "dividend" || type === "jcp" || type === "fii_income" || type === "adjustment"

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4">
      <h1 className="text-2xl font-semibold">Operações</h1>

      <Card>
        <CardHeader>
          <CardTitle id="novo-title">Lançar operação</CardTitle>
        </CardHeader>
        <CardContent>
          {assets.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum ativo cadastrado ainda. Os ativos são cadastrados na carteira.
            </p>
          ) : (
            <form
              action="/operacoes"
              method="post"
              onSubmit={submit}
              aria-labelledby="novo-title"
              className="grid gap-4"
            >
              <div className="field">
                <Label htmlFor="assetId">
                  Ativo <span aria-hidden="true">*</span>
                </Label>
                <select id="assetId" name="assetId" required className={selectClass} defaultValue="">
                  <option value="" disabled>
                    Selecione um ativo
                  </option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.ticker ?? a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <Label htmlFor="type">
                  Tipo <span aria-hidden="true">*</span>
                </Label>
                <select
                  id="type"
                  name="type"
                  required
                  className={selectClass}
                  value={type}
                  onChange={(e) => setType(e.target.value as EntryTypeForm)}
                >
                  {ENTRY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {ENTRY_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <Label htmlFor="occurredOn">
                  Data <span aria-hidden="true">*</span>
                </Label>
                <Input
                  id="occurredOn"
                  name="occurredOn"
                  type="date"
                  required
                  max={new Date().toISOString().slice(0, 10)}
                  enterKeyHint="done"
                />
              </div>

              {showsQuantity ? (
                <div className="field">
                  <Label htmlFor="quantity">
                    Quantidade <span aria-hidden="true">*</span>
                  </Label>
                  <Input
                    id="quantity"
                    name="quantity"
                    type="text"
                    inputMode="decimal"
                    required
                    pattern="\d+(\.\d+)?"
                    placeholder="Ex.: 10 ou 10.5"
                    enterKeyHint="done"
                  />
                  <span className="hint">Use ponto como separador decimal.</span>
                </div>
              ) : null}

              {showsPrice ? (
                <div className="field">
                  <Label htmlFor="unitPrice">
                    Preço unitário (R$) <span aria-hidden="true">*</span>
                  </Label>
                  <Input
                    id="unitPrice"
                    name="unitPrice"
                    type="text"
                    inputMode="decimal"
                    required
                    pattern="\d+(\.\d+)?"
                    placeholder="Ex.: 32.50"
                    enterKeyHint="done"
                  />
                </div>
              ) : null}

              {showsFactor ? (
                <div className="field">
                  <Label htmlFor="factor">
                    Fator <span aria-hidden="true">*</span>
                  </Label>
                  <Input
                    id="factor"
                    name="factor"
                    type="text"
                    inputMode="decimal"
                    required
                    pattern="\d+(\.\d+)?"
                    placeholder="Ex.: 2 (desdobramento) ou 0.1 (grupamento)"
                    enterKeyHint="done"
                  />
                  <span className="hint">Multiplicador aplicado à quantidade atual.</span>
                </div>
              ) : null}

              {showsNet ? (
                <div className="field">
                  <Label htmlFor="netAmount">
                    Valor (R$) <span aria-hidden="true">*</span>
                  </Label>
                  <Input
                    id="netAmount"
                    name="netAmount"
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="Ex.: 125.40"
                    enterKeyHint="done"
                  />
                  {type === "adjustment" ? (
                    <span className="hint">Pode ser negativo para corrigir para baixo.</span>
                  ) : null}
                </div>
              ) : null}

              <div className="field">
                <Label htmlFor="fees">{type === "fee" ? <>Valor da taxa (R$) <span aria-hidden="true">*</span></> : "Taxas (R$)"}</Label>
                <Input
                  id="fees"
                  name="fees"
                  type="text"
                  inputMode="decimal"
                  pattern="\d+(\.\d+)?"
                  required={type === "fee"}
                  placeholder="0"
                  enterKeyHint="done"
                />
              </div>

              <Button type="submit" disabled={saving}>
                {saving ? "Salvando…" : "Salvar operação"}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <search>
        <form
          action="/operacoes"
          method="get"
          className="grid gap-4 sm:grid-cols-4"
          onSubmit={(e) => e.preventDefault()}
        >
          <div className="field">
            <Label htmlFor="filterFrom">De</Label>
            <Input id="filterFrom" type="date" value={filterFrom} onChange={(e) => setFilterFrom(e.target.value)} />
          </div>
          <div className="field">
            <Label htmlFor="filterTo">Até</Label>
            <Input id="filterTo" type="date" value={filterTo} onChange={(e) => setFilterTo(e.target.value)} />
          </div>
          <div className="field">
            <Label htmlFor="filterAsset">Ativo</Label>
            <select id="filterAsset" className={selectClass} value={filterAsset} onChange={(e) => setFilterAsset(e.target.value)}>
              <option value="">Todos</option>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.ticker ?? a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <Label htmlFor="filterType">Tipo</Label>
            <select id="filterType" className={selectClass} value={filterType} onChange={(e) => setFilterType(e.target.value)}>
              <option value="">Todos</option>
              {ENTRY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ENTRY_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
        </form>
      </search>

      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Data</th>
              <th className="py-2 pr-3 font-medium">Tipo</th>
              <th className="py-2 pr-3 font-medium">Ativo</th>
              <th className="py-2 pr-3 text-right font-medium">Qtd.</th>
              <th className="py-2 pr-3 text-right font-medium">Preço</th>
              <th className="py-2 text-right font-medium">Valor líq.</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((e) => (
              <tr key={e.id} className="border-b border-border/60">
                <td className="py-2 pr-3 whitespace-nowrap">{e.occurred_on}</td>
                <td className="py-2 pr-3">{ENTRY_TYPE_LABELS[e.entry_type as EntryTypeForm] ?? e.entry_type}</td>
                <td className="py-2 pr-3">{tickerOf(e.asset_id)}</td>
                <td className="py-2 pr-3 text-right">{e.quantity}</td>
                <td className="py-2 pr-3 text-right">{e.unit_price}</td>
                <td className="py-2 text-right">{e.net_amount}</td>
              </tr>
            ))}
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-4 text-muted-foreground">
                  Nenhum lançamento encontrado.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  )
}
