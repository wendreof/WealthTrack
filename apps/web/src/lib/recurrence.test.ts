import { describe, expect, it } from "vitest"
import {
  buildSuggestions,
  parseCategoryRules,
  parseDismissed,
  rulesForDescriptions,
  serializeCategoryRules,
  serializeDismissed,
  withRule,
} from "./recurrence"

const accounts = [
  { id: "acc-a", name: "Nubank" },
  { id: "acc-b", name: "Itaú" },
]

function row(
  postedDate: string,
  amount: string,
  overrides: Partial<{
    accountId: string
    description: string
    transferPairId: string | null
  }> = {},
) {
  return {
    accountId: overrides.accountId ?? "acc-a",
    postedDate,
    amount,
    description: overrides.description ?? "NETFLIX BR",
    transferPairId: overrides.transferPairId ?? null,
  }
}

describe("buildSuggestions", () => {
  it("detects a streak and resolves account names", () => {
    const views = buildSuggestions(accounts, [
      row("2026-01-10", "-55.90"),
      row("2026-02-10", "-55.90", { accountId: "acc-b" }),
      row("2026-03-10", "-55.90"),
    ])
    expect(views).toHaveLength(1)
    expect(views[0].accountNames).toEqual(["Nubank", "Itaú"])
    expect(views[0].months).toBe(3)
  })

  it("excludes paired transfer rows", () => {
    const views = buildSuggestions(accounts, [
      row("2026-01-10", "-100", { transferPairId: "row-x" }),
      row("2026-02-10", "-100", { transferPairId: "row-y" }),
      row("2026-03-10", "-100", { transferPairId: "row-z" }),
    ])
    expect(views).toHaveLength(0)
  })

  it("keeps an unknown account id as-is instead of crashing", () => {
    const views = buildSuggestions(accounts, [
      row("2026-01-10", "-100", { accountId: "ghost" }),
      row("2026-02-10", "-100", { accountId: "ghost" }),
      row("2026-03-10", "-100", { accountId: "ghost" }),
    ])
    expect(views[0].accountNames).toEqual(["ghost"])
  })
})

describe("parse/serialize dismissal", () => {
  it("round-trips keys", () => {
    const keys = new Set(["-|netflix br", "+|salario"])
    expect(parseDismissed(serializeDismissed(keys))).toEqual(keys)
  })

  it("returns an empty set for null, garbage and non-arrays", () => {
    expect(parseDismissed(null).size).toBe(0)
    expect(parseDismissed("not json").size).toBe(0)
    expect(parseDismissed('{"a":1}').size).toBe(0)
  })

  it("drops non-string entries", () => {
    expect(parseDismissed('["ok", 42, null]').has("ok")).toBe(true)
    expect(parseDismissed('["ok", 42, null]').size).toBe(1)
  })
})

describe("category rules", () => {
  it("round-trips rules", () => {
    const rules = [{ description: "NETFLIX BR", categoryId: "cat-1" }]
    expect(parseCategoryRules(serializeCategoryRules(rules))).toEqual(rules)
  })

  it("returns no rules for null, garbage and malformed entries", () => {
    expect(parseCategoryRules(null)).toEqual([])
    expect(parseCategoryRules("oops")).toEqual([])
    expect(parseCategoryRules('[{"description": 1}]')).toEqual([])
    expect(parseCategoryRules('[{"description": "x"}]')).toEqual([])
  })

  it("withRule replaces a rule with the same exact description", () => {
    const rules = withRule([{ description: "NETFLIX BR", categoryId: "old" }], {
      description: "NETFLIX BR",
      categoryId: "new",
    })
    expect(rules).toEqual([{ description: "NETFLIX BR", categoryId: "new" }])
    expect(withRule(rules, { description: "UBER", categoryId: "cat-2" })).toHaveLength(2)
  })

  it("rulesForDescriptions matches exactly, not by prefix", () => {
    const rules = [
      { description: "NETFLIX BR", categoryId: "cat-1" },
      { description: "UBER TRIP", categoryId: "cat-2" },
    ]
    expect(rulesForDescriptions(rules, ["NETFLIX BR"])).toEqual([rules[0]])
    expect(rulesForDescriptions(rules, ["NETFLIX"])).toEqual([])
  })
})
