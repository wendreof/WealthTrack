import {
  accruedValue,
  computePortfolio,
  type AccruedValue,
  type FixedIncomeIndexer,
  type IndexPoint,
  type LedgerEntryInput,
} from "@wealthtrack/domain"
import Decimal from "decimal.js"
import { isQuoteStale, type CachedQuote } from "@/lib/quotes-core"
import { weightPercent } from "@/lib/weights"

export interface AssetRow {
  id: string
  ticker: string | null
  name: string
  asset_class: string
  institution: string | null
  currency: string
  price_mode: string
  manual_price: string | null
  coingecko_id: string | null
  indexer: string | null
  rate: string | null
  maturity: string | null
}

export interface EntryRow {
  id: string
  asset_id: string
  entry_type: string
  quantity: string
  unit_price: string
  fees: string
  factor: string | null
  net_amount: string
  occurred_on: string
  transfer_pair_id: string | null
  /** Accounts linked to this entry (double-count guard in patrimonio.ts). */
  account_id?: string | null
}

export interface AccountRow {
  id: string
  name: string
  institution: string | null
  currency: string
  type: string
  last_four_digits: string | null
}

export function toDomainInput(row: EntryRow): LedgerEntryInput {
  return {
    id: row.id,
    assetId: row.asset_id,
    type: row.entry_type as LedgerEntryInput["type"],
    quantity: row.quantity,
    unitPrice: row.unit_price,
    fees: row.fees,
    netAmount: row.net_amount,
    occurredOn: row.occurred_on,
    transferPairId: row.transfer_pair_id ?? undefined,
    factor: row.factor ?? undefined,
  }
}

export interface CarteiraRow {
  asset: AssetRow
  quantity: Decimal
  averagePrice: Decimal
  totalCost: Decimal
  realizedProfit: Decimal
  marketValue: Decimal | null
  result: Decimal
  weight: number | null
  /** Market quote actually used (price_mode=market), or null when manual/unpriced. */
  quote: CachedQuote | null
  /** True when a calculated (accrued) value was computed for this row. */
  accrued: boolean
  /** Calculated basis but series missing/incomplete (value falls back to cost). */
  accrualIncomplete: boolean
  matured: boolean
}

/** BCB series + valuation date for fixed-income accrual (price_mode=calculated). */
export interface AccrualContext {
  seriesByCode: ReadonlyMap<number, IndexPoint[]>
  asOf: string
}

export function computeCarteira(
  assets: AssetRow[],
  entries: EntryRow[],
  quotes?: ReadonlyMap<string, CachedQuote>,
  accrual?: AccrualContext | null,
): CarteiraRow[] {
  const { positions } = computePortfolio(entries.map(toDomainInput))

  const rows = assets.map((asset) => {
    const p = positions[asset.id]
    const quantity = p?.quantity ?? new Decimal(0)
    const totalCost = p?.totalCost ?? new Decimal(0)
    const realizedProfit = p?.realizedProfit ?? new Decimal(0)
    const quote =
      asset.price_mode === "market" && asset.ticker
        ? (quotes?.get(asset.ticker) ?? null)
        : null
    const price = quote
      ? new Decimal(quote.price)
      : asset.manual_price
        ? new Decimal(asset.manual_price)
        : null
    const isCalculated =
      asset.asset_class === "fixed_income" && asset.price_mode === "calculated"
    const accrued: AccruedValue | null =
      isCalculated && accrual
        ? accruedValue(
            entries.filter((e) => e.asset_id === asset.id).map(toDomainInput),
            {
              indexer: (asset.indexer as FixedIncomeIndexer | null) ?? "selic",
              rate: asset.rate ?? "0",
              maturity: asset.maturity,
            },
            {
              cdi: accrual.seriesByCode.get(12) ?? [],
              ipca: accrual.seriesByCode.get(433) ?? [],
            },
            accrual.asOf,
          )
        : null
    const accrualIncomplete = isCalculated && (!accrued || !accrued.complete)
    const marketValue = quantity.isZero()
      ? new Decimal(0)
      : accrued && accrued.complete
        ? accrued.value
        : isCalculated && accrual
          ? totalCost
          : price
            ? quantity.times(price)
            : null
    const result =
      marketValue === null ? realizedProfit : realizedProfit.plus(marketValue).minus(totalCost)
    return {
      asset,
      quantity,
      averagePrice: p?.averagePrice ?? new Decimal(0),
      totalCost,
      realizedProfit,
      marketValue,
      result,
      weight: null as number | null,
      quote,
      accrued: accrued !== null,
      accrualIncomplete,
      matured: accrued?.matured ?? false,
    }
  })

  const totalMarket = rows.reduce((sum, r) => (r.marketValue ? sum.plus(r.marketValue) : sum), new Decimal(0))
  const totalMarketStr = totalMarket.toString()
  for (const r of rows) {
    r.weight = r.marketValue ? weightPercent(r.marketValue.toString(), totalMarketStr) : null
  }

  return rows
}

