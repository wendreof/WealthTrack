import { describe, expect, it } from "vitest"
import {
  ALERT_DEFAULT_THRESHOLDS,
  evaluateAlerts,
  isSendable,
  saoPauloDate,
  type AlertFacts,
  type AlertRuleInput,
} from "@/lib/alerts"

const emptyFacts: AlertFacts = {
  netWorth: null,
  dayResult: null,
  manualQuotes: [],
  positions: [],
  nextCharges: [],
}

function rule(overrides: Partial<AlertRuleInput> & Pick<AlertRuleInput, "type">): AlertRuleInput {
  return { threshold: null, enabled: true, last_sent_at: null, ...overrides }
}

describe("saoPauloDate", () => {
  it("formats instants in America/Sao_Paulo (UTC-3, no DST)", () => {
    expect(saoPauloDate(new Date("2026-06-15T12:00:00Z"))).toBe("2026-06-15")
    expect(saoPauloDate(new Date("2026-06-15T02:00:00Z"))).toBe("2026-06-14")
    expect(saoPauloDate(new Date("2026-01-01T03:00:00Z"))).toBe("2026-01-01")
  })
})

describe("isSendable", () => {
  const now = new Date("2026-06-15T12:00:00Z")

  it("is sendable when the rule never fired", () => {
    expect(isSendable({ last_sent_at: null }, now)).toBe(true)
  })

  it("is not sendable when it already fired today in São Paulo", () => {
    expect(isSendable({ last_sent_at: "2026-06-15T09:00:00Z" }, now)).toBe(false)
    expect(isSendable({ last_sent_at: "2026-06-15T05:00:00Z" }, now)).toBe(false)
  })

  it("is sendable again after the São Paulo day rolls over", () => {
    expect(isSendable({ last_sent_at: "2026-06-14T23:00:00Z" }, now)).toBe(true)
    expect(isSendable({ last_sent_at: "2026-06-15T01:00:00Z" }, now)).toBe(true)
  })
})

describe("evaluateAlerts — daily_summary", () => {
  const now = new Date("2026-06-15T12:00:00Z")

  it("fires with net worth and day result", () => {
    const alerts = evaluateAlerts(
      { ...emptyFacts, netWorth: "1500.50", dayResult: "-20" },
      [rule({ type: "daily_summary" })],
      now,
    )
    expect(alerts).toHaveLength(1)
    expect(alerts[0]!.title).toBe("Resumo do dia")
    expect(alerts[0]!.body).toContain("R$")
    expect(alerts[0]!.body).toContain("Patrimônio")
    expect(alerts[0]!.body).toContain("Resultado do dia")
  })

  it("fires with only the day result when net worth is missing", () => {
    const alerts = evaluateAlerts(
      { ...emptyFacts, dayResult: "10.25" },
      [rule({ type: "daily_summary" })],
      now,
    )
    expect(alerts).toHaveLength(1)
    expect(alerts[0]!.body).toContain("Resultado do dia")
    expect(alerts[0]!.body).not.toContain("Patrimônio")
  })

  it("does not fire when no facts exist", () => {
    expect(evaluateAlerts(emptyFacts, [rule({ type: "daily_summary" })], now)).toEqual([])
  })

  it("does not fire when the rule is disabled", () => {
    const alerts = evaluateAlerts(
      { ...emptyFacts, netWorth: "100" },
      [rule({ type: "daily_summary", enabled: false })],
      now,
    )
    expect(alerts).toEqual([])
  })

  it("does not fire twice on the same São Paulo day", () => {
    const alerts = evaluateAlerts(
      { ...emptyFacts, netWorth: "100" },
      [rule({ type: "daily_summary", last_sent_at: "2026-06-15T10:00:00Z" })],
      now,
    )
    expect(alerts).toEqual([])
  })

  it("fires when the rule row is absent (default enabled)", () => {
    const alerts = evaluateAlerts({ ...emptyFacts, netWorth: "100" }, [], now)
    expect(alerts.map((a) => a.type)).toEqual(["daily_summary"])
  })
})

describe("evaluateAlerts — stale_quote", () => {
  const now = new Date("2026-06-15T12:00:00Z")

  it("fires when a manual price is older than the 30-day default", () => {
    const alerts = evaluateAlerts(
      {
        ...emptyFacts,
        manualQuotes: [{ label: "PETR4", manualPriceAt: "2026-05-10T12:00:00Z" }],
      },
      [rule({ type: "stale_quote" })],
      now,
    )
    expect(alerts).toHaveLength(1)
    expect(alerts[0]!.body).toContain("PETR4")
    expect(alerts[0]!.body).toContain("30")
  })

  it("does not fire inside the window", () => {
    const alerts = evaluateAlerts(
      {
        ...emptyFacts,
        manualQuotes: [{ label: "PETR4", manualPriceAt: "2026-06-01T12:00:00Z" }],
      },
      [rule({ type: "stale_quote" })],
      now,
    )
    expect(alerts).toEqual([])
  })

  it("skips quotes without a timestamp (missing data never alerts)", () => {
    const alerts = evaluateAlerts(
      { ...emptyFacts, manualQuotes: [{ label: "PETR4", manualPriceAt: null }] },
      [rule({ type: "stale_quote" })],
      now,
    )
    expect(alerts).toEqual([])
  })

  it("honors a custom threshold from the rule", () => {
    const alerts = evaluateAlerts(
      {
        ...emptyFacts,
        manualQuotes: [{ label: "VALE3", manualPriceAt: "2026-06-08T12:00:00Z" }],
      },
      [rule({ type: "stale_quote", threshold: "7" })],
      now,
    )
    expect(alerts).toHaveLength(1)
    expect(alerts[0]!.body).toContain("7")
  })

  it("does not fire when there are no manual quotes", () => {
    expect(evaluateAlerts(emptyFacts, [rule({ type: "stale_quote" })], now)).toEqual([])
  })
})

