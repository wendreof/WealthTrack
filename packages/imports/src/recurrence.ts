import Decimal from "decimal.js"

/**
 * Recurrence suggestions (Phase 4 tracer 7).
 *
 * Pure heuristic, computed on the fly at read time — nothing here is
 * persisted and no transaction is ever booked. Owner-approved defaults
 * from #13: normalized description + same sign + amount within ±2% across
 * ≥3 consecutive calendar months. Tune only via a new issue.
 */

export const RECURRENCE_MIN_MONTHS = 3
export const RECURRENCE_TOLERANCE = "0.02"

export interface RecurrenceRow {
  accountId: string
  description: string
  amount: string
  /** ISO date `YYYY-MM-DD`. */
  postedDate: string
}

export interface RecurrenceSuggestion {
  /** Stable dismissal key: sign + normalized description. */
  key: string
  /** Most frequent raw description in the qualifying streak (display). */
  description: string
  /** Every raw description variant in the streak (rule targets). */
  descriptions: string[]
  /** Median amount of the streak, signed. */
  typicalAmount: string
  /** Consecutive calendar months observed in the streak. */
  months: number
  accountIds: string[]
}

/** trim, lowercase, strip digit tokens (card/protocol numbers), collapse whitespace. */
export function normalizeRecurrenceDescription(description: string): string {
  return description
    .toLowerCase()
    .replace(/\d+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function monthIndex(isoDate: string): number {
  const year = Number(isoDate.slice(0, 4))
  const month = Number(isoDate.slice(5, 7))
  return year * 12 + (month - 1)
}

function median(values: Decimal[]): Decimal {
  const sorted = [...values].sort((a, b) => a.comparedTo(b))
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid]
  return sorted[mid - 1].plus(sorted[mid]).div(2)
}

interface Group {
  key: string
  rows: RecurrenceRow[]
}

/**
 * One suggestion per (sign, normalized description) group: the longest run
 * of ≥3 consecutive months whose amounts all sit within ±2% of the run's
 * median. Rows with a zero amount are ignored (no sign to group on).
 */
export function detectRecurring(rows: readonly RecurrenceRow[]): RecurrenceSuggestion[] {
  const groups = new Map<string, Group>()
  for (const row of rows) {
    const amount = new Decimal(row.amount)
    if (amount.isZero()) continue
    const norm = normalizeRecurrenceDescription(row.description)
    if (norm.length === 0) continue
    const sign = amount.isNegative() ? "-" : "+"
    const key = `${sign}|${norm}`
    const group = groups.get(key)
    if (group) group.rows.push(row)
    else groups.set(key, { key, rows: [row] })
  }

  const suggestions: RecurrenceSuggestion[] = []
  for (const group of groups.values()) {
    const suggestion = longestQualifyingRun(group)
    if (suggestion) suggestions.push(suggestion)
  }
  return suggestions.sort((a, b) =>
    b.months !== a.months ? b.months - a.months : a.key.localeCompare(b.key),
  )
}

function longestQualifyingRun(group: Group): RecurrenceSuggestion | null {
  const byMonth = new Map<number, RecurrenceRow[]>()
  for (const row of group.rows) {
    const index = monthIndex(row.postedDate)
    const bucket = byMonth.get(index)
    if (bucket) bucket.push(row)
    else byMonth.set(index, [row])
  }
  const monthIndexes = [...byMonth.keys()].sort((a, b) => a - b)

  // Maximal runs of consecutive month indexes, longest first.
  const runs: number[][] = []
  let current: number[] = []
  for (const index of monthIndexes) {
    if (current.length === 0 || index === current[current.length - 1] + 1) current.push(index)
    else {
      runs.push(current)
      current = [index]
    }
  }
  if (current.length > 0) runs.push(current)
  runs.sort((a, b) => b.length - a.length)

  for (const run of runs) {
    if (run.length < RECURRENCE_MIN_MONTHS) continue
    const runRows = run.flatMap((index) => byMonth.get(index) ?? [])
    const typical = median(runRows.map((r) => new Decimal(r.amount)))
    const tolerance = typical.abs().mul(RECURRENCE_TOLERANCE)
    const low = typical.minus(tolerance)
    const high = typical.plus(tolerance)
    const inBand = runRows.every((r) => {
      const amount = new Decimal(r.amount)
      return amount.gte(low) && amount.lte(high)
    })
    if (!inBand) continue

    const counts = new Map<string, number>()
    for (const row of runRows) counts.set(row.description, (counts.get(row.description) ?? 0) + 1)
    let display = runRows[0].description
    let best = 0
    for (const row of runRows) {
      const count = counts.get(row.description) ?? 0
      if (count > best) {
        best = count
        display = row.description
      }
    }
    return {
      key: group.key,
      description: display,
      descriptions: [...counts.keys()],
      typicalAmount: typical.toString(),
      months: run.length,
      accountIds: [...new Set(runRows.map((r) => r.accountId))].sort(),
    }
  }
  return null
}
