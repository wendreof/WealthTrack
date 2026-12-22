import { describe, expect, it } from "vitest"
import {
  cycleStartFor,
  isQuoteStale,
  parseBrapiQuote,
  parseCoinGeckoBatch,
  resolveQuotes,
  type CachedQuote,
  type QuoteDeps,
} from "./quotes-core"

const NOW = new Date("2026-12-22T15:00:00.000Z")

function makeDeps(overrides: Partial<QuoteDeps> = {}) {
  const cache = new Map<string, CachedQuote>()
  const calls = { fetch: [] as string[], write: [] as CachedQuote[], increment: 0, maxConcurrent: 0 }
  let active = 0
  const deps: QuoteDeps = {
    readCache: async (symbol) => cache.get(symbol) ?? null,
    writeCache: async (q) => {
      calls.write.push(q)
      cache.set(q.symbol, q)
    },
    readUsage: async () => 0,
    incrementUsage: async () => {
      calls.increment += 1
    },
    fetchPrice: async (symbol) => {
      active += 1
      calls.maxConcurrent = Math.max(calls.maxConcurrent, active)
      calls.fetch.push(symbol)
      await new Promise((r) => setTimeout(r, 1))
      active -= 1
      return "42.50"
    },
    now: () => NOW,
    ...overrides,
  }
  return { deps, cache, calls }
}

describe("resolveQuotes", () => {
  it("serves fresh cache without calling the provider", async () => {
    const { deps, cache, calls } = makeDeps()
    cache.set("PETR4", {
      symbol: "PETR4",
      price: "40.00",
      fetchedAt: "2026-12-22T10:00:00.000Z",
      source: "brapi",
    })
    const out = await resolveQuotes(["PETR4"], deps)
    expect(out).toHaveLength(1)
    expect(out[0].price).toBe("40.00")
    expect(calls.fetch).toEqual([])
    expect(calls.increment).toBe(0)
  })

  it("refetches stale cache, counts the attempt and writes the new quote", async () => {
    const { deps, cache, calls } = makeDeps()
    cache.set("PETR4", {
      symbol: "PETR4",
      price: "40.00",
      fetchedAt: "2026-12-21T10:00:00.000Z",
      source: "brapi",
    })
    const out = await resolveQuotes(["PETR4"], deps)
    expect(calls.fetch).toEqual(["PETR4"])
    expect(calls.increment).toBe(1)
    expect(out[0].price).toBe("42.50")
    expect(cache.get("PETR4")?.price).toBe("42.50")
  })

  it("falls back to stale cache when the provider call fails, counting the attempt", async () => {
    const { deps, cache, calls } = makeDeps({ fetchPrice: async () => null })
    cache.set("PETR4", {
      symbol: "PETR4",
      price: "40.00",
      fetchedAt: "2026-12-21T10:00:00.000Z",
      source: "brapi",
    })
    const out = await resolveQuotes(["PETR4", "WEGE3"], deps)
    expect(calls.increment).toBe(2)
    expect(out).toEqual([
      { symbol: "PETR4", price: "40.00", fetchedAt: "2026-12-21T10:00:00.000Z", source: "brapi" },
    ])
  })

  it("refuses external calls at the monthly cap", async () => {
    const { deps, cache, calls } = makeDeps({ readUsage: async () => 900 })
    const out = await resolveQuotes(["PETR4"], deps)
    expect(calls.fetch).toEqual([])
    expect(out).toEqual([])
    expect(cache.size).toBe(0)
  })

  it("is sequential, dedupes and caps symbols per invocation", async () => {
    const { deps, calls } = makeDeps()
    const symbols = Array.from({ length: 30 }, (_, i) => `S${i}`)
    const out = await resolveQuotes([...symbols, "S0"], deps)
    expect(out).toHaveLength(20)
    expect(calls.fetch).toHaveLength(20)
    expect(calls.maxConcurrent).toBe(1)
  })
})

