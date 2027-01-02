import { describe, expect, it } from "vitest"
import {
  computeDashboard,
  periodTotals,
  type AssetRow,
  type EntryRow,
} from "./portfolio-view"

function asset(overrides: Partial<AssetRow>): AssetRow {
  return {
    id: "a1",
    ticker: "PETR4",
    name: "Petrobras",
    asset_class: "stock_br",
    institution: null,
    currency: "BRL",
    price_mode: "manual",
    manual_price: "40.00",
    coingecko_id: null,
    indexer: null,
    rate: null,
    maturity: null,
    ...overrides,
  }
}

function entry(overrides: Partial<EntryRow>): EntryRow {
  return {
    id: "e1",
    asset_id: "a1",
    entry_type: "buy",
    quantity: "0",
    unit_price: "0",
    fees: "0",
    factor: null,
    net_amount: "0",
    occurred_on: "2026-01-10",
    transfer_pair_id: null,
    ...overrides,
  }
}

// Buy 10 @ 30 + 5 fee (cost 305, avg 30.50); sell 4 @ 35 - 2 fee on Jun 1
// (proceeds 138, cost removed 122, realized 16, remaining cost 183);
// dividend 20 in Feb; standalone fee 10 in Jun; unpriced buy 5 @ 100 in Mar.
const entries: EntryRow[] = [
  entry({ id: "buy1", quantity: "10", unit_price: "30.00", fees: "5.00" }),
  entry({
    id: "div1",
    entry_type: "dividend",
    net_amount: "20.00",
    occurred_on: "2026-02-05",
  }),
  entry({
    id: "buy2",
    asset_id: "a2",
    quantity: "5",
    unit_price: "100.00",
    occurred_on: "2026-03-01",
  }),
  entry({
    id: "sell1",
    entry_type: "sell",
    quantity: "4",
    unit_price: "35.00",
    fees: "2.00",
    occurred_on: "2026-06-01",
  }),
  entry({
    id: "fee1",
    entry_type: "fee",
    net_amount: "10.00",
    occurred_on: "2026-06-10",
  }),
]

const assets: AssetRow[] = [
  asset({}),
  asset({
    id: "a2",
    ticker: "IVVB11",
    name: "iShares S&P 500",
    asset_class: "etf",
    manual_price: null,
  }),
]

describe("periodTotals", () => {
  it("computes the month window inclusive of its first day, with no fee double-count", () => {
    const month = periodTotals(entries, "2026-06-01")
    expect(month.realized.toString()).toBe("16")
    expect(month.income.toString()).toBe("0")
    // Only the standalone fee entry; buy/sell fees already sit in cost/proceeds.
    expect(month.fees.toString()).toBe("10")
    expect(month.net.toString()).toBe("6")
  })

  it("computes a closed window", () => {
    const feb = periodTotals(entries, "2026-02-01", "2026-02-28")
    expect(feb.realized.toString()).toBe("0")
    expect(feb.income.toString()).toBe("20")
    expect(feb.fees.toString()).toBe("0")
    expect(feb.net.toString()).toBe("20")
  })

  it("computes all time when no window is given", () => {
    const all = periodTotals(entries)
    expect(all.realized.toString()).toBe("16")
    expect(all.income.toString()).toBe("20")
    expect(all.fees.toString()).toBe("10")
    expect(all.net.toString()).toBe("26")
  })

  it("returns zeros for no entries", () => {
    const empty = periodTotals([], "2026-06-01")
    expect(empty.net.toString()).toBe("0")
    expect(empty.realized.toString()).toBe("0")
  })

  it("does not throw when a transfer pair straddles the month boundary", () => {
    const withPair = [
      ...entries,
      entry({
        id: "t-out",
        entry_type: "transfer",
        transfer_pair_id: "pair-1",
        occurred_on: "2026-01-30",
      }),
      entry({
        id: "t-in",
        entry_type: "transfer",
        transfer_pair_id: "pair-1",
        occurred_on: "2026-02-02",
      }),
    ]
    const feb = periodTotals(withPair, "2026-02-01")
    // Same as all-time here (data ends in June); transfers add nothing.
    expect(feb.net.toString()).toBe("26")
    expect(feb.income.toString()).toBe("20")
    expect(feb.fees.toString()).toBe("10")
    // The "before" cutoff sees only one side of the pair — must not throw.
    const janBefore = periodTotals(withPair, "2026-02-01", "2026-01-31")
    expect(janBefore.net.toString()).toBe("0")
  })
})

