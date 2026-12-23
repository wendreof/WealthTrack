import { describe, expect, it } from "vitest"
import {
  categoryOptionsFor,
  computeAccountBalance,
  pageBounds,
  STATEMENT_PAGE_SIZE,
} from "./contas-data"

describe("computeAccountBalance", () => {
  it("returns the opening balance when there are no statements", () => {
    expect(computeAccountBalance("100", [])).toBe("100.00")
    expect(computeAccountBalance("0", [])).toBe("0.00")
  })

  it("sums signed amounts on top of the opening balance", () => {
    expect(computeAccountBalance("1000", ["-42.5", "1500"])).toBe("2457.50")
    expect(computeAccountBalance("0", ["10.01", "0.02"])).toBe("10.03")
  })

  it("keeps negative results (overdraft)", () => {
    expect(computeAccountBalance("50", ["-80"])).toBe("-30.00")
    expect(computeAccountBalance("0", ["-0.05"])).toBe("-0.05")
  })

  it("treats null/empty opening as zero", () => {
    expect(computeAccountBalance(null, ["5"])).toBe("5.00")
    expect(computeAccountBalance(undefined, [])).toBe("0.00")
    expect(computeAccountBalance("", ["-1"])).toBe("-1.00")
  })
})

describe("pageBounds", () => {
  it("maps the first page to rows 0-49", () => {
    expect(pageBounds(1, 120)).toEqual({ from: 0, to: 49, totalPages: 3 })
  })

  it("maps later pages", () => {
    expect(pageBounds(3, 120)).toEqual({ from: 100, to: 149, totalPages: 3 })
    expect(pageBounds(2, 60)).toEqual({ from: 50, to: 99, totalPages: 2 })
  })

  it("clamps pages past the end and invalid input", () => {
    expect(pageBounds(99, 10)).toEqual({ from: 0, to: 49, totalPages: 1 })
    expect(pageBounds(0, 10)).toEqual({ from: 0, to: 49, totalPages: 1 })
    expect(pageBounds(-3, 0)).toEqual({ from: 0, to: 49, totalPages: 1 })
  })

  it("respects a custom page size", () => {
    expect(pageBounds(2, 10, 4)).toEqual({ from: 4, to: 7, totalPages: 3 })
    expect(STATEMENT_PAGE_SIZE).toBe(50)
  })
})

describe("categoryOptionsFor", () => {
  const categories = [
    { id: "1", name: "Salário", kind: "income" },
    { id: "2", name: "Alimentação", kind: "expense" },
    { id: "3", name: "Transferência", kind: "transfer" },
  ]

  it("allows every category on unpaired rows", () => {
    expect(categoryOptionsFor({ transfer_pair_id: null }, categories)).toHaveLength(3)
  })

  it("restricts paired transfer rows to transfer-kind categories", () => {
    const options = categoryOptionsFor({ transfer_pair_id: "pair-1" }, categories)
    expect(options.map((c) => c.id)).toEqual(["3"])
  })
})
