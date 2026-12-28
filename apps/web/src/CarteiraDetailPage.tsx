import { useCallback, useEffect, useState, type FormEvent } from "react"
import Decimal from "decimal.js"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { genericError, loadCarteiraData } from "@/lib/carteira-data"
import { ASSET_CLASS_LABELS, formatBRL, formatQty } from "@/lib/asset-schema"
import { ENTRY_TYPE_LABELS, type EntryTypeForm } from "@/lib/ledger-schema"
import { assetLabel, computeCarteira, type CarteiraRow } from "@/lib/portfolio-view"
import { isQuoteStale } from "@/lib/quotes-core"
import { supabase } from "@/lib/supabase"

export function CarteiraDetailPage({ assetId }: { assetId: string }) {
  const [row, setRow] = useState<CarteiraRow | null>(null)
  const [entries, setEntries] = useState<
    { id: string; entry_type: string; quantity: string; unit_price: string; fees: string; net_amount: string; occurred_on: string }[]
  >([])
  const [notFound, setNotFound] = useState(false)
  const [message, setMessage] = useState("")
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    const data = await loadCarteiraData()
    if (!data) {
      setMessage(genericError)
      return
    }
    const asset = data.assets.find((a) => a.id === assetId)
    if (!asset) {
      setNotFound(true)
      return
    }
    const assetEntries = data.entries.filter((e) => e.asset_id === assetId)
    setEntries(
      [...assetEntries].sort((a, b) => (a.occurred_on > b.occurred_on ? -1 : 1)),
    )
    const [computed] = computeCarteira([asset], assetEntries, data.quotes, data.accrual)
    setRow(computed ?? null)
  }, [assetId])

  useEffect(() => {
    void load()
  }, [load])

  async function submitPrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !row) return
    const raw = Object.fromEntries(new FormData(event.currentTarget).entries())
    const price = String(raw.manualPrice ?? "").trim()
    if (!/^\d+(\.\d+)?$/.test(price) || !new Decimal(price).greaterThan(0)) {
      setMessage(genericError)
      return
    }
    setSaving(true)
    setMessage("")
    try {
      const { error } = await supabase
        .from("assets")
        .update({ manual_price: price, manual_price_at: new Date().toISOString() })
        .eq("id", row.asset.id)
      if (error) throw error
      await load()
    } catch {
      setMessage(genericError)
    } finally {
      setSaving(false)
    }
  }

  async function deleteAsset() {
    if (!supabase || !row) return
    if (!window.confirm("Excluir este ativo e todos os lançamentos dele?")) return
    setDeleting(true)
    try {
      const { error } = await supabase.from("assets").delete().eq("id", row.asset.id)
      if (error) throw error
      window.location.href = "/carteira"
    } catch {
      setMessage(genericError)
      setDeleting(false)
    }
  }

  if (notFound) {
    return (
      <main className="mx-auto w-full max-w-3xl p-4">
        <p className="text-sm">Ativo não encontrado. </p>
        <a href="/carteira" className="text-sm underline underline-offset-4">
          Voltar para a carteira
        </a>
      </main>
    )
  }

  if (!row) {
    return (
      <main className="mx-auto w-full max-w-3xl p-4">
        <p className="text-sm text-muted-foreground">Carregando…</p>
        {message ? <p role="alert" className="mt-2 text-sm">{message}</p> : null}
      </main>
    )
  }

  const { asset } = row
  const label = assetLabel(asset)

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{label}</h1>
          <p className="text-sm text-muted-foreground">
            {asset.name} · {ASSET_CLASS_LABELS[asset.asset_class as keyof typeof ASSET_CLASS_LABELS] ?? asset.asset_class}
          </p>
        </div>
        <a href="/carteira" className="text-sm underline underline-offset-4">
          Voltar para a carteira
        </a>
      </div>

      <Card>
        <CardHeader>
          <CardTitle id="posicao-title">Posição</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
          <p>
            <span className="text-muted-foreground">Quantidade:</span> {formatQty(row.quantity.toString())}
          </p>
          <p>
            <span className="text-muted-foreground">Preço médio:</span> {formatBRL(row.averagePrice.toString())}
          </p>
          <p>
            <span className="text-muted-foreground">Custo total:</span> {formatBRL(row.totalCost.toString())}
          </p>
          <p>
            <span className="text-muted-foreground">Lucro realizado:</span> {formatBRL(row.realizedProfit.toString())}
          </p>
          <p>
            <span className="text-muted-foreground">Cotação manual:</span> {formatBRL(asset.manual_price)}
          </p>
          {row.quote ? (
            <p>
              <span className="text-muted-foreground">Cotação de mercado:</span> {formatBRL(row.quote.price)}
              {row.quote.source === "coingecko" ? " · CoinGecko" : ""}
              {isQuoteStale(row.quote.fetchedAt, Date.now()) ? " (defasada)" : ""} ·{" "}
              {new Date(row.quote.fetchedAt).toLocaleString("pt-BR", {
                day: "2-digit",
                month: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
          ) : null}
          <p>
            <span className="text-muted-foreground">Valor de mercado:</span> {formatBRL(row.marketValue?.toString())}
          </p>
          {row.accrued || row.accrualIncomplete ? (
            <p>
              <span className="text-muted-foreground">Rendimento calculado:</span>{" "}
              {row.accrualIncomplete
                ? "incompleto — valor exibido a custo"
                : "incluído no valor de mercado"}
              {row.matured ? " · vencido" : ""}
            </p>
          ) : null}
          <p>
            <span className="text-muted-foreground">Resultado:</span> {formatBRL(row.result.toString())}
          </p>
          <p>
            <span className="text-muted-foreground">Participação:</span>{" "}
            {row.weight !== null ? `${row.weight.toFixed(1).replace(".", ",")}%` : "—"}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle id="cotacao-title">Cotação manual</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            action={`/carteira/${asset.id}`}
            method="post"
            onSubmit={submitPrice}
            aria-labelledby="cotacao-title"
            className="flex flex-wrap items-end gap-3"
          >
            <div className="field">
              <Label htmlFor="manualPrice">
                Preço atual (R$) <span aria-hidden="true">*</span>
              </Label>
              <Input
                id="manualPrice"
                name="manualPrice"
                type="text"
                inputMode="decimal"
                required
                pattern="\d+(\.\d+)?"
                placeholder="Ex.: 32.50"
                defaultValue={asset.manual_price ?? ""}
                enterKeyHint="done"
              />
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? "Salvando…" : "Salvar cotação"}
            </Button>
          </form>
          <p className="hint mt-2">Usada no modo manual; ativos em modo de mercado usam a cotação em cache (brapi, defasagem de 12h).</p>
        </CardContent>
      </Card>

      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}

      <div>
        <h2 className="mb-2 text-base font-semibold">Lançamentos do ativo</h2>
        <div tabIndex={0} role="region" aria-labelledby="lancamentos-caption" className="overflow-auto">
          <table className="w-full min-w-[560px] text-sm">
            <caption id="lancamentos-caption" className="visually-hidden">
              Lançamentos de {label}
            </caption>
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="sticky top-0 bg-background py-2 pr-3 font-medium">Data</th>
                <th className="sticky top-0 bg-background py-2 pr-3 font-medium">Tipo</th>
                <th className="sticky top-0 bg-background py-2 pr-3 text-right font-medium">Qtd.</th>
                <th className="sticky top-0 bg-background py-2 pr-3 text-right font-medium">Preço</th>
                <th className="sticky top-0 bg-background py-2 text-right font-medium">Valor líq.</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-b border-border/60">
                  <td className="py-2 pr-3 whitespace-nowrap">{e.occurred_on}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {ENTRY_TYPE_LABELS[e.entry_type as EntryTypeForm] ?? e.entry_type}
                  </td>
                  <td className="py-2 pr-3 text-right whitespace-nowrap">{e.quantity}</td>
                  <td className="py-2 pr-3 text-right whitespace-nowrap">{e.unit_price}</td>
                  <td className="py-2 text-right whitespace-nowrap">{e.net_amount}</td>
                </tr>
              ))}
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-muted-foreground">
                    Nenhum lançamento para este ativo.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex items-center gap-3 border-t border-border pt-4">
        <label htmlFor="delete-asset" className="visually-hidden">
          Excluir ativo
        </label>
        <Button id="delete-asset" type="button" variant="outline" disabled={deleting} onClick={() => void deleteAsset()}>
          {deleting ? "Excluindo…" : "Excluir ativo"}
        </Button>
        <span className="hint">Apaga o ativo e todos os lançamentos dele.</span>
      </div>

    </div>
  )
}
