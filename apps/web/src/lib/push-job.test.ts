import { describe, expect, it, vi } from "vitest"
import type { Alert, AlertRuleInput } from "./alerts"
import {
  aggregatePushMessage,
  base64UrlToBytes,
  bytesToBase64Url,
  deliverToSubscriptions,
  isJobAuthorized,
  nextChargeFacts,
  selectSendableRules,
  shouldPruneSubscription,
  vapidExportedKeys,
} from "./push-job"

const now = new Date("2026-06-15T12:00:00Z")

function rule(overrides: Partial<AlertRuleInput> = {}): AlertRuleInput {
  return { type: "daily_summary", threshold: null, enabled: true, last_sent_at: null, ...overrides }
}

describe("isJobAuthorized", () => {
  it("accepts a presented key that matches an expected secret", () => {
    expect(isJobAuthorized("job_secret_abc", ["other", "job_secret_abc"])).toBe(true)
  })

  it("rejects an empty presented key", () => {
    expect(isJobAuthorized("", ["job_secret_abc"])).toBe(false)
  })

  it("rejects a key that is not in the expected list", () => {
    expect(isJobAuthorized("job_secret_nope", ["job_secret_abc"])).toBe(false)
  })
})

describe("selectSendableRules — dedup window", () => {
  it("keeps rules that never fired", () => {
    expect(selectSendableRules([rule()], now)).toHaveLength(1)
  })

  it("drops rules already fired today in São Paulo", () => {
    const fired = rule({ last_sent_at: "2026-06-15T09:00:00Z" })
    expect(selectSendableRules([fired], now)).toHaveLength(0)
  })

  it("keeps rules whose last send was on a previous São Paulo day", () => {
    const fired = rule({ last_sent_at: "2026-06-15T02:00:00Z" })
    expect(selectSendableRules([fired], now)).toHaveLength(1)
  })

  it("drops disabled rules", () => {
    expect(selectSendableRules([rule({ enabled: false })], now)).toHaveLength(0)
  })
})

describe("aggregatePushMessage", () => {
  it("returns null when nothing fired", () => {
    expect(aggregatePushMessage([])).toBeNull()
  })

  it("wraps a single alert with the app title", () => {
    const alert: Alert = {
      type: "daily_summary",
      title: "Resumo do dia",
      body: "Patrimônio: R$ 1.000,00",
    }
    expect(aggregatePushMessage([alert])).toEqual({
      title: "WealthTrack",
      body: "Resumo do dia: Patrimônio: R$ 1.000,00",
    })
  })

  it("joins multiple alerts on separate lines in stable order", () => {
    const alerts: Alert[] = [
      { type: "daily_summary", title: "Resumo do dia", body: "Patrimônio: R$ 1.000,00" },
      { type: "due_soon", title: "Vencimentos próximos", body: "Em até 7 dias: NETFLIX em 18/06." },
    ]
    expect(aggregatePushMessage(alerts)?.body).toBe(
      "Resumo do dia: Patrimônio: R$ 1.000,00\nVencimentos próximos: Em até 7 dias: NETFLIX em 18/06.",
    )
  })
})

describe("shouldPruneSubscription", () => {
  it("prunes on HTTP 404", () => {
    expect(shouldPruneSubscription({ response: { status: 404 } })).toBe(true)
  })

  it("prunes on HTTP 410", () => {
    expect(shouldPruneSubscription({ response: { status: 410 } })).toBe(true)
  })

  it("prunes when the error reports a gone subscription", () => {
    expect(shouldPruneSubscription({ isGone: () => true })).toBe(true)
  })

  it("keeps the row on other failures", () => {
    expect(shouldPruneSubscription({ response: { status: 500 } })).toBe(false)
    expect(shouldPruneSubscription({ isGone: () => false, response: { status: 429 } })).toBe(false)
  })

  it("keeps the row for non-object errors", () => {
    expect(shouldPruneSubscription(null)).toBe(false)
    expect(shouldPruneSubscription("boom")).toBe(false)
  })
})

describe("deliverToSubscriptions — mocked send", () => {
  const subs = [
    { id: "s1", endpoint: "https://push/1", p256dh: "k1", auth: "a1" },
    { id: "s2", endpoint: "https://push/2", p256dh: "k2", auth: "a2" },
  ]

  it("counts every successful send", async () => {
    const send = vi.fn().mockResolvedValue(undefined)
    const prune = vi.fn().mockResolvedValue(undefined)
    const counts = await deliverToSubscriptions(subs, send, prune)
    expect(counts).toEqual({ sent: 2, pruned: 0 })
    expect(prune).not.toHaveBeenCalled()
  })

  it("prunes a subscription whose send fails with 410", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce({ response: { status: 410 } })
      .mockResolvedValue(undefined)
    const prune = vi.fn().mockResolvedValue(undefined)
    const counts = await deliverToSubscriptions(subs, send, prune)
    expect(counts).toEqual({ sent: 1, pruned: 1 })
    expect(prune).toHaveBeenCalledWith("s1")
  })

  it("reports non-dead failures without pruning", async () => {
    const send = vi.fn().mockRejectedValue({ response: { status: 500 } })
    const prune = vi.fn().mockResolvedValue(undefined)
    const onSendError = vi.fn()
    const counts = await deliverToSubscriptions(subs, send, prune, onSendError)
    expect(counts).toEqual({ sent: 0, pruned: 0 })
    expect(prune).not.toHaveBeenCalled()
    expect(onSendError).toHaveBeenCalledTimes(2)
  })
})

