import { describe, expect, it } from "vitest"
import { findTransferPairs, isTransferLike, sumIncomeExpense, type PairableRow } from "./pairing"

function row(overrides: Partial<PairableRow> & { id: string }): PairableRow {
  return {
    accountId: "acct-1",
    postedDate: "2026-11-15",
    amount: "-100",
    description: "Compra",
    ...overrides,
  }
}

describe("isTransferLike", () => {
  it("matches pt-BR transfer keywords case-insensitively", () => {
    expect(isTransferLike("Transferência entre contas")).toBe(true)
    expect(isTransferLike("TRANSFERÊNCIA")).toBe(true)
    expect(isTransferLike("PIX Pagamento 123")).toBe(true)
    expect(isTransferLike("pix recebido")).toBe(true)
    expect(isTransferLike("TED recebida")).toBe(true)
    expect(isTransferLike("DOC enviado")).toBe(true)
    expect(isTransferLike("Entre Contas")).toBe(true)
  })

  it("does not match ordinary descriptions", () => {
    expect(isTransferLike("Supermercado")).toBe(false)
    expect(isTransferLike("Documento de identidade")).toBe(false)
    expect(isTransferLike("Pagamento de boleto")).toBe(false)
  })
})

describe("findTransferPairs", () => {
  it("auto-pairs equal amounts within 1 day with a transfer-like description", () => {
    const matches = findTransferPairs([
      row({ id: "a", accountId: "acct-1", amount: "-500", description: "PIX Pagamento", postedDate: "2026-11-15" }),
      row({ id: "b", accountId: "acct-2", amount: "500", description: "Crédito", postedDate: "2026-11-16" }),
    ])
    expect(matches).toHaveLength(1)
    expect(matches[0]).toMatchObject({ rowA: "a", rowB: "b", confidence: "auto", dayDiff: 1 })
  })

  it("downgrades to a suggestion beyond 1 day or without transfer-like text", () => {
    const byDate = findTransferPairs([
      row({ id: "a", amount: "-500", description: "PIX", postedDate: "2026-11-15" }),
      row({ id: "b", accountId: "acct-2", amount: "500", description: "Credito", postedDate: "2026-11-18" }),
    ])
    expect(byDate[0].confidence).toBe("suggest")
    expect(byDate[0].dayDiff).toBe(3)

    const byText = findTransferPairs([
      row({ id: "a", amount: "-500", description: "Supermercado", postedDate: "2026-11-15" }),
      row({ id: "b", accountId: "acct-2", amount: "500", description: "Estorno", postedDate: "2026-11-15" }),
    ])
    expect(byText[0].confidence).toBe("suggest")
  })

  it("rejects same account, same sign, zero, unequal amount and >3 day gaps", () => {
    expect(
      findTransferPairs([
        row({ id: "a", amount: "-100" }),
        row({ id: "b", amount: "100" }),
      ]),
    ).toHaveLength(0)

    expect(
      findTransferPairs([
        row({ id: "a", amount: "-100" }),
        row({ id: "b", accountId: "acct-2", amount: "-100" }),
      ]),
    ).toHaveLength(0)

    expect(
      findTransferPairs([
        row({ id: "a", amount: "0" }),
        row({ id: "b", accountId: "acct-2", amount: "0" }),
      ]),
    ).toHaveLength(0)

    expect(
      findTransferPairs([
        row({ id: "a", amount: "-100" }),
        row({ id: "b", accountId: "acct-2", amount: "99.99" }),
      ]),
    ).toHaveLength(0)

    expect(
      findTransferPairs([
        row({ id: "a", amount: "-100", postedDate: "2026-11-10" }),
        row({ id: "b", accountId: "acct-2", amount: "100", postedDate: "2026-11-14" }),
      ]),
    ).toHaveLength(0)
  })

  it("never re-pairs rows that already carry a transfer pair (idempotent)", () => {
    const matches = findTransferPairs([
      row({ id: "a", amount: "-100", transferPairId: "pair-9" }),
      row({ id: "b", accountId: "acct-2", amount: "100", transferPairId: null }),
      row({ id: "c", accountId: "acct-3", amount: "100" }),
      row({ id: "d", accountId: "acct-4", amount: "-100" }),
    ])
    // "a" is paired, so it is not a candidate: "b" wins over "c" for "d".
    expect(matches).toHaveLength(1)
    expect(matches[0]).toMatchObject({ rowA: "b", rowB: "d" })
    expect(matches[0].rowA).not.toBe("a")

    const rerun = findTransferPairs([
      row({ id: "a", amount: "-100", transferPairId: "pair-9" }),
      row({ id: "b", accountId: "acct-2", amount: "100" }),
    ])
    expect(rerun).toHaveLength(0)
  })

  it("uses each row at most once, preferring auto over suggest", () => {
    const matches = findTransferPairs([
      row({ id: "out", amount: "-200", description: "PIX", postedDate: "2026-11-15" }),
      row({ id: "in-old", accountId: "acct-2", amount: "200", description: "Credito", postedDate: "2026-11-18" }),
      row({ id: "in-new", accountId: "acct-3", amount: "200", description: "PIX Recebido", postedDate: "2026-11-15" }),
    ])
    expect(matches).toHaveLength(1)
    expect(matches[0].confidence).toBe("auto")
    expect(matches[0]).toMatchObject({ rowA: "in-new", rowB: "out" })
  })

  it("is deterministic when candidates tie", () => {
    const rows = [
      row({ id: "b", accountId: "acct-2", amount: "100", postedDate: "2026-11-16" }),
      row({ id: "a", amount: "-100", postedDate: "2026-11-15" }),
      row({ id: "c", accountId: "acct-3", amount: "-100", postedDate: "2026-11-15" }),
      row({ id: "d", accountId: "acct-4", amount: "100", postedDate: "2026-11-16" }),
    ]
    const first = findTransferPairs(rows)
    const second = findTransferPairs([...rows].reverse())
    expect(first).toEqual(second)
    expect(first).toHaveLength(2)
  })
})

describe("sumIncomeExpense", () => {
  it("shows zero net effect for a paired ±1000 transfer", () => {
    const { income, expense } = sumIncomeExpense([
      { amount: "1000", transferPairId: "pair-1" },
      { amount: "-1000", transferPairId: "pair-1" },
    ])
    expect(income.toString()).toBe("0")
    expect(expense.toString()).toBe("0")
  })

  it("classifies unpaired rows by sign and ignores zeros", () => {
    const { income, expense } = sumIncomeExpense([
      { amount: "250.50", transferPairId: null },
      { amount: "-80", transferPairId: null },
      { amount: "0", transferPairId: null },
      { amount: "-1000", transferPairId: "pair-1" },
      { amount: "1000", transferPairId: "pair-1" },
    ])
    expect(income.toString()).toBe("250.5")
    expect(expense.toString()).toBe("80")
  })
})
