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
  const token = await signUp(`rls-test-${stamp}@example.com`, "RlsCheck-2026!")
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

const insert = await rest(tokenA, "POST", "accounts", { name: "RLS check (delete me)" })
if (insert.status !== 201 || insert.rows.length !== 1) {
  throw new Error(`A insert failed: ${insert.status} ${JSON.stringify(insert.rows)}`)
}
const accountId = insert.rows[0].id

const readB = await rest(tokenB, "GET", `accounts?id=eq.${accountId}&select=id`)
const updateB = await rest(tokenB, "PATCH", `accounts?id=eq.${accountId}`, { name: "pwned" })
const deleteB = await rest(tokenB, "DELETE", `accounts?id=eq.${accountId}`)
const readA = await rest(tokenA, "GET", `accounts?id=eq.${accountId}&select=id,name`)
await rest(tokenA, "DELETE", `accounts?id=eq.${accountId}`)

// Market tables (Phase 3): readable by authenticated, writable only by the
// Edge Function service role — a user JWT must be refused on inserts.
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

const checks = [
  ["B cannot read A's row", readB.rows.length === 0],
  ["B cannot update A's row", updateB.rows.length === 0],
  ["B cannot delete A's row", deleteB.rows.length === 0],
  ["A still reads own row after B's attempts", readA.rows.length === 1 && readA.rows[0].name === "RLS check (delete me)"],
  ["authenticated cannot insert quote_cache (function-only writes)", [401, 403].includes(marketInsert.status)],
  ["authenticated cannot insert economic_series", [401, 403].includes(seriesInsert.status)],
  ["authenticated can read quote_cache", marketRead.status === 200],
  ["authenticated can read economic_series", seriesRead.status === 200],
]
let failed = false
for (const [name, ok] of checks) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`)
  if (!ok) failed = true
}
if (failed) process.exit(1)
console.log("RLS behavioral check passed against hosted stack.")
