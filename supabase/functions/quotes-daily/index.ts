import { resolveQuotes } from "../../../apps/web/src/lib/quotes-core.ts"
import { adminClient, expectedSecrets, makeDeps } from "../_shared/deps.ts"
import { json } from "../_shared/http.ts"

// Service-to-service daily completion (verify_jwt=false in config.toml):
// the GitHub Actions job authenticates with the secret key on `apikey`.
// Refreshes market-priced symbols whose cache is stale, spending only the
// shared monthly budget left over. B3-derived symbols do not move on
// weekends, so weekend runs spend nothing.
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405)

  const presented = req.headers.get("apikey") ?? ""
  if (!presented || !expectedSecrets().includes(presented)) {
    return json({ error: "unauthorized" }, 401)
  }

  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
  }).format(new Date())
  if (weekday === "Sat" || weekday === "Sun") {
    return json({ skipped: "weekend" })
  }

  const { data, error } = await adminClient()
    .from("assets")
    .select("ticker")
    .eq("price_mode", "market")
    .neq("asset_class", "crypto")
    .not("ticker", "is", null)
  if (error || !data) return json({ error: "assets_unavailable" }, 500)

  const symbols = [...new Set(data.map((r) => String(r.ticker)))]
  const quotes = await resolveQuotes(symbols, makeDeps())
  return json({ symbols: symbols.length, quotes: quotes.length })
})
