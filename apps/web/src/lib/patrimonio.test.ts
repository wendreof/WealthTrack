import { describe, expect, it } from "vitest"
import Decimal from "decimal.js"
import type { EntryRow } from "@/lib/portfolio-view"
import {
  bankBalanceAt,
  computeComposition,
  computeEvolution,
  linkedAccountIds,
  monthEnds,
} from "./patrimonio"

function entry(overrides: Partial<EntryRow>): EntryRow {
  return {
    id: "e1",
    asset_id: "a1",
    entry_type: "buy",
    quantity: "10",
    unit_price: "10",
    fees: "0",
    factor: null,
    net_amount: "100",
    occurred_on: "2026-01-10",
    transfer_pair_id: null,
    account_id: null,
    ...overrides,
  }
}

describe("linkedAccountIds", () => {
  it("collects distinct non-null account ids", () => {
    const ids = linkedAccountIds([
      { account_id: "acc-1" },
      { account_id: "acc-1" },
      { account_id: null },
      {},
    ])
    expect(ids).toEqual(new Set(["acc-1"]))
  })
})

describe("computeComposition", () => {
  const base = {
    accounts: [{ id: "bank-1", openingBalance: "100" }],
    bankRows: [{ accountId: "bank-1", postedDate: "2026-01-05", amount: "50.25" }],
    otherAssets: [{ id: "oa-1", value: "5000", updatedAt: "2026-01-01T00:00:00Z" }],
    liabilities: [{ id: "li-1", value: "2000", updatedAt: "2026-01-01T00:00:00Z" }],
    linkedAccounts: new Set<string>(),
  }

  it("sums every component and nets assets minus liabilities", () => {
    const c = computeComposition({ investments: "1000.50", ...base })
    expect(c.bank.toString()).toBe("150.25")
    expect(c.net.toString()).toBe("4150.75")
    expect(c.hasInvestments).toBe(true)
    expect(c.hasBank).toBe(true)
    expect(c.hasOther).toBe(true)
    expect(c.hasLiabilities).toBe(true)
  })

  it("excludes accounts linked to ledger entries (double-count guard)", () => {
    const c = computeComposition({
      investments: "10000",
      ...base,
      accounts: [
        { id: "broker-1", openingBalance: "10000" },
        { id: "bank-1", openingBalance: "100" },
      ],
      bankRows: [
        { accountId: "broker-1", postedDate: "2026-01-05", amount: "99999" },
        { accountId: "bank-1", postedDate: "2026-01-05", amount: "50.25" },
      ],
      linkedAccounts: new Set(["broker-1"]),
    })
    expect(c.bank.toString()).toBe("150.25")
    expect(c.net.toString()).toBe("13150.25")
    expect(c.hasBank).toBe(true)
  })

  it("flags empty components as no data instead of zero", () => {
    const c = computeComposition({
      investments: "0",
      accounts: [],
      bankRows: [],
      otherAssets: [],
      liabilities: [],
      linkedAccounts: new Set(),
    })
    expect(c.hasInvestments).toBe(false)
    expect(c.hasBank).toBe(false)
    expect(c.hasOther).toBe(false)
    expect(c.hasLiabilities).toBe(false)
    expect(c.net.toString()).toBe("0")
  })

  it("treats an all-linked account set as no bank data", () => {
    const c = computeComposition({
      investments: "100",
      ...base,
      linkedAccounts: new Set(["bank-1"]),
    })
    expect(c.hasBank).toBe(false)
    expect(c.bank.toString()).toBe("0")
  })
})

describe("bankBalanceAt", () => {
  it("includes opening balance plus rows up to the cutoff only", () => {
    const total = bankBalanceAt(
      [{ id: "b", openingBalance: "100" }],
      [
        { accountId: "b", postedDate: "2026-01-31", amount: "10" },
        { accountId: "b", postedDate: "2026-02-01", amount: "999" },
      ],
      "2026-01-31",
      new Set(),
    )
    expect(total.toString()).toBe("110")
  })
})

describe("monthEnds", () => {
  it("returns the last N month ends ascending, ending at the current month", () => {
    // Local constructors keep these tests timezone-independent.
    const ends = monthEnds(new Date(2026, 1, 15), 3)
    expect(ends).toEqual(["2025-12-31", "2026-01-31", "2026-02-28"])
  })

  it("handles leap february", () => {
    const ends = monthEnds(new Date(2028, 1, 15), 1)
    expect(ends).toEqual(["2028-02-29"])
  })
})

