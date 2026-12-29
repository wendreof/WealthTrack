import * as webpush from "jsr:@negrel/webpush"
import Decimal from "decimal.js"
import { z } from "npm:zod@^4.6.7"
import {
  evaluateAlerts,
  saoPauloDate,
  type Alert,
  type AlertFacts,
  type AlertRuleInput,
  type AlertType,
} from "../../../apps/web/src/lib/alerts.ts"
import { computeComposition, linkedAccountIds } from "../../../apps/web/src/lib/patrimonio.ts"
import {
  assetLabel,
  computeCarteira,
  periodTotals,
  type AssetRow,
  type EntryRow,
} from "../../../apps/web/src/lib/portfolio-view.ts"
import type { CachedQuote } from "../../../apps/web/src/lib/quotes-core.ts"
import {
  aggregatePushMessage,
  deliverToSubscriptions,
  isJobAuthorized,
  nextChargeFacts,
  selectSendableRules,
  vapidExportedKeys,
} from "../../../apps/web/src/lib/push-job.ts"
import { adminClient, expectedSecrets } from "../_shared/deps.ts"
import { json } from "../_shared/http.ts"

const PushBody = z.strictObject({})

interface SubRow {
  id: string
  user_id: string
  endpoint: string
  p256dh: string
  auth: string
}

interface RuleRow {
  user_id: string
  type: string
  threshold: string | number | null
  enabled: boolean
  last_sent_at: string | null
}

interface BankRow {
  account_id: string
  posted_date: string
  amount: string
  description: string
  transfer_pair_id: string | null
}

type Admin = ReturnType<typeof adminClient>

async function fetchBankTransactions(admin: Admin, userId: string): Promise<BankRow[]> {
  const pageSize = 1000
  const rows: BankRow[] = []
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin
      .from("bank_transactions")
      .select("account_id,posted_date,amount,description,transfer_pair_id")
      .eq("user_id", userId)
      .order("posted_date", { ascending: true })
      .range(offset, offset + pageSize - 1)
    if (error) throw new Error("bank_transactions unavailable")
    rows.push(...((data ?? []) as BankRow[]))
    if ((data ?? []).length < pageSize) break
  }
  return rows
}