export function assetLabel(asset: AssetRow): string {
  return asset.ticker ?? asset.name
}

export interface PeriodTotals {
  realized: Decimal
  income: Decimal
  fees: Decimal
  /** realized + income − fees inside the window. */
  net: Decimal
}

function dayBefore(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/**
 * Realized profit, income and fees inside [from, to] (inclusive, by occurredOn),
 * computed as the difference of two cumulative computePortfolio runs.
 * Unrealized variation is excluded: manual prices only exist "now".
 */
export function periodTotals(entries: EntryRow[], from?: string, to?: string): PeriodTotals {
  // Windowed cutoffs: a ledger transfer pair straddling the boundary shows
  // one side only here and must not throw (regression test in this file).
  const upto = (cutoff?: string) =>
    computePortfolio(
      entries.filter((e) => !cutoff || e.occurred_on <= cutoff).map(toDomainInput),
      { requireCompleteTransferPairs: false },
    )
  const end = upto(to)
  const before = from ? upto(dayBefore(from)) : null
  const zero = new Decimal(0)
  const realized = end.realizedProfit.minus(before?.realizedProfit ?? zero)
  const income = end.totalIncome.minus(before?.totalIncome ?? zero)
  const fees = end.totalFees.minus(before?.totalFees ?? zero)
  return { realized, income, fees, net: realized.plus(income).minus(fees) }
}

export interface DashboardData {
  hasEntries: boolean
  invested: Decimal
  patrimony: Decimal
  unpricedCount: number
  staleCount: number
  accrualIncompleteCount: number
  month: PeriodTotals
  year: PeriodTotals
  allTime: PeriodTotals
  byClass: { label: string; value: number; text: string }[]
}

export function computeDashboard(
  assets: AssetRow[],
  entries: EntryRow[],
  now: Date = new Date(),
  quotes?: ReadonlyMap<string, CachedQuote>,
  accrual?: AccrualContext | null,
): DashboardData {
  const rows = computeCarteira(assets, entries, quotes, accrual)
  const yyyy = now.getFullYear()
  const mm = String(now.getMonth() + 1).padStart(2, "0")
  const monthStart = `${yyyy}-${mm}-01`
  const yearStart = `${yyyy}-01-01`

  let invested = new Decimal(0)
  let patrimony = new Decimal(0)
  let unpricedCount = 0
  let staleCount = 0
  let accrualIncompleteCount = 0
  const byClassMap = new Map<string, Decimal>()
  for (const r of rows) {
    invested = invested.plus(r.totalCost)
    const basis = r.marketValue ?? r.totalCost
    patrimony = patrimony.plus(basis)
    if (!r.quantity.isZero() && r.marketValue === null) unpricedCount += 1
    if (!r.quantity.isZero() && r.quote && isQuoteStale(r.quote.fetchedAt, now.getTime())) {
      staleCount += 1
    }
    if (!r.quantity.isZero() && r.accrualIncomplete) accrualIncompleteCount += 1
    if (basis.greaterThan(0)) {
      const label = r.asset.asset_class
      byClassMap.set(label, (byClassMap.get(label) ?? new Decimal(0)).plus(basis))
    }
  }

  const byClass = [...byClassMap.entries()]
    .map(([label, value]) => ({ label, value: value.toNumber(), text: value.toString() }))
    .sort((a, b) => b.value - a.value)

  return {
    hasEntries: entries.length > 0,
    invested,
    patrimony,
    unpricedCount,
    staleCount,
    accrualIncompleteCount,
    month: periodTotals(entries, monthStart),
    year: periodTotals(entries, yearStart),
    allTime: periodTotals(entries),
    byClass,
  }
}
