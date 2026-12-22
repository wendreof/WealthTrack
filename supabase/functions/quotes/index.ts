import { createClient } from "npm:@supabase/supabase-js@2"
import { resolveQuotes } from "../../../apps/web/src/lib/quotes-core.ts"
import { makeDeps } from "../_shared/deps.ts"
import { corsHeaders, json } from "../_shared/http.ts"

// User-called quotes endpoint. Platform verify_jwt (config.toml) validates
// the JWT first; getUser re-checks so the handler never trusts a bare header.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders })
  }
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405)

  const auth = req.headers.get("Authorization") ?? ""
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : ""
  if (!token) return json({ error: "unauthorized" }, 401)

  const url = Deno.env.get("SUPABASE_URL") ?? ""
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? ""
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data, error } = await userClient.auth.getUser(token)
  if (error || !data.user) return json({ error: "unauthorized" }, 401)

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return json({ error: "invalid_body" }, 400)
  }
  const parsed = body as {
    symbols?: unknown
    brapiSymbols?: unknown
    cryptoSymbols?: unknown
  }
  const clean = (v: unknown): string[] | null =>
    Array.isArray(v)
      ? v.filter((s): s is string => typeof s === "string" && s.length > 0 && s.length <= 32)
      : null
  // Legacy `{symbols}` bodies (pre-#21 clients) map to brapi.
  const brapiSymbols = clean(parsed.brapiSymbols ?? parsed.symbols)
  const cryptoSymbols = clean(parsed.cryptoSymbols ?? [])
  if (!brapiSymbols || !cryptoSymbols) return json({ error: "invalid_body" }, 400)

  const quotes = [
    ...(await resolveQuotes(brapiSymbols, makeDeps("brapi"), "brapi")),
    ...(await resolveQuotes(cryptoSymbols, makeDeps("coingecko"), "coingecko")),
  ]
  return json({ quotes })
})
