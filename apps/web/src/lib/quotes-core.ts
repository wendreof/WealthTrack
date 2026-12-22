// Shared quote-resolution core, used by the Supabase Edge Functions
// (supabase/functions/quotes + quotes-daily import this file) and unit
// tested from the web suite. Pure orchestration with injected deps:
// no fetch, no Supabase client, no Deno APIs in here.

export interface CachedQuote {
  symbol: string
  /** Price as a decimal string (Postgres numeric round-trips as string). */
  price: string
  /** ISO instant the price was fetched. */
  fetchedAt: string
  source: string
}

export interface QuoteDeps {
  readCache(symbol: string, provider: string): Promise<CachedQuote | null>
  writeCache(quote: CachedQuote): Promise<void>
  readUsage(provider: string, cycleStart: string): Promise<number>
  incrementUsage(provider: string, cycleStart: string): Promise<void>
  /** External price fetch for one symbol; decimal string or null on failure. */
  fetchPrice(symbol: string): Promise<string | null>
  /**
   * Optional batched fetch for providers that price many symbols per call
   * (CoinGecko). When present, all stale symbols go in ONE call counted
   * once against usage. Returns symbol -> decimal string price.
   */
  fetchPricesBatch?(symbols: string[]): Promise<Map<string, string>>
  now(): Date
}

export const QUOTE_TTL_MS = 12 * 60 * 60 * 1000
export const MONTHLY_CAP = 900
export const MAX_SYMBOLS_PER_INVOCATION = 20
export const QUOTE_PROVIDER = "brapi"

/** First day (UTC) of the month containing `now`, as `yyyy-mm-01`. */
export function cycleStartFor(now: Date): string {
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0")
  return `${now.getUTCFullYear()}-${mm}-01`
}

export function isQuoteStale(fetchedAtIso: string, nowMs: number): boolean {
  return nowMs - new Date(fetchedAtIso).getTime() >= QUOTE_TTL_MS
}

/** Extract the price from a brapi v2 quote payload; null when absent/invalid. */
export function parseBrapiQuote(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null
  const results = (payload as { results?: unknown }).results
  if (!Array.isArray(results) || results.length === 0) return null
  const data = (results[0] as { data?: unknown }).data
  if (typeof data !== "object" || data === null) return null
  const price = (data as { regularMarketPrice?: unknown }).regularMarketPrice
  if (typeof price === "number" && Number.isFinite(price) && price >= 0) {
    return String(price)
  }
  if (typeof price === "string" && /^\d+(\.\d+)?$/.test(price)) return price
  return null
}

/**
 * Parses a CoinGecko `/simple/price?vs_currencies=brl` payload
 * (`{ "bitcoin": { "brl": 500000.5 } }`) into symbol -> decimal string,
 * using the caller's id->symbol mapping. Invalid entries are skipped.
 */
export function parseCoinGeckoBatch(
  payload: unknown,
  idToSymbol: ReadonlyMap<string, string>,
): Map<string, string> {
  const prices = new Map<string, string>()
  if (typeof payload !== "object" || payload === null) return prices
  for (const [id, entry] of Object.entries(payload)) {
    const symbol = idToSymbol.get(id)
    if (!symbol || typeof entry !== "object" || entry === null) continue
    const brl = (entry as { brl?: unknown }).brl
    if (typeof brl === "number" && Number.isFinite(brl) && brl >= 0) {
      prices.set(symbol, String(brl))
    }
  }
  return prices
}

/**
 * Resolves quotes for one provider. Fresh cache (<12h) wins. Stale symbols
 * are fetched while the monthly budget (900) lasts — every attempt is
 * counted. Providers with a batch fetcher (CoinGecko) spend ONE counted
 * call for all stale symbols; others (brapi Free = 1 concurrent request)
 * are fetched strictly sequentially, one counted call per symbol.
 * Symbols beyond the per-invocation cap are not processed. Failures fall
 * back to whatever is cached.
 */
export async function resolveQuotes(
  symbols: string[],
  deps: QuoteDeps,
  provider: string = QUOTE_PROVIDER,
): Promise<CachedQuote[]> {
  const unique = [...new Set(symbols.filter((s) => s.length > 0))].slice(
    0,
    MAX_SYMBOLS_PER_INVOCATION,
  )
  const now = deps.now()
  const cycleStart = cycleStartFor(now)
  let usage = await deps.readUsage(provider, cycleStart)

  const resolved: CachedQuote[] = []
  const stale: { symbol: string; cached: CachedQuote | null }[] = []
  for (const symbol of unique) {
    const cached = await deps.readCache(symbol, provider)
    if (cached && now.getTime() - new Date(cached.fetchedAt).getTime() < QUOTE_TTL_MS) {
      resolved.push(cached)
    } else {
      stale.push({ symbol, cached })
    }
  }
  if (stale.length === 0 || usage >= MONTHLY_CAP) {
    for (const { cached } of stale) if (cached) resolved.push(cached)
    return resolved
  }

  if (deps.fetchPricesBatch) {
    usage += 1
    await deps.incrementUsage(provider, cycleStart)
    const prices = await deps.fetchPricesBatch(stale.map((s) => s.symbol))
    for (const { symbol, cached } of stale) {
      const price = prices.get(symbol)
      if (price !== undefined) {
        const quote: CachedQuote = {
          symbol,
          price,
          fetchedAt: now.toISOString(),
          source: provider,
        }
        await deps.writeCache(quote)
        resolved.push(quote)
      } else if (cached) {
        resolved.push(cached)
      }
    }
    return resolved
  }

  for (const { symbol, cached } of stale) {
    if (usage >= MONTHLY_CAP) {
      if (cached) resolved.push(cached)
      continue
    }
    usage += 1
    await deps.incrementUsage(provider, cycleStart)
    const price = await deps.fetchPrice(symbol)
    if (price !== null) {
      const quote: CachedQuote = {
        symbol,
        price,
        fetchedAt: now.toISOString(),
        source: provider,
      }
      await deps.writeCache(quote)
      resolved.push(quote)
    } else if (cached) {
      resolved.push(cached)
    }
  }
  return resolved
}
