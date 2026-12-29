// Behavioral RLS check against the hosted Supabase REST API — no Docker needed.
// Creates two throwaway users (or signs in with TEST_A_*/TEST_B_* env vars),
// inserts a row as A, then asserts B can neither read, update nor delete it.
//
// Usage:
//   node scripts/rls-check.mjs
// If hosted email confirmation blocks auto-signup, create two accounts in the
// app first, then:
//   $env:TEST_A_EMAIL="a@..."; $env:TEST_A_PASSWORD="..."; $env:TEST_B_EMAIL="b@..."; $env:TEST_B_PASSWORD="..."; node scripts/rls-check.mjs
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, resolve } from "node:path"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const envText = readFileSync(resolve(root, "apps/web/.env.local"), "utf8")
const env = Object.fromEntries(
  envText
    .split(/\r?\n/)
    .filter((line) => line.includes("="))
    .map((line) => {
      const i = line.indexOf("=")
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()]
    }),
)
const url = env.VITE_SUPABASE_URL
const anon = env.VITE_SUPABASE_ANON_KEY
if (!url || !anon) throw new Error("Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in apps/web/.env.local")

async function auth(email, password) {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anon, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  })
  const body = await res.json()
  return body.access_token ?? null
}

async function signUp(email, password) {
  const res = await fetch(`${url}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: anon, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  })
  const body = await res.json()
  if (!body.access_token) {
    console.error(`signup failed: ${res.status} ${body.error_code ?? body.msg ?? "no session"}`)
  }
  return body.access_token ?? null
}

async function getToken(envPrefix, label) {
  const email = process.env[`${envPrefix}_EMAIL`]
  const password = process.env[`${envPrefix}_PASSWORD`]
  if (email && password) {
    const token = await auth(email, password)
    if (!token) throw new Error(`${label}: env credentials rejected`)
    return token
  }
  const stamp = `${Date.now()}-${label.toLowerCase()}`
  const token = await signUp(`rls-test-${stamp}@wealthtrack.dev`, "RlsCheck-2026!")
  if (!token) {
    throw new Error(
      `${label}: signup returned no session (email confirmation likely on).\nCreate two accounts in the app, then re-run with TEST_A_EMAIL/TEST_A_PASSWORD and TEST_B_EMAIL/TEST_B_PASSWORD set.`,
    )
  }
  return token
}

async function rest(token, method, path, body) {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: anon,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  return { status: res.status, rows: text ? JSON.parse(text) : [] }
}

const tokenA = await getToken("TEST_A", "A")
const tokenB = await getToken("TEST_B", "B")

// RLS with check (auth.uid() = user_id) needs user_id in the payload — it is
// never inferred server-side. Decode it from the JWT sub claim.
function uid(token) {
  const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))
  return payload.sub
}
const uidA = uid(tokenA)

const insert = await rest(tokenA, "POST", "accounts", { name: "RLS check (delete me)", user_id: uidA })
if (insert.status !== 201 || insert.rows.length !== 1) {
  throw new Error(`A insert failed: ${insert.status} ${JSON.stringify(insert.rows)}`)
}
const accountId = insert.rows[0].id

const readB = await rest(tokenB, "GET", `accounts?id=eq.${accountId}&select=id`)
const updateB = await rest(tokenB, "PATCH", `accounts?id=eq.${accountId}`, { name: "pwned" })
const deleteB = await rest(tokenB, "DELETE", `accounts?id=eq.${accountId}`)
const readA = await rest(tokenA, "GET", `accounts?id=eq.${accountId}&select=id,name`)
await rest(tokenA, "DELETE", `accounts?id=eq.${accountId}`)

// Market tables (Phase 3): quote_cache readable by authenticated, writable
// only by the Edge Function service role. economic_series additionally allows
// authenticated upserts for browser-direct BCB ingestion (#19 exception).
const marketInsert = await rest(tokenA, "POST", "quote_cache", {
  symbol: "RLSCHECK",
  source: "brapi",
  price: "12.34",
  fetched_at: new Date().toISOString(),
})
const seriesInsert = await rest(tokenA, "POST", "economic_series", {
  code: 999999,
  day: "2026-01-01",
  value: "1.0",
})
const marketRead = await rest(tokenA, "GET", "quote_cache?select=symbol&limit=1")
const seriesRead = await rest(tokenA, "GET", "economic_series?select=code&limit=1")

// Phase 4 (#29): personal bank tables — owner-only RLS + integrity guards.
const stamp4 = `${Date.now()}-p4`
const acct4 = await rest(tokenA, "POST", "accounts", { name: "RLS check bank (delete me)", type: "bank", user_id: uidA })
const acct4Id = acct4.rows?.[0]?.id
if (!acct4Id) throw new Error(`A bank account insert failed: ${acct4.status}`)

const catTransfer = await rest(tokenA, "POST", "categories", { name: `RLS transfer ${stamp4}`, kind: "transfer", user_id: uidA })
const catExpense = await rest(tokenA, "POST", "categories", { name: `RLS expense ${stamp4}`, kind: "expense", user_id: uidA })
const catTransferId = catTransfer.rows?.[0]?.id
const catExpenseId = catExpense.rows?.[0]?.id
if (!catTransferId || !catExpenseId) {
  throw new Error(`A category insert failed: ${catTransfer.status}/${catExpense.status}`)
}

const seedRpc = await rest(tokenA, "POST", "rpc/ensure_default_categories", {})
const seedRpcAgain = await rest(tokenA, "POST", "rpc/ensure_default_categories", {})

const tx = await rest(tokenA, "POST", "bank_transactions", {
  user_id: uidA,
  account_id: acct4Id,
  posted_date: "2026-12-01",
  amount: "-10.00",
  description: "RLS check",
  category_id: catExpenseId,
  import_hash: `rls-check-${stamp4}`,
})
const txId = tx.rows?.[0]?.id
if (!txId) throw new Error(`A bank transaction insert failed: ${tx.status} ${JSON.stringify(tx.rows)}`)

const txDup = await rest(tokenA, "POST", "bank_transactions", {
  user_id: uidA,
  account_id: acct4Id,
  posted_date: "2026-12-02",
  amount: "-10.00",
  description: "RLS check dup",
  import_hash: `rls-check-${stamp4}`,
})
const txReadB = await rest(tokenB, "GET", `bank_transactions?id=eq.${txId}&select=id`)
const txUpdateB = await rest(tokenB, "PATCH", `bank_transactions?id=eq.${txId}`, { description: "pwned" })
const txDeleteB = await rest(tokenB, "DELETE", `bank_transactions?id=eq.${txId}`)
const txReadA = await rest(tokenA, "GET", `bank_transactions?id=eq.${txId}&select=id,description`)

const txBadCat = await rest(tokenA, "POST", "bank_transactions", {
  user_id: uidA,
  account_id: acct4Id,
  posted_date: "2026-12-03",
  amount: "5.00",
  description: "RLS check bad pair",
  category_id: catExpenseId,
  transfer_pair_id: crypto.randomUUID(),
  import_hash: `rls-check-badpair-${stamp4}`,
})
const txGoodPair = await rest(tokenA, "POST", "bank_transactions", {
  user_id: uidA,
  account_id: acct4Id,
  posted_date: "2026-12-03",
  amount: "5.00",
  description: "RLS check good pair",
  category_id: catTransferId,
  transfer_pair_id: crypto.randomUUID(),
  import_hash: `rls-check-goodpair-${stamp4}`,
})

const otherAsset = await rest(tokenA, "POST", "other_assets", {
  user_id: uidA,
  name: "RLS check asset (delete me)",
  value: "1000.00",
  kind: "other",
})
const otherAssetB = await rest(tokenB, "GET", `other_assets?id=eq.${otherAsset.rows?.[0]?.id}&select=id`)

const liability = await rest(tokenA, "POST", "liabilities", {
  user_id: uidA,
  name: "RLS check liability (delete me)",
  principal: "500.00",
  kind: "loan",
})
const liabilityB = await rest(tokenB, "GET", `liabilities?id=eq.${liability.rows?.[0]?.id}&select=id`)

const batch = await rest(tokenA, "POST", "import_batches", {
  user_id: uidA,
  account_id: acct4Id,
  format: "csv",
  file_name: "rls-check.csv",
  file_hash: `rls-check-file-${stamp4}`,
  total_rows: 1,
  imported_rows: 1,
})
const batchB = await rest(tokenB, "GET", `import_batches?id=eq.${batch.rows?.[0]?.id}&select=id`)

// Phase 5 (#43): push subscriptions (endpoint is a credential) + alert rules —
// owner-only RLS, one rule row per (user, type).
const stamp5 = `${Date.now()}-p5`
const sub = await rest(tokenA, "POST", "push_subscriptions", {
  user_id: uidA,
  endpoint: `https://push.example.com/${stamp5}`,
  p256dh: "rls-p256dh",
  auth: "rls-auth",
})
const subId = sub.rows?.[0]?.id
if (!subId) throw new Error(`A push subscription insert failed: ${sub.status} ${JSON.stringify(sub.rows)}`)
const subB = await rest(tokenB, "GET", `push_subscriptions?id=eq.${subId}&select=id`)
const subUpdateB = await rest(tokenB, "PATCH", `push_subscriptions?id=eq.${subId}`, { p256dh: "pwned" })
const subReadA = await rest(tokenA, "GET", `push_subscriptions?id=eq.${subId}&select=id`)

