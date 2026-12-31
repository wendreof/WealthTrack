import { describe, expect, test } from "vitest"
import { accruedValue } from "./accrual"
import type { LedgerEntryInput } from "./portfolio"

let seq = 0
function entry(partial: Partial<LedgerEntryInput> & Pick<LedgerEntryInput, "type">): LedgerEntryInput {
  seq += 1
  return {
    id: `e${seq}`,
    assetId: "TESOURO",
    occurredOn: "2026-01-01",
    quantity: "0",
    unitPrice: "0",
    fees: "0",
    ...partial,
  }
}

const buy = (quantity: string, unitPrice: string, occurredOn: string, fees = "0") =>
  entry({ type: "buy", quantity, unitPrice, fees, occurredOn })

describe("fixed-income accrual", () => {
  test("fixed rate compounds annually over elapsed days", () => {
    const r = accruedValue(
      [buy("1", "1000", "2025-01-01")],
      { indexer: "fixed", rate: "10" },
      { cdi: [], ipca: [] },
      "2026-01-01",
    )
    expect(r.value.toString()).toBe("1100")
    expect(r.costBasis.toString()).toBe("1000")
    expect(r.complete).toBe(true)
    expect(r.matured).toBe(false)
  })

  test("tranches accrue from their own purchase dates", () => {
    const r = accruedValue(
      [buy("1", "100", "2025-01-01"), buy("1", "100", "2026-01-01")],
      { indexer: "fixed", rate: "10" },
      { cdi: [], ipca: [] },
      "2027-01-01",
    )
    // 100 x 1.1^2 + 100 x 1.1
    expect(r.value.toString()).toBe("231")
    expect(r.costBasis.toString()).toBe("200")
  })

  test("sells remove principal pro-rata across tranches", () => {
    const r = accruedValue(
      [
        buy("10", "100", "2025-01-01"),
        entry({ type: "sell", quantity: "5", unitPrice: "100", occurredOn: "2026-01-01" }),
      ],
      { indexer: "fixed", rate: "10" },
      { cdi: [], ipca: [] },
      "2027-01-01",
    )
    expect(r.costBasis.toString()).toBe("500")
    expect(r.value.toString()).toBe("605")
  })

  test("CDI indexer accrues the daily series scaled by the contracted percent", () => {
    const series = {
      cdi: [
        { day: "2026-01-02", value: "0.05" },
        { day: "2026-01-05", value: "0.05" },
      ],
      ipca: [],
    }
    const full = accruedValue(
      [buy("1", "100", "2026-01-01")],
      { indexer: "cdi", rate: "100" },
      series,
      "2026-01-05",
    )
    expect(full.value.toString()).toBe("100.100025")
    expect(full.complete).toBe(true)

    const ninety = accruedValue(
      [buy("1", "100", "2026-01-01")],
      { indexer: "cdi", rate: "90" },
      series,
      "2026-01-05",
    )
    expect(ninety.value.toString()).toBe("100.09002025")
  })

  test("a long gap in the CDI series marks the accrual incomplete", () => {
    const r = accruedValue(
      [buy("1", "100", "2026-01-01")],
      { indexer: "cdi", rate: "100" },
      {
        cdi: [
          { day: "2026-01-02", value: "0.05" },
          { day: "2026-01-20", value: "0.05" },
        ],
        ipca: [],
      },
      "2026-01-20",
    )
    expect(r.complete).toBe(false)
    expect(r.value.toString()).toBe("100.100025")
  })

  test("IPCA indexer compounds reference months after the purchase month plus spread", () => {
    const r = accruedValue(
      [buy("1", "100", "2026-01-15")],
      { indexer: "ipca", rate: "0" },
      {
        cdi: [],
        ipca: [
          { day: "2026-02-01", value: "0.50" },
          { day: "2026-03-01", value: "0.25" },
        ],
      },
      "2026-03-31",
    )
    expect(r.value.toString()).toBe("100.75125")
    expect(r.complete).toBe(true)
  })

  test("selic indexer is unsupported in the MVP: cost value, incomplete", () => {
    const r = accruedValue(
      [buy("1", "100", "2026-01-01")],
      { indexer: "selic", rate: "10" },
      { cdi: [], ipca: [] },
      "2026-07-01",
    )
    expect(r.value.toString()).toBe("100")
    expect(r.complete).toBe(false)
  })

  test("flags maturity once asOf passes it", () => {
    const r = accruedValue(
      [buy("1", "100", "2026-01-01")],
      { indexer: "fixed", rate: "10", maturity: "2026-06-01" },
      { cdi: [], ipca: [] },
      "2026-07-01",
    )
    expect(r.matured).toBe(true)
  })

  test("no buys means zero value and zero basis", () => {
    const r = accruedValue([], { indexer: "fixed", rate: "10" }, { cdi: [], ipca: [] }, "2026-07-01")
    expect(r.value.toString()).toBe("0")
    expect(r.costBasis.toString()).toBe("0")
    expect(r.complete).toBe(true)
  })
})

test("application accrues as its own tranche; full redemption zeroes the balance", () => {
  const r = accruedValue(
    [
      entry({ type: "application", quantity: "1", unitPrice: "1000", occurredOn: "2025-01-01" }),
      entry({ type: "redemption", quantity: "1", unitPrice: "1100", occurredOn: "2026-01-01" }),
    ],
    { indexer: "fixed", rate: "10" },
    { cdi: [], ipca: [] },
    "2027-01-01",
  )
  expect(r.costBasis.toString()).toBe("0")
  expect(r.value.toString()).toBe("0")
})

test("partial redemption keeps the remaining tranche accruing", () => {
  const r = accruedValue(
    [
      entry({ type: "application", quantity: "2", unitPrice: "100", occurredOn: "2025-01-01" }),
      entry({ type: "redemption", quantity: "1", unitPrice: "100", occurredOn: "2026-01-01" }),
    ],
    { indexer: "fixed", rate: "10" },
    { cdi: [], ipca: [] },
    "2027-01-01",
  )
  expect(r.costBasis.toString()).toBe("100")
  expect(r.value.toString()).toBe("121")
})
