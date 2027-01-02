import Decimal from "decimal.js"
import { describe, expect, it } from "vitest"
import { formatBRL } from "@/lib/asset-schema"
import { buildHero, sumIncome90d, type HeroInput } from "@/lib/hero-copy"
import type { EntryRow } from "@/lib/portfolio-view"

const entry = (partial: Partial<EntryRow> = {}): EntryRow => ({
  id: "e1",
  asset_id: "a1",
  entry_type: "dividend",
  quantity: "0",
  unit_price: "0",
  fees: "0",
  factor: null,
  net_amount: "10",
  occurred_on: "2026-12-01",
  transfer_pair_id: null,
  ...partial,
})

const base = (partial: Partial<HeroInput> = {}): HeroInput => ({
  patrimony: new Decimal("1000"),
  monthNet: new Decimal("19.20"),
  dividends90d: new Decimal("89"),
  asOf: "2027-01-02",
  hidden: false,
  ...partial,
})

describe("buildHero", () => {
  it("says subiu with pt-BR currency and percent on a positive month", () => {
    const copy = buildHero(base())
    expect(copy.monthVerb).toBe("subiu")
    expect(copy.monthValue).toBe(formatBRL("19.20"))
    expect(copy.monthPct).toBe("1,92%")
    expect(copy.monthTone).toBe("positive")
  })

  it("says reduziu with the absolute value on a negative month", () => {
    const copy = buildHero(base({ monthNet: new Decimal("-10") }))
    expect(copy.monthVerb).toBe("reduziu")
    expect(copy.monthValue).toBe(formatBRL("10"))
    expect(copy.monthTone).toBe("negative")
  })

  it("says ficou estável on a zero month", () => {
    const copy = buildHero(base({ monthNet: new Decimal("0") }))
    expect(copy.monthVerb).toBe("ficou estável")
    expect(copy.monthTone).toBe("neutral")
  })

  it("drops the percent when there is no patrimony base", () => {
    const copy = buildHero(base({ patrimony: new Decimal("0") }))
    expect(copy.monthPct).toBeNull()
  })

  it("formats the as-of date as dd/mm/yyyy", () => {
    expect(buildHero(base()).asOf).toBe("02/01/2027")
  })

  it("masks every money value when hidden", () => {
    const copy = buildHero(base({ hidden: true }))
    expect(copy.patrimony).toBe("••••")
    expect(copy.monthValue).toBe("••••")
    expect(copy.monthPct).toBe("••••")
    expect(copy.proventos).toBe("••••")
    expect(copy.asOf).toBe("02/01/2027")
  })

  it("hides the proventos line when nothing was received", () => {
    expect(buildHero(base({ dividends90d: new Decimal("0") })).proventosVisible).toBe(false)
    expect(buildHero(base()).proventosVisible).toBe(true)
  })
})

describe("sumIncome90d", () => {
  const today = new Date("2027-01-02T12:00:00Z")

  it("sums dividend, JCP and FII income inside the 90-day window", () => {
    const total = sumIncome90d(
      [
        entry({ entry_type: "dividend", net_amount: "50", occurred_on: "2026-12-01" }),
        entry({ entry_type: "jcp", net_amount: "20.5", occurred_on: "2026-11-15" }),
        entry({ entry_type: "fii_income", net_amount: "18.5", occurred_on: "2026-10-04" }),
      ],
      today,
    )
    expect(total.toString()).toBe("89")
  })

  it("excludes non-income entry types and rows older than the window", () => {
    const total = sumIncome90d(
      [
        entry({ entry_type: "buy", net_amount: "500", occurred_on: "2026-12-01" }),
        entry({ entry_type: "dividend", net_amount: "99", occurred_on: "2026-10-03" }),
        entry({ entry_type: "dividend", net_amount: "7", occurred_on: "2027-01-03" }),
      ],
      today,
    )
    expect(total.toString()).toBe("0")
  })
})
