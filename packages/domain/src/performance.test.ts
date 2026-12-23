import { describe, expect, test } from "vitest"
import { accumulateRateFactor, modifiedDietz } from "./performance"
import type { LedgerEntryInput } from "./portfolio"

let seq = 0
function entry(partial: Partial<LedgerEntryInput> & Pick<LedgerEntryInput, "type">): LedgerEntryInput {
  seq += 1
  return {
    id: `e${seq}`,
    assetId: "PETR4",
    occurredOn: "2026-01-01",
    quantity: "0",
    unitPrice: "0",
    fees: "0",
    ...partial,
  }
}

describe("modified Dietz (cost basis)", () => {
  test("gain telescopes to realized + income - fees over the full history", () => {
    const entries = [
      entry({ type: "buy", quantity: "10", unitPrice: "30", fees: "5", occurredOn: "2026-01-10" }),
      entry({ type: "dividend", netAmount: "20", occurredOn: "2026-02-05" }),
      entry({ type: "sell", quantity: "4", unitPrice: "35", fees: "2", occurredOn: "2026-06-01" }),
      entry({ type: "fee", netAmount: "10", occurredOn: "2026-06-10" }),
    ]
    const r = modifiedDietz(entries, "2026-01-01", "2026-06-30")
    expect(r.beginValue.toString()).toBe("0")
    expect(r.endValue.toString()).toBe("183")
    // +305 buy, -20 income, -138 sell proceeds, +10 standalone fee (paid from outside)
    expect(r.netFlows.toString()).toBe("157")
    expect(r.gain.toString()).toBe("26")
  })

  test("exact rate with a beginning value and a first-day flow", () => {
    const entries = [
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2025-12-01" }),
      entry({ type: "dividend", netAmount: "20", occurredOn: "2026-01-01" }),
    ]
    const r = modifiedDietz(entries, "2026-01-01", "2026-01-11")
    expect(r.beginValue.toString()).toBe("100")
    expect(r.endValue.toString()).toBe("100")
    expect(r.gain.toString()).toBe("20")
    expect(r.capitalBase.toString()).toBe("80")
    expect(r.rate?.toString()).toBe("0.25")
  })

  test("mid-window flows are time-weighted in the capital base", () => {
    const entries = [
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "sell", quantity: "4", unitPrice: "20", occurredOn: "2026-01-06" }),
    ]
    const r = modifiedDietz(entries, "2026-01-01", "2026-01-11")
    // Gain: end 60 - flows (100 - 80) = 40. Base: 0 + 100*1 - 80*0.5 = 60.
    expect(r.gain.toString()).toBe("40")
    expect(r.capitalBase.toString()).toBe("60")
  })

  test("rate is null with no capital base and on a zero-length window", () => {
    const empty = modifiedDietz([], "2026-01-01", "2026-01-11")
    expect(empty.rate).toBeNull()
    expect(empty.gain.toString()).toBe("0")

    const oneDay = modifiedDietz(
      [entry({ type: "buy", quantity: "1", unitPrice: "10" })],
      "2026-01-01",
      "2026-01-01",
    )
    expect(oneDay.rate).toBeNull()
  })

  test("a transfer pair straddling the window start does not throw", () => {
    const entries = [
      entry({ type: "transfer", transferPairId: "pair-1", occurredOn: "2026-01-30" }),
      entry({ type: "transfer", transferPairId: "pair-1", occurredOn: "2026-02-02" }),
    ]
    const r = modifiedDietz(entries, "2026-02-01", "2026-02-11")
    expect(r.netFlows.toString()).toBe("0")
    expect(r.gain.toString()).toBe("0")
  })

  test("income without netAmount uses quantity x price - fees; adjustment is a withdrawal", () => {
    const entries = [
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "dividend", quantity: "10", unitPrice: "2", fees: "1", occurredOn: "2026-01-02" }),
      entry({ type: "adjustment", netAmount: "3", occurredOn: "2026-01-03" }),
      entry({ type: "fee", fees: "4", occurredOn: "2026-01-04" }),
    ]
    const r = modifiedDietz(entries, "2026-01-01", "2026-01-11")
    // Flows: +100 buy, -19 dividend (20-1), -3 adjustment, +4 fee paid in.
    expect(r.netFlows.toString()).toBe("82")
    expect(r.gain.toString()).toBe("18")
  })

  test("bonus and split are not cash flows", () => {
    const entries = [
      entry({ type: "buy", quantity: "10", unitPrice: "10", occurredOn: "2026-01-01" }),
      entry({ type: "bonus", quantity: "5", occurredOn: "2026-01-03" }),
      entry({ type: "split", factor: "2", occurredOn: "2026-01-05" }),
    ]
    const r = modifiedDietz(entries, "2026-01-01", "2026-01-11")
    expect(r.netFlows.toString()).toBe("100")
    expect(r.endValue.toString()).toBe("100")
    expect(r.gain.toString()).toBe("0")
  })
})

describe("accumulated rate factor", () => {
  test("daily CDI compounds 1 + rate/100 over published days", () => {
    const r = accumulateRateFactor(
      [
        { day: "2026-01-01", value: "0.05" },
        { day: "2026-01-02", value: "0.05" },
      ],
      "2026-01-01",
      "2026-01-02",
      "daily",
    )
    expect(r.factor.toString()).toBe("1.00100025")
    expect(r.complete).toBe(true)
    expect(r.points).toBe(2)
  })

  test("a weekend gap is not incomplete", () => {
    const r = accumulateRateFactor(
      [
        { day: "2026-01-02", value: "0.05" },
        { day: "2026-01-05", value: "0.05" },
      ],
      "2026-01-02",
      "2026-01-05",
      "daily",
    )
    expect(r.complete).toBe(true)
  })

  test("a short holiday gap stays complete, a long interior gap does not", () => {
    const short = accumulateRateFactor(
      [
        { day: "2026-01-01", value: "0.05" },
        { day: "2026-01-07", value: "0.05" },
      ],
      "2026-01-01",
      "2026-01-07",
      "daily",
    )
    expect(short.complete).toBe(true)

    const long = accumulateRateFactor(
      [
        { day: "2026-01-01", value: "0.05" },
        { day: "2026-01-20", value: "0.05" },
      ],
      "2026-01-01",
      "2026-01-20",
      "daily",
    )
    expect(long.complete).toBe(false)
    expect(long.factor.toString()).toBe("1.00100025")
  })

  test("an edge gap larger than a week is incomplete, as is an empty window", () => {
    const edge = accumulateRateFactor(
      [{ day: "2026-01-10", value: "0.05" }],
      "2026-01-01",
      "2026-01-10",
      "daily",
    )
    expect(edge.complete).toBe(false)

    const empty = accumulateRateFactor([], "2026-01-01", "2026-01-31", "daily")
    expect(empty.complete).toBe(false)
    expect(empty.factor.toString()).toBe("1")
  })

  test("monthly IPCA compounds and flags a missing interior month", () => {
    const ok = accumulateRateFactor(
      [
        { day: "2026-01-01", value: "0.50" },
        { day: "2026-02-01", value: "0.25" },
      ],
      "2026-01-01",
      "2026-02-28",
      "monthly",
    )
    expect(ok.factor.toString()).toBe("1.0075125")
    expect(ok.complete).toBe(true)

    const missing = accumulateRateFactor(
      [
        { day: "2026-01-01", value: "0.50" },
        { day: "2026-03-01", value: "0.25" },
      ],
      "2026-01-01",
      "2026-03-31",
      "monthly",
    )
    expect(missing.complete).toBe(false)
  })
})
