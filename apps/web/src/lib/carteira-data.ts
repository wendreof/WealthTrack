import { ensureSeries } from "@/lib/bcb-series"
import type { AccrualContext, AccountRow, AssetRow, EntryRow } from "@/lib/portfolio-view"
import type { CachedQuote } from "@/lib/quotes-core"
import { fetchQuotes } from "@/lib/quotes"
import { supabase } from "@/lib/supabase"

function todayIsoLocal(now: Date = new Date()): string {
  const mm = String(now.getMonth() + 1).padStart(2, "0")
  const dd = String(now.getDate()).padStart(2, "0")
  return `${now.getFullYear()}-${mm}-${dd}`
}

export const genericError = "Não foi possível concluir. Tente de novo."

export const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"

export interface CarteiraData {
  assets: AssetRow[]
  entries: EntryRow[]
  accounts: AccountRow[]
  /** Market quotes keyed by ticker (empty when unavailable; manual fallback applies). */
  quotes: Map<string, CachedQuote>
  /** BCB series for fixed-income accrual; null when no calculated assets or load failed. */
  accrual: AccrualContext | null
}

export async function loadCarteiraData(): Promise<CarteiraData | null> {
  if (!supabase) return null
  const [assetsRes, entriesRes, accountsRes] = await Promise.all([
    supabase
      .from("assets")
      .select("id,ticker,name,asset_class,institution,currency,price_mode,manual_price,coingecko_id,indexer,rate,maturity")
      .order("ticker"),
    supabase
      .from("ledger_entries")
      .select(
        "id,asset_id,entry_type,quantity,unit_price,fees,factor,net_amount,occurred_on,transfer_pair_id,account_id",
      )
      .order("occurred_on", { ascending: true })
      .limit(1000),
    supabase.from("accounts").select("id,name,institution,currency,type,last_four_digits").order("name"),
  ])
  if (assetsRes.error || entriesRes.error || accountsRes.error) return null
  const assets = (assetsRes.data ?? []) as AssetRow[]
  const marketAssets = assets.filter((a) => a.price_mode === "market" && a.ticker)
  const brapiSymbols = [
    ...new Set(
      marketAssets.filter((a) => a.asset_class !== "crypto").map((a) => a.ticker as string),
    ),
  ]
  const cryptoSymbols = [
    ...new Set(
      marketAssets
        .filter((a) => a.asset_class === "crypto" && a.coingecko_id)
        .map((a) => a.ticker as string),
    ),
  ]
  const quotes = await fetchQuotes(brapiSymbols, cryptoSymbols)

  const entries = (entriesRes.data ?? []) as EntryRow[]
  let accrual: AccrualContext | null = null
  const hasCalculated = assets.some(
    (a) => a.asset_class === "fixed_income" && a.price_mode === "calculated",
  )
  if (hasCalculated && entries.length > 0) {
    try {
      const today = todayIsoLocal()
      const from = entries.reduce(
        (min, e) => (e.occurred_on < min ? e.occurred_on : min),
        today,
      )
      accrual = { seriesByCode: await ensureSeries(from, today), asOf: today }
    } catch {
      accrual = null
    }
  }

  return {
    assets,
    entries,
    accounts: (accountsRes.data ?? []) as AccountRow[],
    quotes,
    accrual,
  }
}
