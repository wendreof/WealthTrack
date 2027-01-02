import { describe, expect, it } from "vitest"
import { ASSET_CLASS_LABELS } from "@/lib/asset-schema"
import { buildClassGroups } from "@/lib/class-groups"

const row = (basis: number, partial: { asset_class?: string; ticker?: string | null; name?: string } = {}) => ({
  asset: {
    ticker: "PETR4",
    name: "Petrobras",
    asset_class: "stock_br",
    institution: null,
    ...partial,
  },
  basis,
})

describe("buildClassGroups", () => {
  it("groups holdings by class with count, share and pt-BR labels", () => {
    const groups = buildClassGroups([
      row(600, { asset_class: "fixed_income", ticker: null, name: "CDB X" }),
      row(300, { asset_class: "fixed_income", ticker: "CDB11", name: "CDB Y" }),
      row(100, { asset_class: "fii", ticker: "HGLG11", name: "HGLG" }),
    ])
    expect(groups).toHaveLength(2)
    expect(groups[0]!.label).toBe(ASSET_CLASS_LABELS.fixed_income)
    expect(groups[0]!.count).toBe(2)
    expect(groups[0]!.value).toBe(900)
    expect(groups[0]!.pct).toBe("90,00%")
    expect(groups[0]!.holdings.map((h) => h.label)).toEqual(["CDB X", "CDB11"])
    expect(groups[0]!.holdings[0]!.pct).toBe("66,67%")
  })

  it("sorts classes by value desc and excludes zero-basis rows", () => {
    const groups = buildClassGroups([
      row(100, { asset_class: "fii" }),
      row(500, { asset_class: "stock_br" }),
      row(0, { asset_class: "crypto" }),
    ])
    expect(groups.map((g) => g.label)).toEqual([
      ASSET_CLASS_LABELS.stock_br,
      ASSET_CLASS_LABELS.fii,
    ])
  })

  it("returns nothing for an empty portfolio", () => {
    expect(buildClassGroups([])).toEqual([])
  })
})
