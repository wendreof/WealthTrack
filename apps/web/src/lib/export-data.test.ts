import { describe, expect, it } from "vitest"
import { buildExportPayload, EXPORT_TABLES } from "./export-data"

describe("buildExportPayload", () => {
  it("includes every export table, defaulting missing ones to empty lists", () => {
    const payload = buildExportPayload({ assets: [{ id: "a1" }] }, new Date("2026-12-28T12:00:00Z"))
    expect(Object.keys(payload.data).sort()).toEqual([...EXPORT_TABLES].sort())
    expect(payload.data.assets).toEqual([{ id: "a1" }])
    for (const table of EXPORT_TABLES) {
      if (table !== "assets") expect(payload.data[table]).toEqual([])
    }
  })

  it("records the export timestamp as an ISO string", () => {
    const payload = buildExportPayload({}, new Date("2026-12-28T12:00:00Z"))
    expect(payload.exported_at).toBe("2026-12-28T12:00:00.000Z")
  })

  it("keeps row contents untouched", () => {
    const rows = { alert_rules: [{ type: "daily_summary", enabled: true }] }
    const payload = buildExportPayload(rows, new Date(0))
    expect(payload.data.alert_rules).toEqual(rows.alert_rules)
  })

  it("produces JSON-serializable output", () => {
    const payload = buildExportPayload({ bank_transactions: [{ amount: "-10.00" }] }, new Date(0))
    const parsed = JSON.parse(JSON.stringify(payload)) as typeof payload
    expect(parsed.data.bank_transactions).toEqual([{ amount: "-10.00" }])
    expect(EXPORT_TABLES).toContain("bank_transactions")
  })
})
