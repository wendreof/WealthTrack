import { describe, expect, it } from "vitest"
import { formatBRL } from "@/lib/asset-schema"
import { buildHighlights } from "@/lib/highlight-cards"

const classes = [
  { label: "Renda fixa", value: 600 },
  { label: "Ações", value: 300 },
  { label: "FIIs", value: 70 },
  { label: "Cripto", value: 30 },
]

describe("buildHighlights", () => {
  it("returns the top two classes plus an Outras row, sorted by share", () => {
    const rows = buildHighlights(classes, false)
    expect(rows.map((r) => r.label)).toEqual(["Renda fixa", "Ações", "Outras classes"])
    expect(rows[0].pct).toBe("60,00%")
    expect(rows[0].value).toBe(formatBRL("600"))
    expect(rows[0].share).toBeCloseTo(60, 5)
    expect(rows[2].value).toBe(formatBRL("100"))
    expect(rows[2].share).toBeCloseTo(10, 5)
  })

  it("drops the Outras row when the rest is empty", () => {
    const rows = buildHighlights(classes.slice(0, 2), false)
    expect(rows.map((r) => r.label)).toEqual(["Renda fixa", "Ações"])
  })

  it("returns nothing when the portfolio has no value", () => {
    expect(buildHighlights([], false)).toEqual([])
    expect(
      buildHighlights(
        [
          { label: "Ações", value: 0 },
          { label: "FIIs", value: 0 },
        ],
        false,
      ),
    ).toEqual([])
  })

  it("masks percent and value when hidden", () => {
    const rows = buildHighlights(classes, true)
    expect(rows[0].pct).toBe("••••")
    expect(rows[0].value).toBe("••••")
    expect(rows[0].share).toBe(0)
  })

  it("sorts input that arrives unsorted", () => {
    const rows = buildHighlights([...classes].reverse(), false)
    expect(rows[0].label).toBe("Renda fixa")
  })
})