describe("evaluateAlerts — concentration", () => {
  const now = new Date("2026-06-15T12:00:00Z")

  it("fires when one asset exceeds the 25% default", () => {
    const alerts = evaluateAlerts(
      {
        ...emptyFacts,
        positions: [
          { label: "PETR4", value: "70" },
          { label: "VALE3", value: "30" },
        ],
      },
      [rule({ type: "concentration" })],
      now,
    )
    expect(alerts).toHaveLength(1)
    expect(alerts[0]!.body).toContain("PETR4")
    expect(alerts[0]!.body).toContain("70,0%")
  })

  it("does not fire when the heaviest asset stays at the limit", () => {
    const alerts = evaluateAlerts(
      {
        ...emptyFacts,
        positions: [
          { label: "PETR4", value: "25" },
          { label: "VALE3", value: "25" },
          { label: "ITUB4", value: "25" },
          { label: "BBAS4", value: "25" },
        ],
      },
      [rule({ type: "concentration" })],
      now,
    )
    expect(alerts).toEqual([])
  })

  it("honors a custom threshold", () => {
    const alerts = evaluateAlerts(
      {
        ...emptyFacts,
        positions: [
          { label: "PETR4", value: "20" },
          { label: "VALE3", value: "80" },
        ],
      },
      [rule({ type: "concentration", threshold: "15" })],
      now,
    )
    expect(alerts).toHaveLength(1)
  })

  it("does not fire with an empty or zero portfolio", () => {
    expect(evaluateAlerts(emptyFacts, [rule({ type: "concentration" })], now)).toEqual([])
    expect(
      evaluateAlerts(
        { ...emptyFacts, positions: [{ label: "PETR4", value: "0" }] },
        [rule({ type: "concentration" })],
        now,
      ),
    ).toEqual([])
  })
})

describe("evaluateAlerts — due_soon", () => {
  const now = new Date("2026-06-15T12:00:00Z")

  it("fires for a charge within the 7-day default window", () => {
    const alerts = evaluateAlerts(
      { ...emptyFacts, nextCharges: [{ label: "Aluguel", date: "2026-06-20" }] },
      [rule({ type: "due_soon" })],
      now,
    )
    expect(alerts).toHaveLength(1)
    expect(alerts[0]!.body).toContain("Aluguel em 20/06")
  })

  it("includes a charge due today", () => {
    const alerts = evaluateAlerts(
      { ...emptyFacts, nextCharges: [{ label: "Cartão", date: "2026-06-15" }] },
      [rule({ type: "due_soon" })],
      now,
    )
    expect(alerts).toHaveLength(1)
  })

  it("ignores charges outside the window and past dates", () => {
    const alerts = evaluateAlerts(
      {
        ...emptyFacts,
        nextCharges: [
          { label: "Longe", date: "2026-07-10" },
          { label: "Vencido", date: "2026-06-10" },
        ],
      },
      [rule({ type: "due_soon" })],
      now,
    )
    expect(alerts).toEqual([])
  })

  it("honors a custom window from the rule", () => {
    const alerts = evaluateAlerts(
      { ...emptyFacts, nextCharges: [{ label: "Longe", date: "2026-07-10" }] },
      [rule({ type: "due_soon", threshold: "30" })],
      now,
    )
    expect(alerts).toHaveLength(1)
  })

  it("does not fire with no predicted charges", () => {
    expect(evaluateAlerts(emptyFacts, [rule({ type: "due_soon" })], now)).toEqual([])
  })
})

describe("evaluateAlerts — combination", () => {
  const now = new Date("2026-06-15T12:00:00Z")

  it("returns every triggered rule in a stable order", () => {
    const alerts = evaluateAlerts(
      {
        netWorth: "1000",
        dayResult: "5",
        manualQuotes: [{ label: "PETR4", manualPriceAt: "2026-01-01T12:00:00Z" }],
        positions: [
          { label: "ITUB4", value: "90" },
          { label: "PETR4", value: "10" },
        ],
        nextCharges: [{ label: "Aluguel", date: "2026-06-18" }],
      },
      [],
      now,
    )
    expect(alerts.map((a) => a.type)).toEqual([
      "daily_summary",
      "stale_quote",
      "concentration",
      "due_soon",
    ])
  })

  it("applies dedup independently per rule", () => {
    const alerts = evaluateAlerts(
      {
        ...emptyFacts,
        netWorth: "1000",
        nextCharges: [{ label: "Aluguel", date: "2026-06-18" }],
      },
      [
        rule({ type: "daily_summary", last_sent_at: "2026-06-15T11:00:00Z" }),
        rule({ type: "due_soon" }),
      ],
      now,
    )
    expect(alerts.map((a) => a.type)).toEqual(["due_soon"])
  })

  it("exposes the agreed default thresholds", () => {
    expect(ALERT_DEFAULT_THRESHOLDS).toEqual({
      stale_quote: 30,
      concentration: 25,
      due_soon: 7,
    })
  })
})