const rule = await rest(tokenA, "POST", "alert_rules", {
  user_id: uidA,
  type: "stale_quote",
  threshold: "30",
})
const ruleId = rule.rows?.[0]?.id
if (!ruleId) throw new Error(`A alert_rules insert failed: ${rule.status} ${JSON.stringify(rule.rows)}`)
const ruleB = await rest(tokenB, "GET", `alert_rules?id=eq.${ruleId}&select=id`)
const ruleDup = await rest(tokenA, "POST", "alert_rules", { user_id: uidA, type: "stale_quote" })
const ruleBadType = await rest(tokenA, "POST", "alert_rules", { user_id: uidA, type: "not_a_rule" })

// Phase 5 (#49): LGPD account deletion — seed a throwaway user across every
// personal table, run rpc/delete_account, then prove zero residue: the stale
// JWT reads nothing, cannot recreate rows under the old user id, and the
// password no longer signs in. Signup needs a session; if hosted email
// confirmation blocks it, set TEST_C_EMAIL/TEST_C_PASSWORD (recreate that
// account before each run — this section deletes it).
const cEmail = process.env.TEST_C_EMAIL || `rls-test-${Date.now()}-c@wealthtrack.dev`
const cPassword = process.env.TEST_C_PASSWORD || "RlsCheck-2026!"
let tokenC
if (process.env.TEST_C_EMAIL) {
  tokenC = await auth(cEmail, cPassword)
  if (!tokenC) {
    throw new Error("C: env credentials rejected — recreate the TEST_C account, it is deleted by this check")
  }
} else {
  tokenC = await signUp(cEmail, cPassword)
  if (!tokenC) {
    throw new Error(
      "C: signup returned no session (email confirmation likely on).\nCreate an account in the app, then re-run with TEST_C_EMAIL/TEST_C_PASSWORD set.",
    )
  }
}
const uidC = uid(tokenC)