describe("base64url", () => {
  it("round-trips arbitrary bytes", () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i)
    expect(base64UrlToBytes(bytesToBase64Url(bytes))).toEqual(bytes)
  })

  it("uses the url-safe alphabet without padding", () => {
    expect(bytesToBase64Url(Uint8Array.from([0xfb, 0xff]))).toBe("-_8")
    expect(base64UrlToBytes("-_8")).toEqual(Uint8Array.from([0xfb, 0xff]))
  })
})

describe("vapidExportedKeys", () => {
  const pubBytes = Uint8Array.from([
    0x04,
    ...Array.from({ length: 32 }, (_, i) => i + 1),
    ...Array.from({ length: 32 }, (_, i) => i + 33),
  ])
  const privBytes = Uint8Array.from(Array.from({ length: 32 }, (_, i) => i + 65))
  const publicKey = bytesToBase64Url(pubBytes)
  const privateKey = bytesToBase64Url(privBytes)

  it("converts the raw keys to an EC P-256 JWK pair", () => {
    const keys = vapidExportedKeys(publicKey, privateKey)
    expect(keys.publicKey).toEqual({
      kty: "EC",
      crv: "P-256",
      x: bytesToBase64Url(pubBytes.subarray(1, 33)),
      y: bytesToBase64Url(pubBytes.subarray(33, 65)),
    })
    expect(keys.privateKey).toEqual({
      kty: "EC",
      crv: "P-256",
      d: bytesToBase64Url(privBytes),
      x: bytesToBase64Url(pubBytes.subarray(1, 33)),
      y: bytesToBase64Url(pubBytes.subarray(33, 65)),
    })
  })

  it("rejects a public key that is not an uncompressed point", () => {
    expect(() => vapidExportedKeys(bytesToBase64Url(Uint8Array.from([1, 2, 3])), privateKey)).toThrow(
      "invalid vapid public key",
    )
  })

  it("rejects a private key that is not 32 bytes", () => {
    expect(() => vapidExportedKeys(publicKey, bytesToBase64Url(Uint8Array.from([1, 2, 3])))).toThrow(
      "invalid vapid private key",
    )
  })
})

describe("nextChargeFacts", () => {
  it("returns nothing without rows", () => {
    expect(nextChargeFacts([])).toEqual([])
  })

  it("ignores positive streaks such as salary", () => {
    const rows = [
      { accountId: "a", description: "SALARIO", amount: "1000", postedDate: "2026-10-15" },
      { accountId: "a", description: "SALARIO", amount: "1000", postedDate: "2026-11-15" },
      { accountId: "a", description: "SALARIO", amount: "1000", postedDate: "2026-12-15" },
    ]
    expect(nextChargeFacts(rows)).toEqual([])
  })

  it("predicts one month after the last charge of a negative streak", () => {
    const rows = [
      { accountId: "a", description: "ENERGIA", amount: "-100", postedDate: "2026-10-15" },
      { accountId: "a", description: "ENERGIA", amount: "-100", postedDate: "2026-11-15" },
      { accountId: "a", description: "ENERGIA", amount: "-100", postedDate: "2026-12-15" },
    ]
    expect(nextChargeFacts(rows)).toEqual([{ label: "ENERGIA", date: "2027-01-15" }])
  })

  it("clamps the predicted day to the end of a shorter month", () => {
    const rows = [
      { accountId: "a", description: "ALUGUEL", amount: "-50", postedDate: "2025-11-30" },
      { accountId: "a", description: "ALUGUEL", amount: "-50", postedDate: "2025-12-31" },
      { accountId: "a", description: "ALUGUEL", amount: "-50", postedDate: "2026-01-31" },
    ]
    expect(nextChargeFacts(rows)).toEqual([{ label: "ALUGUEL", date: "2026-02-28" }])
  })

  it("predicts one month after the newest row across months", () => {
    const rows = [
      { accountId: "a", description: "INTERNET", amount: "-80", postedDate: "2026-10-20" },
      { accountId: "a", description: "INTERNET", amount: "-80", postedDate: "2026-11-19" },
      { accountId: "a", description: "INTERNET", amount: "-80", postedDate: "2026-12-21" },
    ]
    expect(nextChargeFacts(rows)).toEqual([{ label: "INTERNET", date: "2027-01-21" }])
  })
})
