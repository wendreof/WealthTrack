import { resolveQuotes } from "../../../apps/web/src/lib/quotes-core.ts"
import { adminClient, expectedSecrets, makeDeps } from "../_shared/deps.ts"
import { json } from "../_shared/http.ts"

// Service-to-service daily completion (verify_jwt=false in config.toml):
// the GitHub Actions job authenticates with the secret key on `apikey`.
// Refreshes market-priced symbols whose cache is stale, spending only the
// shared monthly budget left over per provider. B3-derived symbols do not
// move on weekends and are skipped then; crypto trades every day.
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
  const isWeekend = weekday === "Sat" || weekday === "Sun"

  const { data, error } = await adminClient()
    .from("assets")
    .select("ticker,asset_class,coingecko_id")
    .eq("price_mode", "market")
    .not("ticker", "is", null)
  if (error || !data) return json({ error: "assets_unavailable" }, 500)

  // B3-derived symbols do not move on weekends; crypto trades every day.
  const brapiSymbols = isWeekend
    ? []
    : [...new Set(data.filter((r) => r.asset_class !== "crypto").map((r) => String(r.ticker)))]
  const cryptoSymbols = [
    ...new Set(
      data
        .filter((r) => r.asset_class === "crypto" && r.coingecko_id)
        .map((r) => String(r.ticker)),
    ),
  ]
  const brapiQuotes = await resolveQuotes(brapiSymbols, makeDeps("brapi"), "brapi")
  const cryptoQuotes = await resolveQuotes(cryptoSymbols, makeDeps("coingecko"), "coingecko")
  return json({
    brapiSymbols: brapiSymbols.length,
    cryptoSymbols: cryptoSymbols.length,
    quotes: brapiQuotes.length + cryptoQuotes.length,
  })
})