describe("computeEvolution", () => {
  const now = new Date(2026, 2, 15) // local2026-03-15
  const accounts = [{ id: "bank-1", openingBalance: "100" }]
  const linked = new Set<string>()

  it("returns the last 12 months ascending with pt-BR labels", () => {
    const points = computeEvolution({
      entries: [],
      accounts,
      bankRows: [],
      otherAssets: [],
      liabilities: [],
      linkedAccounts: linked,
      now,
    })
    expect(points).toHaveLength(12)
    expect(points[0].monthEnd).toBe("2025-04-30")
    expect(points[11].monthEnd).toBe("2026-03-31")
    expect(points[11].label).toBe("mar/26")
    expect(points[0].label).toBe("abr/25")
  })

  it("takes investments at month-end cost basis", () => {
    const points = computeEvolution({
      entries: [
        entry({ id: "buy-jan", occurred_on: "2026-01-10", quantity: "10", unit_price: "10" }),
        entry({ id: "buy-feb", occurred_on: "2026-02-10", quantity: "5", unit_price: "20" }),
      ],
      accounts,
      bankRows: [],
      otherAssets: [],
      liabilities: [],
      linkedAccounts: linked,
      now,
      months: 3,
    })
    expect(points.map((p) => p.investments.toString())).toEqual(["100", "200", "200"])
  })

  it("derives bank balances at month end", () => {
    const points = computeEvolution({
      entries: [],
      accounts,
      bankRows: [
        { accountId: "bank-1", postedDate: "2026-01-05", amount: "50" },
        { accountId: "bank-1", postedDate: "2026-02-05", amount: "25" },
      ],
      otherAssets: [],
      liabilities: [],
      linkedAccounts: linked,
      now,
      months: 3,
    })
    expect(points.map((p) => p.bank.toString())).toEqual(["150", "175", "175"])
  })

  it("uses the latest other-asset/liability snapshot on or before month end", () => {
    const points = computeEvolution({
      entries: [],
      accounts: [],
      bankRows: [],
      otherAssets: [{ id: "oa", value: "5000", updatedAt: "2026-02-15T12:00:00Z" }],
      liabilities: [{ id: "li", value: "2000", updatedAt: "2026-01-01T12:00:00Z" }],
      linkedAccounts: linked,
      now,
      months: 3,
    })
    // other appears only from its February snapshot; liability already in January.
    expect(points.map((p) => p.other.toString())).toEqual(["0", "5000", "5000"])
    expect(points.map((p) => p.liabilities.toString())).toEqual(["2000", "2000", "2000"])
    expect(points.map((p) => p.net.toString())).toEqual(["-2000", "3000", "3000"])
  })

  it("does not throw when a ledger transfer pair straddles a month boundary", () => {
    const points = computeEvolution({
      entries: [
        entry({
          id: "t-out",
          entry_type: "transfer",
          occurred_on: "2026-01-31",
          transfer_pair_id: "pair-1",
        }),
        entry({
          id: "t-in",
          entry_type: "transfer",
          occurred_on: "2026-02-01",
          transfer_pair_id: "pair-1",
        }),
      ],
      accounts,
      bankRows: [],
      otherAssets: [],
      liabilities: [],
      linkedAccounts: linked,
      now,
      months: 3,
    })
    expect(points).toHaveLength(3)
    expect(points.every((p) => p.investments.isZero())).toBe(true)
  })

  it("excludes linked accounts from the bank component at every month", () => {
    const points = computeEvolution({
      entries: [],
      accounts: [{ id: "broker", openingBalance: "1000" }],
      bankRows: [],
      otherAssets: [],
      liabilities: [],
      linkedAccounts: new Set(["broker"]),
      now,
      months: 2,
    })
    expect(points.every((p) => p.bank.isZero())).toBe(true)
  })
})

describe("Decimal exactness", () => {
  it("keeps net worth free of float artifacts", () => {
    const c = computeComposition({
      investments: "0.1",
      accounts: [{ id: "b", openingBalance: "0.2" }],
      bankRows: [],
      otherAssets: [],
      liabilities: [],
      linkedAccounts: new Set(),
    })
    expect(c.net.toString()).toBe("0.3")
    expect(c.net).toBeInstanceOf(Decimal)
  })
})
