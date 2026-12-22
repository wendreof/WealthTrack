import { createClient } from "npm:@supabase/supabase-js@2"
import {
  parseBrapiQuote,
  parseCoinGeckoBatch,
  type QuoteDeps,
} from "../../../apps/web/src/lib/quotes-core.ts"

export function adminClient() {
  const url = Deno.env.get("SUPABASE_URL") ?? ""
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
  return createClient(url, serviceRoleKey)
}

/** Secret values accepted for service-to-service calls (daily job). */
export function expectedSecrets(): string[] {
  const values: string[] = []
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
  if (legacy) values.push(legacy)
  try {
    const parsed: unknown = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}")
    if (typeof parsed === "object" && parsed !== null) {
      for (const v of Object.values(parsed)) {
        if (typeof v === "string" && v.length > 0) values.push(v)
      }
    }
  } catch {
    // No secret-keys dict configured; legacy key above still applies.
  }
  return values
}

export function makeDeps(provider: string): QuoteDeps {
  const admin = adminClient()
  const deps: QuoteDeps = {
    readCache: async (symbol) => {
      const { data } = await admin
        .from("quote_cache")
        .select("symbol,price,fetched_at,source")
        .eq("symbol", symbol)
        .eq("source", provider)
        .maybeSingle()
      if (!data) return null
      return {
        symbol: String(data.symbol),
        price: String(data.price),
        fetchedAt: String(data.fetched_at),
        source: String(data.source),
      }
    },
    writeCache: async (quote) => {
      await admin.from("quote_cache").upsert(
        {
          symbol: quote.symbol,
          source: quote.source,
          price: quote.price,
          fetched_at: quote.fetchedAt,
        },
        { onConflict: "symbol,source" },
      )
    },
    readUsage: async (provider, cycleStart) => {
      const { data } = await admin
        .from("provider_usage")
        .select("count")
        .eq("provider", provider)
        .eq("cycle_start", cycleStart)
        .maybeSingle()
      return typeof data?.count === "number" ? data.count : 0
    },
    incrementUsage: async (provider, cycleStart) => {
      // Single-user app: read-modify-write inside one sequential invocation.
      // Concurrent invocations (dashboard + daily job) can interleave, which
      // only risks undercounting by a call or two under the 900 cap buffer.
      const { data } = await admin
        .from("provider_usage")
        .select("count")
        .eq("provider", provider)
        .eq("cycle_start", cycleStart)
        .maybeSingle()
      const next = (typeof data?.count === "number" ? data.count : 0) + 1
      await admin.from("provider_usage").upsert(
        { provider, cycle_start: cycleStart, count: next, updated_at: new Date().toISOString() },
        { onConflict: "provider,cycle_start" },
      )
    },
    fetchPrice: async (symbol) => {
      const apiKey = Deno.env.get("BRAPI_API_KEY")
      if (!apiKey) return null
      try {
        const res = await fetch(
          `https://brapi.dev/api/v2/stocks/quote?symbols=${encodeURIComponent(symbol)}`,
          { headers: { Authorization: `Bearer ${apiKey}` } },
        )
        if (!res.ok) return null
        return parseBrapiQuote(await res.json())
      } catch {
        return null
      }
    },
    now: () => new Date(),
  }

  if (provider === "coingecko") {
    deps.fetchPricesBatch = async (tickers) => {
      const prices = new Map<string, string>()
      const apiKey = Deno.env.get("COINGECKO_API_KEY")
      if (!apiKey || tickers.length === 0) return prices
      const { data } = await admin
        .from("assets")
        .select("ticker,coingecko_id")
        .in("ticker", tickers)
        .not("coingecko_id", "is", null)
      if (!data || data.length === 0) return prices
      const idToSymbol = new Map<string, string>()
      for (const row of data) {
        if (row.ticker && row.coingecko_id) {
          idToSymbol.set(String(row.coingecko_id), String(row.ticker))
        }
      }
      const ids = [...idToSymbol.keys()]
      if (ids.length === 0) return prices
      try {
        const res = await fetch(
          `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids.join(","))}&vs_currencies=brl`,
          { headers: { "x-cg-demo-api-key": apiKey } },
        )
        if (!res.ok) return prices
        return parseCoinGeckoBatch(await res.json(), idToSymbol)
      } catch {
        return prices
      }
    }
  }
  return deps
}
