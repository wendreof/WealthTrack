import { describe, expect, it } from "vitest"
import { weightPercent } from "@/lib/weights"

describe("weightPercent", () => {
  it("computes the share of the total in percent", () => {
    expect(weightPercent("30", "120")).toBe(25)
    expect(weightPercent("1", "3")).toBeCloseTo(33.333, 3)
  })

  it("returns null for a zero or invalid total", () => {
    expect(weightPercent("10", "0")).toBeNull()
    expect(weightPercent("10", "-5")).toBeNull()
    expect(weightPercent("10", "abc")).toBeNull()
  })

  it("returns null for an invalid part", () => {
    expect(weightPercent("abc", "100")).toBeNull()
  })

  it("returns zero for a zero part of a positive total", () => {
    expect(weightPercent("0", "100")).toBe(0)
  })
})