describe("computeDashboard", () => {
  const dashboard = computeDashboard(assets, entries, new Date(2026, 5, 15))

  it("flags entries and sums invested from remaining cost", () => {
    expect(dashboard.hasEntries).toBe(true)
    // 183 (PETR4 after sale) + 500 (IVVB11)
    expect(dashboard.invested.toString()).toBe("683")
  })

  it("values priced assets at market and unpriced ones at cost, flagged", () => {
    // 6 x 40.00 market + 500 cost fallback
    expect(dashboard.patrimony.toString()).toBe("740")
    expect(dashboard.unpricedCount).toBe(1)
  })

  it("groups composition by class from the same basis, descending", () => {
    expect(dashboard.byClass).toEqual([
      { label: "etf", value: 500, text: "500" },
      { label: "stock_br", value: 240, text: "240" },
    ])
  })

  it("derives month, year and all-time results for the injected now", () => {
    expect(dashboard.month.net.toString()).toBe("6")
    expect(dashboard.year.net.toString()).toBe("26")
    expect(dashboard.allTime.net.toString()).toBe("26")
  })

  it("reports the empty state with no entries", () => {
    const empty = computeDashboard([], [], new Date(2026, 5, 15))
    expect(empty.hasEntries).toBe(false)
    expect(empty.invested.toString()).toBe("0")
    expect(empty.patrimony.toString()).toBe("0")
    expect(empty.byClass).toEqual([])
  })
})

describe("market quotes", () => {
  const buy = entry({ id: "b1", quantity: "10", unit_price: "30.00", fees: "0" })
  const quote = (fetchedAt: string) => ({
    symbol: "PETR4",
    price: "40.00",
    fetchedAt,
    source: "brapi",
  })

  it("prices market-mode assets from the quote cache", () => {
    const market = asset({ price_mode: "market", manual_price: null })
    const quotes = new Map([["PETR4", quote("2026-06-15T10:00:00.000Z")]])
    const dash = computeDashboard([market], [buy], new Date(2026, 5, 15, 12), quotes)
    expect(dash.patrimony.toString()).toBe("400")
    expect(dash.unpricedCount).toBe(0)
    expect(dash.staleCount).toBe(0)
  })

  it("counts quotes older than 12h as stale but still priced", () => {
    const market = asset({ price_mode: "market", manual_price: null })
    const quotes = new Map([["PETR4", quote("2026-06-12T10:00:00.000Z")]])
    const dash = computeDashboard([market], [buy], new Date(2026, 5, 15, 12), quotes)
    expect(dash.patrimony.toString()).toBe("400")
    expect(dash.staleCount).toBe(1)
  })

  it("manual-mode assets ignore the quote cache", () => {
    const manual = asset({ price_mode: "manual", manual_price: "35.00" })
    const quotes = new Map([["PETR4", quote("2026-06-15T10:00:00.000Z")]])
    const dash = computeDashboard([manual], [buy], new Date(2026, 5, 15, 12), quotes)
    expect(dash.patrimony.toString()).toBe("350")
    expect(dash.staleCount).toBe(0)
  })
})

describe("calculated fixed income", () => {
  const fixedAsset = asset({
    id: "fx1",
    ticker: "TESOURO",
    asset_class: "fixed_income",
    price_mode: "calculated",
    manual_price: null,
    indexer: "fixed",
    rate: "10",
  })
  const buyFx = entry({
    id: "fxb1",
    asset_id: "fx1",
    entry_type: "buy",
    quantity: "1",
    unit_price: "1000",
    occurred_on: "2025-01-01",
  })

  it("values at the accrued amount when the series is complete", () => {
    const accrual = { seriesByCode: new Map(), asOf: "2026-01-01" }
    const dash = computeDashboard([fixedAsset], [buyFx], new Date(2026, 0, 1), undefined, accrual)
    expect(dash.patrimony.toString()).toBe("1100")
    expect(dash.accrualIncompleteCount).toBe(0)
  })

  it("falls back to cost with the incomplete flag when the series has gaps", () => {
    const cdiAsset = asset({
      id: "fx2",
      ticker: "CDB",
      asset_class: "fixed_income",
      price_mode: "calculated",
      manual_price: null,
      indexer: "cdi",
      rate: "100",
    })
    const buyCdi = entry({
      id: "fxb2",
      asset_id: "fx2",
      entry_type: "buy",
      quantity: "1",
      unit_price: "100",
      occurred_on: "2026-01-01",
    })
    const accrual = { seriesByCode: new Map(), asOf: "2026-01-05" }
    const dash = computeDashboard([cdiAsset], [buyCdi], new Date(2026, 0, 5), undefined, accrual)
    expect(dash.patrimony.toString()).toBe("100")
    expect(dash.accrualIncompleteCount).toBe(1)
  })
})