describe("resolveQuotes batched provider (CoinGecko)", () => {
  it("spends one counted call for all stale symbols and writes per-symbol cache", async () => {
    const batchCalls: string[][] = []
    const { deps, cache, calls } = makeDeps({
      fetchPricesBatch: async (symbols) => {
        batchCalls.push(symbols)
        return new Map([
          ["BTC", "500000.00"],
          ["ETH", "15000.00"],
        ])
      },
    })
    cache.set("BTC", {
      symbol: "BTC",
      price: "480000.00",
      fetchedAt: "2026-12-21T10:00:00.000Z",
      source: "coingecko",
    })
    const out = await resolveQuotes(["BTC", "ETH"], deps, "coingecko")
    expect(batchCalls).toEqual([["BTC", "ETH"]])
    expect(calls.increment).toBe(1)
    expect(calls.fetch).toEqual([])
    expect(out.map((q) => q.price).sort()).toEqual(["15000.00", "500000.00"])
    expect(calls.write.every((q) => q.source === "coingecko")).toBe(true)
  })

  it("falls back to cached quotes for ids missing from the batch response", async () => {
    const { deps, cache } = makeDeps({
      fetchPricesBatch: async () => new Map([["BTC", "500000.00"]]),
    })
    cache.set("ETH", {
      symbol: "ETH",
      price: "14000.00",
      fetchedAt: "2026-12-21T10:00:00.000Z",
      source: "coingecko",
    })
    const out = await resolveQuotes(["BTC", "ETH"], deps, "coingecko")
    expect(out.map((q) => [q.symbol, q.price])).toEqual([
      ["BTC", "500000.00"],
      ["ETH", "14000.00"],
    ])
  })
})

describe("parseBrapiQuote", () => {
  it("reads regularMarketPrice from the documented v2 shape", () => {
    const payload = {
      results: [
        {
          requestedSymbol: "PETR4",
          symbol: "PETR4",
          data: { regularMarketPrice: 41.18, regularMarketTime: "2026-06-14T17:08:02.000Z" },
        },
      ],
    }
    expect(parseBrapiQuote(payload)).toBe("41.18")
  })

  it("returns null for missing or malformed payloads", () => {
    expect(parseBrapiQuote(null)).toBeNull()
    expect(parseBrapiQuote({ results: [] })).toBeNull()
    expect(parseBrapiQuote({ results: [{ data: {} }] })).toBeNull()
    expect(parseBrapiQuote({ results: [{ data: { regularMarketPrice: -1 } }] })).toBeNull()
  })
})

describe("parseCoinGeckoBatch", () => {
  it("maps ids to symbols with decimal-string prices", () => {
    const out = parseCoinGeckoBatch(
      { bitcoin: { brl: 500000.5 }, ethereum: { brl: 15000 } },
      new Map([
        ["bitcoin", "BTC"],
        ["ethereum", "ETH"],
      ]),
    )
    expect(out.get("BTC")).toBe("500000.5")
    expect(out.get("ETH")).toBe("15000")
  })

  it("skips unknown ids and malformed entries", () => {
    const out = parseCoinGeckoBatch(
      { dogecoin: { brl: 1 }, bitcoin: { brl: "x" }, solana: null },
      new Map([["bitcoin", "BTC"]]),
    )
    expect(out.size).toBe(0)
    expect(parseCoinGeckoBatch(null, new Map())).toEqual(new Map())
  })
})

describe("cycleStartFor / isQuoteStale", () => {
  it("buckets usage by UTC month", () => {
    expect(cycleStartFor(new Date("2026-12-22T15:00:00.000Z"))).toBe("2026-12-01")
  })

  it("marks quotes at or past the 12h TTL as stale", () => {
    const now = NOW.getTime()
    expect(isQuoteStale("2026-12-22T14:00:00.000Z", now)).toBe(false)
    expect(isQuoteStale("2026-12-22T03:00:00.000Z", now)).toBe(true)
  })
})