const personalTables = [
  "profiles",
  "accounts",
  "assets",
  "ledger_entries",
  "categories",
  "bank_transactions",
  "import_batches",
  "other_assets",
  "liabilities",
  "push_subscriptions",
  "alert_rules",
]

const acctC = await rest(tokenC, "POST", "accounts", { name: "RLS delete (me)", type: "bank", user_id: uidC })
const acctCId = acctC.rows?.[0]?.id
if (!acctCId) throw new Error(`C account insert failed: ${acctC.status} ${JSON.stringify(acctC.rows)}`)

const assetC = await rest(tokenC, "POST", "assets", { name: "RLS delete asset", asset_class: "other", user_id: uidC })
const assetCId = assetC.rows?.[0]?.id
if (!assetCId) throw new Error(`C asset insert failed: ${assetC.status} ${JSON.stringify(assetC.rows)}`)

const ledgerC = await rest(tokenC, "POST", "ledger_entries", {
  user_id: uidC,
  asset_id: assetCId,
  account_id: acctCId,
  entry_type: "buy",
  quantity: "1",
  unit_price: "10.00",
  occurred_on: "2026-12-01",
})
const ledgerCId = ledgerC.rows?.[0]?.id
if (!ledgerCId) throw new Error(`C ledger insert failed: ${ledgerC.status} ${JSON.stringify(ledgerC.rows)}`)

