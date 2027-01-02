import { describe, expect, test } from "vitest"
import type { B3MappedRow } from "@wealthtrack/imports"
import { assetCandidates, b3RowKey, planB3Import } from "./b3-flow"

function mapped(
  partial: Partial<B3MappedRow["row"]> & { movement: string; type?: B3MappedRow["type"] },
): B3MappedRow {
  const { type = "dividend", ...rowPartial } = partial
  return {
    type,
    row: {
      occurredOn: "2026-01-15",
      product: "TAEE11 - TAESA UNT N2",
      ticker: "TAEE11",
      institution: "NU INVESTIMENTOS S.A. - CTVM",
      side: "credit",
      quantity: "50",
      unitPrice: "1.21",
      netAmount: "60.5",
      ...rowPartial,
    },
  }
}

const existingRow = (partial: Partial<Parameters<typeof b3RowKey>[0]> = {}) => ({
  occurredOn: "2026-01-15",
  ticker: "TAEE11",
  type: "dividend",
  quantity: "50",
  unitPrice: "1.21",
  netAmount: "60.5",
  ...partial,
})

describe("b3RowKey", () => {
  test("identifies a row by date, ticker, type and amounts", () => {
    const a = b3RowKey(existingRow(), "dividend")
    const b = b3RowKey(existingRow({ occurredOn: "2026-01-16" }), "dividend")
    expect(a).not.toBe(b)
    expect(b3RowKey(existingRow(), "dividend")).toBe(a)
  })

  test("Decimal-normalizes amounts so DB numeric text matches", () => {
    expect(b3RowKey(existingRow({ unitPrice: "1.210" }), "dividend")).toBe(
      b3RowKey(existingRow({ unitPrice: "1.21" }), "dividend"),
    )
  })
})

describe("planB3Import", () => {
  test("new rows insert; rows already in the ledger skip as duplicates", () => {
    const mappedRows = [
      mapped({ movement: "Dividendo" }),
      mapped({ movement: "Dividendo", occurredOn: "2026-02-15" }),
    ]
    const plan = planB3Import(mappedRows, [b3RowKey(existingRow(), "dividend")])
    expect(plan.toInsert).toHaveLength(1)
    expect(plan.toInsert[0]!.row.occurredOn).toBe("2026-02-15")
    expect(plan.skippedDuplicates).toBe(1)
  })

  test("identical rows inside one file each consume one existing match", () => {
    const dup = mapped({ movement: "Dividendo" })
    const plan = planB3Import([dup, { ...dup }, { ...dup }], [
      b3RowKey(existingRow(), "dividend"),
    ])
    expect(plan.toInsert).toHaveLength(2)
    expect(plan.skippedDuplicates).toBe(1)
  })

  test("re-importing the same rows with an empty ledger inserts everything", () => {
    const plan = planB3Import([mapped({ movement: "Dividendo" })], [])
    expect(plan.toInsert).toHaveLength(1)
    expect(plan.skippedDuplicates).toBe(0)
  })
})

describe("assetCandidates", () => {
  test("tickers already in the ledger create no candidate", () => {
    const rows = [
      mapped({ movement: "Dividendo" }),
      mapped({
        movement: "Compra",
        type: "buy",
        ticker: "PETR4",
        product: "PETR4 - PETROBRAS PN",
        quantity: "100",
        unitPrice: "30.5",
        netAmount: "3050",
      }),
    ]
    const candidates = assetCandidates(rows, new Map([["PETR4", "asset-1"]]))
    expect(candidates).toHaveLength(1)
    expect(candidates[0]!.ticker).toBe("TAEE11")
    expect(candidates[0]!.name).toBe("TAESA UNT N2")
  })

  test("same missing ticker once, product without separator keeps full name", () => {
    const rows = [
      mapped({ movement: "Compra", type: "buy", ticker: "XPML11", product: "XPML11 - XP MALLS FII" }),
      mapped({ movement: "Compra", type: "buy", ticker: "XPML11", product: "XPML11 - XP MALLS FII" }),
      mapped({ movement: "Compra", type: "buy", ticker: null, product: "CDB SEM SEPARADOR" }),
    ]
    const candidates = assetCandidates(rows, new Map())
    expect(candidates).toHaveLength(2)
    expect(candidates[0]).toEqual({
      ticker: "XPML11",
      name: "XP MALLS FII",
      institution: "NU INVESTIMENTOS S.A. - CTVM",
    })
    expect(candidates[1]).toEqual({
      ticker: null,
      name: "CDB SEM SEPARADOR",
      institution: "NU INVESTIMENTOS S.A. - CTVM",
    })
  })

  test("keeps the first non-null institution and backfills a later one", () => {
    const rows = [
      mapped({ movement: "Compra", type: "buy", institution: null }),
      mapped({ movement: "Compra", type: "buy", institution: "CLEAR S.A." }),
      mapped({
        movement: "Compra",
        type: "buy",
        ticker: "PETR4",
        product: "PETR4 - PETROBRAS PN",
        institution: "OUTRA CORRETORA",
      }),
    ]
    const candidates = assetCandidates(rows, new Map())
    expect(candidates[0]!.institution).toBe("CLEAR S.A.")
    expect(candidates[1]!.institution).toBe("OUTRA CORRETORA")
  })
})
