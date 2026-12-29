import { describe, expect, it } from "vitest"
import { thresholdOf } from "./alerts"
import {
  alertRulePayload,
  serializeThreshold,
  thresholdForInput,
} from "./alert-rules"

describe("serializeThreshold", () => {
  it("normalizes positive numbers to plain decimal strings", () => {
    expect(serializeThreshold("30")).toBe("30")
    expect(serializeThreshold(" 25 ")).toBe("25")
    expect(serializeThreshold("7.5")).toBe("7.5")
  })

  it("returns null for empty, invalid or non-positive input", () => {
    expect(serializeThreshold("")).toBeNull()
    expect(serializeThreshold("   ")).toBeNull()
    expect(serializeThreshold("abc")).toBeNull()
    expect(serializeThreshold("0")).toBeNull()
    expect(serializeThreshold("-5")).toBeNull()
    expect(serializeThreshold("NaN")).toBeNull()
  })
})

describe("thresholdForInput", () => {
  it("maps stored thresholds back to input strings", () => {
    expect(thresholdForInput("30.0000")).toBe("30")
    expect(thresholdForInput(25)).toBe("25")
    expect(thresholdForInput("7.5")).toBe("7.5")
  })

  it("returns an empty string for null and unusable values", () => {
    expect(thresholdForInput(null)).toBe("")
    expect(thresholdForInput(undefined)).toBe("")
    expect(thresholdForInput(0)).toBe("")
    expect(thresholdForInput(-1)).toBe("")
  })

  it("round-trips through serializeThreshold", () => {
    expect(thresholdForInput(serializeThreshold("30"))).toBe("30")
    expect(thresholdForInput(serializeThreshold("7.5"))).toBe("7.5")
  })
})

describe("alertRulePayload", () => {
  it("carries user_id for the RLS with check", () => {
    expect(alertRulePayload("user-1", "stale_quote", "30", true)).toEqual({
      user_id: "user-1",
      type: "stale_quote",
      threshold: "30",
      enabled: true,
    })
  })

  it("keeps the threshold when the rule is toggled off", () => {
    expect(alertRulePayload("user-1", "concentration", "25", false)).toEqual({
      user_id: "user-1",
      type: "concentration",
      threshold: "25",
      enabled: false,
    })
  })

  it("stores a null threshold for rules without one", () => {
    expect(alertRulePayload("user-1", "daily_summary", null, true)).toEqual({
      user_id: "user-1",
      type: "daily_summary",
      threshold: null,
      enabled: true,
    })
  })
})

describe("thresholdOf", () => {
  it("falls back to the tracer 2 default when the rule has no usable threshold", () => {
    expect(thresholdOf(undefined, "stale_quote")).toBe(30)
    expect(thresholdOf({ type: "stale_quote", threshold: null, enabled: true, last_sent_at: null }, "stale_quote")).toBe(30)
    expect(thresholdOf({ type: "concentration", threshold: "abc", enabled: true, last_sent_at: null }, "concentration")).toBe(25)
    expect(thresholdOf({ type: "due_soon", threshold: 0, enabled: true, last_sent_at: null }, "due_soon")).toBe(7)
  })

  it("uses a positive stored threshold", () => {
    expect(thresholdOf({ type: "stale_quote", threshold: "14", enabled: true, last_sent_at: null }, "stale_quote")).toBe(14)
    expect(thresholdOf({ type: "concentration", threshold: 10.5, enabled: true, last_sent_at: null }, "concentration")).toBe(10.5)
  })
})
