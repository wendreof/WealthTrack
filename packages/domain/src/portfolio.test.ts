import Decimal from "decimal.js"
import { describe, expect, test } from "vitest"
import { computePortfolio, type LedgerEntryInput } from "./portfolio"

let seq = 0
function entry(partial: Partial<LedgerEntryInput> & Pick<LedgerEntryInput, "type">): LedgerEntryInput {
  seq += 1
  return {
    id: `e${seq}`,
    assetId: "PETR4",
    occurredOn: "2026-01-01",
    quantity: "0",
    unitPrice: "0",
    fees: "0",
    ...partial,
  }
}

describe("average price", () => {
  test("simple buy", () => {
    const r = computePortfolio([entry({ type: "buy", quantity: "10", unitPrice: "10" })])
    const p = r.positions.PETR4!
    expect(p.quantity.toString()).toBe("10")
    expect(p.averagePrice.toString()).toBe("10")
    expect(p.totalCost.toString()).toBe("100")
  })

  test("multiple buys weigh the average", () => {
    const r = computePortfolio([
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "buy", quantity: "10", unitPrice: "20", occurredOn: "2026-01-02" }),
    ])
    const p = r.positions.PETR4!
    expect(p.quantity.toString()).toBe("20")
    expect(p.averagePrice.toString()).toBe("15")
    expect(p.totalCost.toString()).toBe("300")
  })

  test("buy fees increase the cost basis", () => {
    const r = computePortfolio([entry({ type: "buy", quantity: "10", unitPrice: "10", fees: "5" })])
    const p = r.positions.PETR4!
    expect(p.totalCost.toString()).toBe("105")
    expect(p.averagePrice.toString()).toBe("10.5")
  })

  test("partial sell keeps the average price and books realized profit", () => {
    const r = computePortfolio([
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "sell", quantity: "4", unitPrice: "15", occurredOn: "2026-01-02" }),
    ])
    const p = r.positions.PETR4!
    expect(p.quantity.toString()).toBe("6")
    expect(p.averagePrice.toString()).toBe("10")
    expect(p.totalCost.toString()).toBe("60")
    expect(p.realizedProfit.toString()).toBe("20")
    expect(r.realizedProfit.toString()).toBe("20")
  })

  test("sell with fees reduces the proceeds", () => {
    const r = computePortfolio([
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "sell", quantity: "5", unitPrice: "12", fees: "2", occurredOn: "2026-01-02" }),
    ])
    expect(r.positions.PETR4!.realizedProfit.toString()).toBe("8")
  })

  test("full sell zeroes the position without dividing by zero", () => {
    const r = computePortfolio([
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "sell", quantity: "10", unitPrice: "12", occurredOn: "2026-01-02" }),
    ])
    const p = r.positions.PETR4!
    expect(p.quantity.toString()).toBe("0")
    expect(p.averagePrice.toString()).toBe("0")
    expect(p.totalCost.toString()).toBe("0")
    expect(p.realizedProfit.toString()).toBe("20")
  })

  test("sell after bonus uses the diluted average price", () => {
    const r = computePortfolio([
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "bonus", quantity: "10", occurredOn: "2026-01-02" }),
      entry({ type: "sell", quantity: "5", unitPrice: "8", occurredOn: "2026-01-03" }),
    ])
    const p = r.positions.PETR4!
    expect(p.quantity.toString()).toBe("15")
    expect(p.averagePrice.toString()).toBe("5")
    expect(p.realizedProfit.toString()).toBe("15")
  })

  test("split before sell adjusts quantity and price by the same factor", () => {
    const r = computePortfolio([
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "split", factor: "2", occurredOn: "2026-01-02" }),
      entry({ type: "sell", quantity: "20", unitPrice: "6", occurredOn: "2026-01-03" }),
    ])
    const p = r.positions.PETR4!
    expect(p.quantity.toString()).toBe("0")
    expect(p.realizedProfit.toString()).toBe("20")
  })

  test("reverse split divides quantity and multiplies the average price", () => {
    const r = computePortfolio([
      entry({ type: "buy", quantity: "100", unitPrice: "1", occurredOn: "2026-01-01" }),
      entry({ type: "reverse_split", factor: "0.1", occurredOn: "2026-01-02" }),
    ])
    const p = r.positions.PETR4!
    expect(p.quantity.toString()).toBe("10")
    expect(p.averagePrice.toString()).toBe("10")
  })

  test("entries are processed in date order, not input order", () => {
    const r = computePortfolio([
      entry({ type: "sell", quantity: "5", unitPrice: "12", occurredOn: "2026-01-05" }),
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
    ])
    const p = r.positions.PETR4!
    expect(p.quantity.toString()).toBe("5")
    expect(p.realizedProfit.toString()).toBe("10")
  })
})

