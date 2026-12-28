import { describe, expect, it } from "vitest"
import { detectRecurring, normalizeRecurrenceDescription, type RecurrenceRow } from "./recurrence"

function row(
  postedDate: string,
  amount: string,
  description = "NETFLIX BR",
  accountId = "acc-1",
): RecurrenceRow {
  return { postedDate, amount, description, accountId }
}

describe("normalizeRecurrenceDescription", () => {
  it("trims, lowercases, strips digit tokens and collapses whitespace", () => {
    expect(normalizeRecurrenceDescription("  Netflix   BR 12345 ")).toBe("netflix br")
  })

  it("merges case, spacing and card-number variants", () => {
    const a = normalizeRecurrenceDescription("PIX LOJA X")
    const b = normalizeRecurrenceDescription("pix   loja x 998877")
    expect(a).toBe(b)
  })
})

describe("detectRecurring", () => {
  it("matches same description, same sign, same amount across 3 consecutive months", () => {
    const suggestions = detectRecurring([
      row("2026-01-10", "-55.90"),
      row("2026-02-10", "-55.90"),
      row("2026-03-10", "-55.90"),
    ])
    expect(suggestions).toHaveLength(1)
    expect(suggestions[0]).toMatchObject({
      description: "NETFLIX BR",
      typicalAmount: "-55.9",
      months: 3,
      accountIds: ["acc-1"],
    })
  })

  it("accepts amounts within ±2% of the median (boundary inclusive)", () => {
    const suggestions = detectRecurring([
      row("2026-01-10", "-100"),
      row("2026-02-10", "-100"),
      row("2026-03-10", "-102"),
    ])
    expect(suggestions).toHaveLength(1)
    expect(suggestions[0].typicalAmount).toBe("-100")
  })

  it("rejects a near-miss amount beyond ±2%", () => {
    const suggestions = detectRecurring([
      row("2026-01-10", "-100"),
      row("2026-02-10", "-100"),
      row("2026-03-10", "-103"),
    ])
    expect(suggestions).toHaveLength(0)
  })

  it("rejects a drifting amount below the tolerance", () => {
    const suggestions = detectRecurring([
      row("2026-01-10", "-100"),
      row("2026-02-10", "-100"),
      row("2026-03-10", "-97"),
    ])
    expect(suggestions).toHaveLength(0)
  })

  it("a gap month breaks the streak", () => {
    const suggestions = detectRecurring([
      row("2026-01-10", "-100"),
      row("2026-02-10", "-100"),
      row("2026-04-10", "-100"),
    ])
    expect(suggestions).toHaveLength(0)
  })

  it("reports the longest qualifying run", () => {
    const suggestions = detectRecurring([
      row("2026-01-10", "-100"),
      row("2026-02-10", "-100"),
      row("2026-03-10", "-100"),
      row("2026-05-10", "-100"),
      row("2026-06-10", "-100"),
      row("2026-07-10", "-100"),
      row("2026-08-10", "-100"),
    ])
    expect(suggestions).toHaveLength(1)
    expect(suggestions[0].months).toBe(4)
  })

  it("merges rows from different accounts into one suggestion", () => {
    const suggestions = detectRecurring([
      row("2026-01-10", "-100", "SEGURO VIDA", "acc-a"),
      row("2026-02-10", "-100", "SEGURO VIDA", "acc-b"),
      row("2026-03-10", "-100", "SEGURO VIDA", "acc-a"),
    ])
    expect(suggestions).toHaveLength(1)
    expect(suggestions[0].accountIds).toEqual(["acc-a", "acc-b"])
  })

  it("groups description variants by their normalized form", () => {
    const suggestions = detectRecurring([
      row("2026-01-10", "-45.90", "NETFLIX BR"),
      row("2026-02-10", "-45.90", "netflix br 4411"),
      row("2026-03-10", "-45.90", " NETFLIX   BR "),
    ])
    expect(suggestions).toHaveLength(1)
    expect(suggestions[0].descriptions).toHaveLength(3)
    expect(suggestions[0].key).toBe("-|netflix br")
  })

  it("keeps opposite signs in separate suggestions", () => {
    const suggestions = detectRecurring([
      row("2026-01-10", "1000", "SALARIO"),
      row("2026-02-10", "1000", "SALARIO"),
      row("2026-03-10", "1000", "SALARIO"),
      row("2026-01-15", "-1000", "SALARIO"),
      row("2026-02-15", "-1000", "SALARIO"),
      row("2026-03-15", "-1000", "SALARIO"),
    ])
    expect(suggestions).toHaveLength(2)
    expect(suggestions.map((s) => s.key).sort()).toEqual(["+|salario", "-|salario"])
  })

  it("needs at least 3 months", () => {
    const suggestions = detectRecurring([
      row("2026-01-10", "-100"),
      row("2026-02-10", "-100"),
    ])
    expect(suggestions).toHaveLength(0)
  })

  it("ignores zero amounts", () => {
    const suggestions = detectRecurring([
      row("2026-01-10", "0"),
      row("2026-02-10", "0"),
      row("2026-03-10", "0"),
    ])
    expect(suggestions).toHaveLength(0)
  })

  it("shows the most frequent raw description as display and keeps all variants", () => {
    const suggestions = detectRecurring([
      row("2026-01-10", "-100", "UBER TRIP"),
      row("2026-02-10", "-100", "UBER TRIP"),
      row("2026-03-10", "-100", "uber trip 881"),
    ])
    expect(suggestions[0].description).toBe("UBER TRIP")
    expect(suggestions[0].descriptions).toEqual(["UBER TRIP", "uber trip 881"])
  })

  it("spreads a streak across the turn of a year", () => {
    const suggestions = detectRecurring([
      row("2025-11-10", "-100"),
      row("2025-12-10", "-100"),
      row("2026-01-10", "-100"),
    ])
    expect(suggestions).toHaveLength(1)
    expect(suggestions[0].months).toBe(3)
  })
})
