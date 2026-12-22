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
  readCache(symbol: string): Promise<CachedQuote | null>
  writeCache(quote: CachedQuote): Promise<void>
  readUsage(provider: string, cycleStart: string): Promise<number>
  incrementUsage(provider: string, cycleStart: string): Promise<void>
  /** External price fetch; returns a decimal string or null on any failure. */
  fetchPrice(symbol: string): Promise<string | null>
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
 * Resolves quotes sequentially (brapi Free allows 1 concurrent request):
 * fresh cache (<12h) wins; otherwise one external call per symbol while
 * the monthly budget (900) lasts — every attempt is counted. Symbols
 * beyond the per-invocation cap are not processed. Failures fall back
 * to whatever is cached.
 */
export async function resolveQuotes(
  symbols: string[],
  deps: QuoteDeps,
): Promise<CachedQuote[]> {
  const unique = [...new Set(symbols.filter((s) => s.length > 0))].slice(
    0,
    MAX_SYMBOLS_PER_INVOCATION,
  )
  const now = deps.now()
  const cycleStart = cycleStartFor(now)
  let usage = await deps.readUsage(QUOTE_PROVIDER, cycleStart)

  const resolved: CachedQuote[] = []
  for (const symbol of unique) {
    const cached = await deps.readCache(symbol)
    if (cached && now.getTime() - new Date(cached.fetchedAt).getTime() < QUOTE_TTL_MS) {
      resolved.push(cached)
      continue
    }
    if (usage < MONTHLY_CAP) {
      usage += 1
      await deps.incrementUsage(QUOTE_PROVIDER, cycleStart)
      const price = await deps.fetchPrice(symbol)
      if (price !== null) {
        const quote: CachedQuote = {
          symbol,
          price,
          fetchedAt: now.toISOString(),
          source: QUOTE_PROVIDER,
        }
        await deps.writeCache(quote)
        resolved.push(quote)
        continue
      }
    }
    if (cached) resolved.push(cached)
  }
  return resolved
}
