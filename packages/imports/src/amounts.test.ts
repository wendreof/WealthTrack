import { describe, expect, it } from "vitest"
import { parseAmount } from "./amounts"

describe("parseAmount", () => {
  it("parses pt-BR thousands and decimal separators", () => {
    expect(parseAmount("1.234,56")).toBe("1234.56")
    expect(parseAmount("1234,56")).toBe("1234.56")
    expect(parseAmount("5.000,00")).toBe("5000")
    expect(parseAmount("1 234,56")).toBe("1234.56")
  })

  it("parses en-US formats", () => {
    expect(parseAmount("1,234.56")).toBe("1234.56")
    expect(parseAmount("1234.56")).toBe("1234.56")
  })

  it("treats lone grouped separators as thousands", () => {
    expect(parseAmount("1.234")).toBe("1234")
    expect(parseAmount("1,234")).toBe("1234")
    expect(parseAmount("1.5")).toBe("1.5")
    expect(parseAmount("1,5")).toBe("1.5")
  })

  it("handles signs: leading, trailing, parentheses", () => {
    expect(parseAmount("-42.50")).toBe("-42.5")
    expect(parseAmount("(1.234,56)")).toBe("-1234.56")
    expect(parseAmount("1234-")).toBe("-1234")
    expect(parseAmount("+10,00")).toBe("10")
    expect(parseAmount("10+")).toBe("10")
  })

  it("strips currency symbols and non-breaking spaces", () => {
    expect(parseAmount("R$ 1.000,00")).toBe("1000")
    expect(parseAmount("R$1.000,00")).toBe("1000")
    expect(parseAmount("1\u00a0234,56")).toBe("1234.56")
  })

  it("returns null for empty, placeholder and garbage input", () => {
    expect(parseAmount("")).toBeNull()
    expect(parseAmount("   ")).toBeNull()
    expect(parseAmount("-")).toBeNull()
    expect(parseAmount("\u2013")).toBeNull()
    expect(parseAmount("abc")).toBeNull()
    expect(parseAmount("12a34")).toBeNull()
    expect(parseAmount("1,2,3")).toBeNull()
    expect(parseAmount("1e5")).toBeNull()
    expect(parseAmount("+")).toBeNull()
    expect(parseAmount("(abc)")).toBeNull()
  })
})
