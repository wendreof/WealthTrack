import { describe, expect, it } from "vitest"
import { ASSET_CLASS_LABELS } from "@/lib/asset-schema"
import { buildAllocation, type AllocationAsset } from "@/lib/allocation"

const asset = (partial: Partial<AllocationAsset> = {}): AllocationAsset => ({
  ticker: "PETR4",
  name: "Petrobras",
  asset_class: "stock_br",
  institution: null,
  ...partial,
})

const row = (basis: number, partial: Partial<AllocationAsset> = {}) => ({
  asset: asset(partial),
  basis,
})

describe("buildAllocation", () => {
  it("groups by class with pt-BR labels, sorted by value", () => {
    const alloc = buildAllocation(
      [
        row(300, { asset_class: "fii" }),
        row(600, { asset_class: "fixed_income" }),
        row(100, { asset_class: "stock_br" }),
      ],
      "classe",
    )
    expect(alloc.total).toBe(1000)
    expect(alloc.segments.map((s) => s.label)).toEqual([
      ASSET_CLASS_LABELS.fixed_income,
      ASSET_CLASS_LABELS.fii,
      ASSET_CLASS_LABELS.stock_br,
    ])
    expect(alloc.segments[0]!.pct).toBe("60,00%")
    expect(alloc.segments[0]!.share).toBeCloseTo(60, 5)
  })

  it("groups by product using ticker, falling back to name", () => {
    const alloc = buildAllocation(
      [row(50), row(50, { ticker: null, name: "CDB Banco X" })],
      "produto",
    )
    expect(alloc.segments.map((s) => s.label)).toEqual(["PETR4", "CDB Banco X"])
  })

  it("groups by institution, bucketing assets without one", () => {
    const alloc = buildAllocation(
      [
        row(60, { institution: "Corretora A" }),
        row(30, { institution: "Corretora A" }),
        row(10),
      ],
      "instituicao",
    )
    expect(alloc.segments.map((s) => s.label)).toEqual(["Corretora A", "Sem instituição"])
    expect(alloc.segments[0]!.pct).toBe("90,00%")
  })

  it("caps at five segments and aggregates the rest as Outras", () => {
    const rows = Array.from({ length: 7 }, (_, i) =>
      row(100 - i, { ticker: `T${i}`, name: `Ativo ${i}` }),
    )
    const alloc = buildAllocation(rows, "produto")
    expect(alloc.segments).toHaveLength(6)
    expect(alloc.segments[5]!.label).toBe("Outras")
    expect(alloc.segments[5]!.value).toBe(95 + 94)
  })

  it("returns no segments for an empty or zero portfolio", () => {
    expect(buildAllocation([], "classe").segments).toEqual([])
    expect(buildAllocation([row(0)], "classe").segments).toEqual([])
  })
})