const catC = await rest(tokenC, "POST", "categories", { name: `RLS delete cat ${Date.now()}`, kind: "expense", user_id: uidC })
const catCId = catC.rows?.[0]?.id
if (!catCId) throw new Error(`C category insert failed: ${catC.status} ${JSON.stringify(catC.rows)}`)

const txC = await rest(tokenC, "POST", "bank_transactions", {
  user_id: uidC,
  account_id: acctCId,
  posted_date: "2026-12-01",
  amount: "-1.00",
  description: "RLS delete",
  category_id: catCId,
  import_hash: `rls-del-${Date.now()}`,
})
const txCId = txC.rows?.[0]?.id
if (!txCId) throw new Error(`C bank transaction insert failed: ${txC.status} ${JSON.stringify(txC.rows)}`)

const batchC = await rest(tokenC, "POST", "import_batches", {
  user_id: uidC,
  account_id: acctCId,
  format: "csv",
  file_name: "rls-delete.csv",
  file_hash: `rls-del-file-${Date.now()}`,
  total_rows: 1,
  imported_rows: 1,
})
const batchCId = batchC.rows?.[0]?.id
if (!batchCId) throw new Error(`C import batch insert failed: ${batchC.status} ${JSON.stringify(batchC.rows)}`)

const otherC = await rest(tokenC, "POST", "other_assets", { user_id: uidC, name: "RLS delete other", value: "1.00", kind: "other" })
const otherCId = otherC.rows?.[0]?.id
if (!otherCId) throw new Error(`C other asset insert failed: ${otherC.status} ${JSON.stringify(otherC.rows)}`)

const liabC = await rest(tokenC, "POST", "liabilities", { user_id: uidC, name: "RLS delete liability", principal: "1.00", kind: "loan" })
const liabCId = liabC.rows?.[0]?.id
if (!liabCId) throw new Error(`C liability insert failed: ${liabC.status} ${JSON.stringify(liabC.rows)}`)

const subC = await rest(tokenC, "POST", "push_subscriptions", {
  user_id: uidC,
  endpoint: `https://push.example.com/del-${Date.now()}`,
  p256dh: "del-p256dh",
  auth: "del-auth",
})
const subCId = subC.rows?.[0]?.id
if (!subCId) throw new Error(`C push subscription insert failed: ${subC.status} ${JSON.stringify(subC.rows)}`)

const ruleC = await rest(tokenC, "POST", "alert_rules", { user_id: uidC, type: "stale_quote", threshold: "30" })
const ruleCId = ruleC.rows?.[0]?.id
if (!ruleCId) throw new Error(`C alert rule insert failed: ${ruleC.status} ${JSON.stringify(ruleC.rows)}`)

const deletionChecks = []
for (const table of personalTables) {
  const before = await rest(tokenC, "GET", `${table}?select=user_id&user_id=eq.${uidC}`)
  deletionChecks.push([`seeded: ${table} has rows for the doomed user`, before.status === 200 && before.rows.length >= 1])
}

const rpcAnon = await fetch(`${url}/rest/v1/rpc/delete_account`, {
  method: "POST",
  headers: { apikey: anon, "Content-Type": "application/json" },
  body: "{}",
})
deletionChecks.push(["anon cannot execute delete_account", [401, 403].includes(rpcAnon.status)])

const deleteRpc = await rest(tokenC, "POST", "rpc/delete_account", {})
deletionChecks.push(["delete_account rpc succeeds", [200, 204].includes(deleteRpc.status)])

