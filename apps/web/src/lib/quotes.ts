import type { CachedQuote } from "./quotes-core"
import { supabase } from "./supabase"

/**
 * Best-effort quote fetch via the quotes Edge Function (which enforces
 * the 12h cache floor and monthly cap server-side). Any failure returns
 * an empty map so callers fall back to manual prices.
 */
export async function fetchQuotes(
  brapiSymbols: string[],
  cryptoSymbols: string[] = [],
): Promise<Map<string, CachedQuote>> {
  const quotes = new Map<string, CachedQuote>()
  if (!supabase || (brapiSymbols.length === 0 && cryptoSymbols.length === 0)) return quotes
  try {
    const { data, error } = await supabase.functions.invoke("quotes", {
      body: { brapiSymbols, cryptoSymbols },
    })
    if (error) return quotes
    const list = (data as { quotes?: CachedQuote[] } | null)?.quotes ?? []
    for (const q of list) {
      if (q && typeof q.symbol === "string" && typeof q.price === "string") {
        quotes.set(q.symbol, q)
      }
    }
    return quotes
  } catch {
    return quotes
  }
}
