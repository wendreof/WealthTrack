import {
  detectRecurring,
  normalizeRecurrenceDescription,
  type RecurrenceRow,
} from "@wealthtrack/imports"
import { isSendable, type Alert, type AlertRuleInput, type NextChargeFact } from "./alerts.ts"

export interface PushPayload {
  title: string
  body: string
}

export interface PushSubscriptionRow {
  id: string
  endpoint: string
  p256dh: string
  auth: string
}

export interface DeliveryCounts {
  sent: number
  pruned: number
}

export interface ExportedVapidKeys {
  publicKey: JsonWebKey
  privateKey: JsonWebKey
}

export function isJobAuthorized(presented: string, expected: readonly string[]): boolean {
  return presented.length > 0 && expected.includes(presented)
}

export function selectSendableRules(
  rules: readonly AlertRuleInput[],
  now: Date,
): AlertRuleInput[] {
  return rules.filter((rule) => rule.enabled && isSendable(rule, now))
}

export function aggregatePushMessage(alerts: readonly Alert[]): PushPayload | null {
  if (alerts.length === 0) return null
  return {
    title: "WealthTrack",
    body: alerts.map((alert) => `${alert.title}: ${alert.body}`).join("\n"),
  }
}

export function shouldPruneSubscription(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false
  const candidate = error as { isGone?: () => unknown; response?: { status?: unknown } }
  if (typeof candidate.isGone === "function") {
    try {
      if (candidate.isGone()) return true
    } catch {
      return false
    }
  }
  return candidate.response?.status === 404 || candidate.response?.status === 410
}

export async function deliverToSubscriptions(
  subscriptions: readonly PushSubscriptionRow[],
  send: (sub: PushSubscriptionRow) => Promise<void>,
  prune: (id: string) => Promise<void>,
  onSendError?: (sub: PushSubscriptionRow, error: unknown) => void,
): Promise<DeliveryCounts> {
  let sent = 0
  let pruned = 0
  for (const sub of subscriptions) {
    try {
      await send(sub)
      sent += 1
    } catch (error) {
      if (shouldPruneSubscription(error)) {
        await prune(sub.id)
        pruned += 1
      } else {
        onSendError?.(sub, error)
      }
    }
  }
  return { sent, pruned }
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/")
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function vapidExportedKeys(publicKey: string, privateKey: string): ExportedVapidKeys {
  const pub = base64UrlToBytes(publicKey)
  if (pub.length !== 65 || pub[0] !== 0x04) throw new Error("invalid vapid public key")
  const priv = base64UrlToBytes(privateKey)
  if (priv.length !== 32) throw new Error("invalid vapid private key")
  const x = bytesToBase64Url(pub.subarray(1, 33))
  const y = bytesToBase64Url(pub.subarray(33, 65))
  const d = bytesToBase64Url(priv)
  return {
    publicKey: { kty: "EC", crv: "P-256", x, y },
    privateKey: { kty: "EC", crv: "P-256", d, x, y },
  }
}

function addOneMonth(isoDate: string): string {
  const year = Number(isoDate.slice(0, 4))
  const month = Number(isoDate.slice(5, 7))
  const day = Number(isoDate.slice(8, 10))
  const nextMonth = month + 1
  const nextYear = nextMonth > 12 ? year + 1 : year
  const targetMonth = nextMonth > 12 ? nextMonth - 12 : nextMonth
  const daysInTarget = new Date(Date.UTC(nextYear, targetMonth, 0)).getUTCDate()
  const dd = String(Math.min(day, daysInTarget)).padStart(2, "0")
  const mm = String(targetMonth).padStart(2, "0")
  return `${nextYear}-${mm}-${dd}`
}

export function nextChargeFacts(rows: readonly RecurrenceRow[]): NextChargeFact[] {
  const facts: NextChargeFact[] = []
  for (const suggestion of detectRecurring(rows)) {
    if (!suggestion.typicalAmount.startsWith("-")) continue
    let last = ""
    for (const row of rows) {
      const amount = Number(row.amount)
      if (!Number.isFinite(amount) || amount === 0) continue
      const norm = normalizeRecurrenceDescription(row.description)
      if (norm.length === 0) continue
      const sign = amount < 0 ? "-" : "+"
      if (`${sign}|${norm}` !== suggestion.key) continue
      if (row.postedDate > last) last = row.postedDate
    }
    if (last.length === 10) facts.push({ label: suggestion.description, date: addOneMonth(last) })
  }
  return facts
}