for (const table of personalTables) {
  const after = await rest(tokenC, "GET", `${table}?select=user_id&user_id=eq.${uidC}`)
  deletionChecks.push([`deleted: ${table} has zero residue rows`, after.status === 200 && after.rows.length === 0])
}

const ghost = await rest(tokenC, "POST", "accounts", { name: "ghost", user_id: uidC })
deletionChecks.push(["stale JWT cannot recreate rows under the old user id", ghost.status >= 400])

const loginAfter = await auth(cEmail, cPassword)
deletionChecks.push(["deleted account can no longer sign in", loginAfter === null])

// Cleanup (after the outcomes above are captured).
await rest(tokenA, "DELETE", `push_subscriptions?id=eq.${subId}`)
await rest(tokenA, "DELETE", `alert_rules?id=eq.${ruleId}`)
await rest(tokenA, "DELETE", `bank_transactions?account_id=eq.${acct4Id}`)
await rest(tokenA, "DELETE", `import_batches?id=eq.${batch.rows?.[0]?.id}`)
await rest(tokenA, "DELETE", `other_assets?id=eq.${otherAsset.rows?.[0]?.id}`)
await rest(tokenA, "DELETE", `liabilities?id=eq.${liability.rows?.[0]?.id}`)
await rest(tokenA, "DELETE", `categories?id=eq.${catTransferId}`)
await rest(tokenA, "DELETE", `categories?id=eq.${catExpenseId}`)
await rest(tokenA, "DELETE", `accounts?id=eq.${acct4Id}`)

const checks = [
  ["B cannot read A's row", readB.rows.length === 0],
  ["B cannot update A's row", updateB.rows.length === 0],
  ["B cannot delete A's row", deleteB.rows.length === 0],
  ["A still reads own row after B's attempts", readA.rows.length === 1 && readA.rows[0].name === "RLS check (delete me)"],
  ["authenticated cannot insert quote_cache (function-only writes)", [401, 403].includes(marketInsert.status)],
  ["authenticated can insert economic_series (BCB browser ingestion, #19)", [201, 409].includes(seriesInsert.status)],
  ["authenticated can read quote_cache", marketRead.status === 200],
  ["authenticated can read economic_series", seriesRead.status === 200],
  ["B cannot read A's bank transaction", txReadB.rows.length === 0],
  ["B cannot update A's bank transaction", txUpdateB.rows.length === 0],
  ["B cannot delete A's bank transaction", txDeleteB.rows.length === 0],
  ["A still reads own bank transaction", txReadA.rows.length === 1 && txReadA.rows[0].description === "RLS check"],
  ["duplicate import_hash refused", txDup.status === 409],
  ["transfer_pair_id with non-transfer category refused", txBadCat.status === 400],
  ["transfer_pair_id with transfer category accepted", txGoodPair.status === 201],
  ["ensure_default_categories returns a count", seedRpc.status === 200 && typeof seedRpc.rows === "number"],
  ["ensure_default_categories idempotent on second call", seedRpcAgain.rows === 0],
  ["A can insert other_assets", otherAsset.status === 201],
  ["B cannot read A's other_assets", otherAssetB.rows.length === 0],
  ["A can insert liabilities", liability.status === 201],
  ["B cannot read A's liabilities", liabilityB.rows.length === 0],
  ["A can insert import_batches", batch.status === 201],
  ["B cannot read A's import_batches", batchB.rows.length === 0],
  ["A can insert push_subscriptions", sub.status === 201],
  ["B cannot read A's push subscription", subB.rows.length === 0],
  ["B cannot update A's push subscription", subUpdateB.rows.length === 0],
  ["A still reads own push subscription", subReadA.rows.length === 1],
  ["A can insert alert_rules", rule.status === 201],
  ["B cannot read A's alert rule", ruleB.rows.length === 0],
  ["duplicate alert_rules (user, type) refused", ruleDup.status === 409],
  ["invalid alert_rules type refused", [400, 403].includes(ruleBadType.status)],
  ...deletionChecks,
]
let failed = false
for (const [name, ok] of checks) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`)
  if (!ok) failed = true
}
if (failed) process.exit(1)
console.log("RLS behavioral check passed against hosted stack.")
