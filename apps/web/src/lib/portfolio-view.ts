import { computePortfolio, type LedgerEntryInput } from "@wealthtrack/domain"
import Decimal from "decimal.js"

export interface AssetRow {
  id: string
  ticker: string | null
  name: string
  asset_class: string
  currency: string
  price_mode: string
  manual_price: string | null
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
  weight: Decimal | null
}

export function computeCarteira(assets: AssetRow[], entries: EntryRow[]): CarteiraRow[] {
  const { positions } = computePortfolio(entries.map(toDomainInput))

  const rows = assets.map((asset) => {
    const p = positions[asset.id]
    const quantity = p?.quantity ?? new Decimal(0)
    const totalCost = p?.totalCost ?? new Decimal(0)
    const realizedProfit = p?.realizedProfit ?? new Decimal(0)
    const price = asset.manual_price ? new Decimal(asset.manual_price) : null
    const marketValue = quantity.isZero()
      ? new Decimal(0)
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
      weight: null as Decimal | null,
    }
  })

  const totalMarket = rows.reduce((sum, r) => (r.marketValue ? sum.plus(r.marketValue) : sum), new Decimal(0))
  for (const r of rows) {
    r.weight =
      r.marketValue && totalMarket.greaterThan(0)
        ? r.marketValue.div(totalMarket).times(100)
        : null
  }

  return rows
}

export function assetLabel(asset: AssetRow): string {
  return asset.ticker ?? asset.name
}