describe("income", () => {
  test("dividend is income and does not change quantity or average price", () => {
    const r = computePortfolio([
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "dividend", netAmount: "25", occurredOn: "2026-01-02" }),
    ])
    const p = r.positions.PETR4!
    expect(p.quantity.toString()).toBe("10")
    expect(p.averagePrice.toString()).toBe("10")
    expect(r.totalIncome.toString()).toBe("25")
  })

  test("standalone fee is an expense and does not touch the position", () => {
    const r = computePortfolio([
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "fee", fees: "3", occurredOn: "2026-01-02" }),
    ])
    expect(r.positions.PETR4!.quantity.toString()).toBe("10")
    expect(r.totalFees.toString()).toBe("3")
  })
})

describe("transfers", () => {
  test("a paired transfer does not double count position, income or fees", () => {
    const r = computePortfolio([
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "transfer", quantity: "10", transferPairId: "pair-1", occurredOn: "2026-01-02" }),
      entry({ type: "transfer", quantity: "10", transferPairId: "pair-1", occurredOn: "2026-01-02" }),
    ])
    const p = r.positions.PETR4!
    expect(p.quantity.toString()).toBe("10")
    expect(r.totalIncome.toString()).toBe("0")
    expect(r.totalFees.toString()).toBe("0")
  })

  test("an unpaired transfer is rejected", () => {
    expect(() =>
      computePortfolio([
        entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
        entry({ type: "transfer", transferPairId: "pair-1", occurredOn: "2026-01-02" }),
      ]),
    ).toThrow(/transfer/)
  })

  test("windowed views tolerate a partially visible pair, strict runs still reject orphans", () => {
    const first = entry({ type: "transfer", transferPairId: "pair-1", occurredOn: "2026-01-30" })
    const second = entry({ type: "transfer", transferPairId: "pair-1", occurredOn: "2026-02-02" })
    // Cross-month window (only one side visible) must not throw…
    const windowed = computePortfolio([first], { requireCompleteTransferPairs: false })
    expect(windowed.totalIncome.toString()).toBe("0")
    expect(windowed.totalFees.toString()).toBe("0")
    // …while the strict default and the full pair behave as before.
    expect(() => computePortfolio([first])).toThrow(/transfer/)
    expect(() => computePortfolio([first, second])).not.toThrow()
  })
})

describe("validation", () => {
  test("selling more than held is rejected", () => {
    expect(() =>
      computePortfolio([
        entry({ type: "buy", quantity: "5", unitPrice: "10", occurredOn: "2026-01-01" }),
        entry({ type: "sell", quantity: "10", unitPrice: "10", occurredOn: "2026-01-02" }),
      ]),
    ).toThrow(/sell/)
  })

  test("negative quantity is rejected", () => {
    expect(() => computePortfolio([entry({ type: "buy", quantity: "-1", unitPrice: "10" })])).toThrow()
  })

  test("fractional quantities stay exact (no float drift)", () => {
    const r = computePortfolio([
      entry({ type: "buy", quantity: "0.1", unitPrice: "0.1" }),
      entry({ type: "buy", quantity: "0.2", unitPrice: "0.1" }),
    ])
    expect(r.positions.PETR4!.totalCost.toString()).toBe("0.03")
    expect(new Decimal("0.1").plus("0.2").toString()).toBe("0.3")
  })
})

describe("application and redemption (B3 fixed income)", () => {
  test("application behaves like buy: cost basis includes fees", () => {
    const r = computePortfolio([
      entry({ type: "application", quantity: "10", unitPrice: "10", fees: "2" }),
    ])
    const p = r.positions.PETR4!
    expect(p.quantity.toString()).toBe("10")
    expect(p.totalCost.toString()).toBe("102")
    expect(p.averagePrice.toString()).toBe("10.2")
  })

  test("redemption behaves like sell: pro-rata cost removal and realized profit", () => {
    const r = computePortfolio([
      entry({ type: "application", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "redemption", quantity: "4", unitPrice: "15", occurredOn: "2026-01-02" }),
    ])
    const p = r.positions.PETR4!
    expect(p.quantity.toString()).toBe("6")
    expect(p.averagePrice.toString()).toBe("10")
    expect(p.totalCost.toString()).toBe("60")
    expect(p.realizedProfit.toString()).toBe("20")
  })

  test("redemption of more than held throws like sell", () => {
    expect(() =>
      computePortfolio([entry({ type: "redemption", quantity: "1", unitPrice: "10" })]),
    ).toThrow()
  })
})