async function gatherFacts(admin: Admin, userId: string, now: Date): Promise<AlertFacts> {
  const [assetsRes, entriesRes, accountsRes, otherRes, liabilitiesRes, manualRes, bankRows] =
    await Promise.all([
      admin
        .from("assets")
        .select(
          "id,ticker,name,asset_class,currency,price_mode,manual_price,coingecko_id,indexer,rate,maturity",
        )
        .eq("user_id", userId)
        .limit(1000),
      admin
        .from("ledger_entries")
        .select(
          "id,asset_id,entry_type,quantity,unit_price,fees,factor,net_amount,occurred_on,transfer_pair_id,account_id",
        )
        .eq("user_id", userId)
        .order("occurred_on", { ascending: true })
        .limit(1000),
      admin.from("accounts").select("id,opening_balance").eq("user_id", userId).limit(1000),
      admin.from("other_assets").select("id,value,updated_at").eq("user_id", userId).limit(1000),
      admin.from("liabilities").select("id,principal,updated_at").eq("user_id", userId).limit(1000),
      admin
        .from("assets")
        .select("id,ticker,name,manual_price_at")
        .eq("user_id", userId)
        .not("manual_price_at", "is", null)
        .limit(1000),
      fetchBankTransactions(admin, userId),
    ])
  if (
    assetsRes.error ||
    entriesRes.error ||
    accountsRes.error ||
    otherRes.error ||
    liabilitiesRes.error ||
    manualRes.error
  ) {
    throw new Error("facts unavailable")
  }

  const assets = (assetsRes.data ?? []) as AssetRow[]
  const entries = (entriesRes.data ?? []) as EntryRow[]
  const accounts = (accountsRes.data ?? []) as { id: string; opening_balance: string }[]
  const otherAssets = (otherRes.data ?? []) as { id: string; value: string; updated_at: string }[]
  const liabilities = (liabilitiesRes.data ?? []) as {
    id: string
    principal: string
    updated_at: string
  }[]

  const quotes = new Map<string, CachedQuote>()
  const expectedSource = new Map<string, string>()
  for (const asset of assets) {
    if (asset.price_mode === "market" && asset.ticker) {
      expectedSource.set(asset.ticker, asset.asset_class === "crypto" ? "coingecko" : "brapi")
    }
  }
  if (expectedSource.size > 0) {
    const { data, error } = await admin
      .from("quote_cache")
      .select("symbol,price,fetched_at,source")
      .in("symbol", [...expectedSource.keys()])
      .limit(1000)
    if (error) throw new Error("quotes unavailable")
    for (const row of (data ?? []) as {
      symbol: string
      price: string
      fetched_at: string
      source: string
    }[]) {
      const wanted = expectedSource.get(String(row.symbol))
      if (wanted !== undefined && String(row.source) !== wanted) continue
      quotes.set(String(row.symbol), {
        symbol: String(row.symbol),
        price: String(row.price),
        fetchedAt: String(row.fetched_at),
        source: String(row.source),
      })
    }
  }

  const rows = computeCarteira(assets, entries, quotes, null)
  let patrimony = new Decimal(0)
  const held = new Set<string>()
  const positions: { label: string; value: string }[] = []
  for (const row of rows) {
    const basis = row.marketValue ?? row.totalCost
    patrimony = patrimony.plus(basis)
    if (!row.quantity.isZero() && basis.greaterThan(0)) {
      held.add(row.asset.id)
      positions.push({ label: assetLabel(row.asset), value: basis.toString() })
    }
  }

  const manualQuotes = ((manualRes.data ?? []) as {
    id: string
    ticker: string | null
    name: string
    manual_price_at: string | null
  }[])
    .filter((row) => held.has(row.id))
    .map((row) => ({ label: row.ticker ?? row.name, manualPriceAt: row.manual_price_at }))

  const recurrenceRows = bankRows
    .filter((row) => row.transfer_pair_id === null)
    .map((row) => ({
      accountId: row.account_id,
      description: row.description,
      amount: row.amount,
      postedDate: row.posted_date,
    }))

  const hasData =
    entries.length > 0 ||
    accounts.length > 0 ||
    otherAssets.length > 0 ||
    liabilities.length > 0
  const composition = computeComposition({
    investments: patrimony,
    accounts: accounts.map((a) => ({ id: a.id, openingBalance: a.opening_balance })),
    bankRows: bankRows.map((r) => ({
      accountId: r.account_id,
      postedDate: r.posted_date,
      amount: r.amount,
    })),
    otherAssets: otherAssets.map((r) => ({ id: r.id, value: r.value, updatedAt: r.updated_at })),
    liabilities: liabilities.map((r) => ({
      id: r.id,
      value: r.principal,
      updatedAt: r.updated_at,
    })),
    linkedAccounts: linkedAccountIds(entries),
  })
  const today = saoPauloDate(now)

  return {
    netWorth: hasData ? composition.net.toString() : null,
    dayResult: entries.length > 0 ? periodTotals(entries, today, today).net.toString() : null,
    manualQuotes,
    positions,
    nextCharges: nextChargeFacts(recurrenceRows),
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405)

  const presented = req.headers.get("apikey") ?? ""
  const accepted = expectedSecrets()
  const jobSecret = Deno.env.get("PUSH_JOB_SECRET") ?? ""
  if (jobSecret.length > 0) accepted.push(jobSecret)
  if (!isJobAuthorized(presented, accepted)) {
    return json({ error: "unauthorized" }, 401)
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return json({ error: "invalid_body" }, 400)
  }
  if (!PushBody.safeParse(body).success) return json({ error: "invalid_body" }, 400)

  const subject = Deno.env.get("VAPID_SUBJECT") ?? ""
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY") ?? ""
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY") ?? ""
  if (!subject || !publicKey || !privateKey) return json({ error: "vapid_unconfigured" }, 500)

  let appServer: webpush.ApplicationServer
  try {
    const vapidKeys = await webpush.importVapidKeys(vapidExportedKeys(publicKey, privateKey), {
      extractable: false,
    })
    appServer = await webpush.ApplicationServer.new({
      contactInformation: subject,
      vapidKeys,
    })
  } catch {
    return json({ error: "vapid_invalid" }, 500)
  }

  const admin = adminClient()
  const now = new Date()

  const { data: ruleRows, error: rulesError } = await admin
    .from("alert_rules")
    .select("user_id,type,threshold,enabled,last_sent_at")
    .eq("enabled", true)
    .limit(1000)
  if (rulesError) return json({ error: "rules_unavailable" }, 500)

  const { data: subRows, error: subsError } = await admin
    .from("push_subscriptions")
    .select("id,user_id,endpoint,p256dh,auth")
    .limit(1000)
  if (subsError) return json({ error: "subscriptions_unavailable" }, 500)

  const rulesByUser = new Map<string, AlertRuleInput[]>()
  for (const row of (ruleRows ?? []) as RuleRow[]) {
    const rule: AlertRuleInput = {
      type: row.type as AlertType,
      threshold: row.threshold,
      enabled: row.enabled,
      last_sent_at: row.last_sent_at,
    }
    const list = rulesByUser.get(row.user_id)
    if (list) list.push(rule)
    else rulesByUser.set(row.user_id, [rule])
  }
  const subsByUser = new Map<string, SubRow[]>()
  for (const row of (subRows ?? []) as SubRow[]) {
    const list = subsByUser.get(row.user_id)
    if (list) list.push(row)
    else subsByUser.set(row.user_id, [row])
  }

  let rulesEvaluated = 0
  let messagesSent = 0
  let subscriptionsPruned = 0

  const userIds = [...subsByUser.keys()].filter((id) => rulesByUser.has(id)).sort()
  for (const userId of userIds) {
    const userRules = rulesByUser.get(userId) ?? []
    const sendable = selectSendableRules(userRules, now)
    if (sendable.length === 0) continue

    let facts: AlertFacts
    try {
      facts = await gatherFacts(admin, userId, now)
    } catch {
      console.error("push: facts unavailable", { userId })
      continue
    }

    const alerts: Alert[] = evaluateAlerts(facts, userRules, now)
    rulesEvaluated += sendable.length
    if (alerts.length === 0) continue
    const payload = aggregatePushMessage(alerts)
    if (!payload) continue
    const message = JSON.stringify(payload)

    const counts = await deliverToSubscriptions(
      subsByUser.get(userId) ?? [],
      async (sub) => {
        const subscriber = appServer.subscribe({
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        })
        await subscriber.pushTextMessage(message, {})
      },
      async (id) => {
        const { error } = await admin.from("push_subscriptions").delete().eq("id", id)
        if (error) console.error("push: prune failed", { userId })
      },
      () => console.error("push: send failed", { userId }),
    )
    messagesSent += counts.sent
    subscriptionsPruned += counts.pruned

    if (counts.sent > 0) {
      const fired = [...new Set(alerts.map((alert) => alert.type))]
      const { error } = await admin
        .from("alert_rules")
        .update({ last_sent_at: now.toISOString() })
        .eq("user_id", userId)
        .in("type", fired)
      if (error) console.error("push: last_sent_at update failed", { userId })
    }
  }

  return json({ rulesEvaluated, messagesSent, subscriptionsPruned })
})
