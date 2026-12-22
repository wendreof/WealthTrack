import { describe, expect, it } from "vitest"
import {
  addDaysIso,
  chunkRange,
  missingRanges,
  parseBcbRows,
  toBcbDate,
} from "./bcb-series"

describe("BCB date conversion", () => {
  it("converts ISO to dd/mm/yyyy and back", () => {
    expect(toBcbDate("2026-02-05")).toBe("05/02/2026")
    expect(parseBcbRows(12, [{ data: "05/02/2026", valor: "0.050788" }])).toEqual([
      { code: 12, day: "2026-02-05", value: "0.050788" },
    ])
  })

  it("keeps negative monthly values (IPCA can deflate)", () => {
    expect(parseBcbRows(433, [{ data: "01/05/2026", valor: "-0.13" }])[0].value).toBe("-0.13")
  })

  it("rejects malformed payloads instead of guessing", () => {
    expect(() => parseBcbRows(12, [{ data: "2026-02-05", valor: "0.05" }])).toThrow()
    expect(() => parseBcbRows(12, [{ data: "05/02/2026", valor: 0.05 }])).toThrow()
    expect(() => parseBcbRows(12, { data: "05/02/2026" })).toThrow()
  })
})

describe("chunkRange", () => {
  it("keeps short ranges in one chunk", () => {
    expect(chunkRange("2026-01-01", "2026-01-31")).toEqual([
      { from: "2026-01-01", to: "2026-01-31" },
    ])
  })

  it("splits long ranges into contiguous chunks of at most 364 days", () => {
    const chunks = chunkRange("2026-01-01", "2027-06-01")
    expect(chunks.length).toBe(2)
    expect(chunks[0].from).toBe("2026-01-01")
    expect(chunks[1].from).toBe(addDaysIso(chunks[0].to, 1))
    expect(chunks[1].to).toBe("2027-06-01")
  })
})

describe("missingRanges", () => {
  it("fetches everything when nothing is persisted", () => {
    expect(missingRanges("2026-01-01", "2026-12-31", null, null)).toEqual([
      { from: "2026-01-01", to: "2026-12-31" },
    ])
  })

  it("fetches only head and tail gaps around the persisted span", () => {
    expect(missingRanges("2026-01-01", "2026-12-31", "2026-03-10", "2026-09-20")).toEqual([
      { from: "2026-01-01", to: "2026-03-09" },
      { from: "2026-09-21", to: "2026-12-31" },
    ])
  })

  it("fetches nothing when the needed range is covered", () => {
    expect(missingRanges("2026-04-01", "2026-05-31", "2026-01-02", "2026-12-30")).toEqual([])
  })
})
