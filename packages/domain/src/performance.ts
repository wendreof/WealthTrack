import Decimal from "decimal.js"
import { computePortfolio, type DecimalInput, type LedgerEntryInput } from "./portfolio.ts"

function dec(value: DecimalInput | undefined): Decimal {
  return value === undefined ? new Decimal(0) : new Decimal(value)
}

/** Whole days since the Unix epoch for an ISO `yyyy-mm-dd` date (UTC). */
export function parseDay(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number)
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000)
}

function monthIndex(iso: string): number {
  const [y, m] = iso.split("-").map(Number)
  return y * 12 + (m - 1)
}

/** Sum of position cost bases from entries up to (and including) `cutoff`. */
function costBasisAt(entries: LedgerEntryInput[], cutoff: string): Decimal {
  // Windowed view: a transfer pair straddling the cutoff legitimately shows
  // one side only and must not throw (cross-month/cross-window pairs).
  const { positions } = computePortfolio(entries.filter((e) => e.occurredOn <= cutoff), {
    requireCompleteTransferPairs: false,
  })
  return Object.values(positions).reduce((sum, p) => sum.plus(p.totalCost), new Decimal(0))
}

/**
 * Signed external cash flow of one entry, investor -> portfolio positive:
 * buy pays in, sell/income take out, a standalone fee is paid in from
 * outside cash, adjustment follows income. Non-cash types flow zero.
 */
function flowOf(entry: LedgerEntryInput): Decimal {
  const quantity = dec(entry.quantity)
  const unitPrice = dec(entry.unitPrice)
  const fees = dec(entry.fees)
  switch (entry.type) {
    case "buy":
      return quantity.times(unitPrice).plus(fees)
    case "sell":
      return quantity.times(unitPrice).minus(fees).negated()
    case "dividend":
    case "jcp":
    case "fii_income": {
      const received =
        entry.netAmount !== undefined ? dec(entry.netAmount) : quantity.times(unitPrice).minus(fees)
      return received.negated()
    }
    case "fee":
      return entry.netAmount !== undefined ? dec(entry.netAmount) : fees
    case "adjustment":
      return dec(entry.netAmount).negated()
    default:
      return new Decimal(0)
  }
}

export interface DietzResult {
  /** Cost basis just before the window. */
  beginValue: Decimal
  /** Cost basis at the window end. */
  endValue: Decimal
  /** Sum of signed external flows inside the window. */
  netFlows: Decimal
  /** endValue - beginValue - netFlows (realized + income - fees, by construction). */
  gain: Decimal
  /** beginValue + time-weighted flows; the return's capital base. */
  capitalBase: Decimal
  /** Modified Dietz rate, or null when there is no usable capital base. */
  rate: Decimal | null
}

/**
 * Modified Dietz on cost basis. Historical prices do not exist yet
 * (manual prices are current-only), so begin/end values are the
 * average-price engine's cost bases; unrealized appreciation is
 * excluded by construction. Never present this rate as TWR.
 */
export function modifiedDietz(
  entries: LedgerEntryInput[],
  from: string,
  to: string,
): DietzResult {
  const fromDay = parseDay(from)
  const toDay = parseDay(to)
  const periodDays = toDay - fromDay

  const beginValue = costBasisAt(entries, dayBefore(from))
  const endValue = costBasisAt(entries, to)

  let netFlows = new Decimal(0)
  let weighted = new Decimal(0)
  for (const entry of entries) {
    if (entry.occurredOn < from || entry.occurredOn > to) continue
    const flow = flowOf(entry)
    netFlows = netFlows.plus(flow)
    if (periodDays > 0) {
      const weight = new Decimal(toDay - parseDay(entry.occurredOn)).div(periodDays)
      weighted = weighted.plus(flow.times(weight))
    }
  }

  const gain = endValue.minus(beginValue).minus(netFlows)
  const capitalBase = beginValue.plus(weighted)
  const rate =
    periodDays > 0 && capitalBase.greaterThan(0) ? gain.div(capitalBase) : null

  return { beginValue, endValue, netFlows, gain, capitalBase, rate }
}

function dayBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

export interface IndexPoint {
  /** ISO `yyyy-mm-dd`. */
  day: string
  value: DecimalInput
}

export interface AccumulatedFactor {
  /** Product of (1 + value/100) over published points in the window. */
  factor: Decimal
  /** False when the window has holes beyond normal non-publication gaps. */
  complete: boolean
  /** How many published points fell inside the window. */
  points: number
}

/**
 * Accumulates a BCB index (CDI daily %, IPCA monthly %) over [from, to].
 * Completeness tolerates normal non-publication gaps (weekends, holidays):
 * daily fails only on >7-day edge gaps or >12-day interior gaps; monthly
 * fails on a missing leading/interior month (a trailing current month not
 * yet published is tolerated).
 */
export function accumulateRateFactor(
  points: IndexPoint[],
  from: string,
  to: string,
  cadence: "daily" | "monthly",
  /** Percent of the index applied (100 = full index; 90 = 90% of CDI). */
  scalePct: DecimalInput = "100",
): AccumulatedFactor {
  const inWindow = points
    .filter((p) => p.day >= from && p.day <= to)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))

  const scale = dec(scalePct).div(100)
  const factor = inWindow.reduce(
    (acc, p) => acc.times(new Decimal(1).plus(dec(p.value).times(scale).div(100))),
    new Decimal(1),
  )

  if (inWindow.length === 0) {
    return { factor, complete: false, points: 0 }
  }

  let complete: boolean
  if (cadence === "daily") {
    const fromDay = parseDay(from)
    const toDay = parseDay(to)
    const days = inWindow.map((p) => parseDay(p.day))
    const edgeOk = days[0] - fromDay <= 7 && toDay - days[days.length - 1] <= 7
    const gapsOk = days.every((day, i) => i === 0 || day - days[i - 1] <= 12)
    complete = edgeOk && gapsOk
  } else {
    const months = inWindow.map((p) => monthIndex(p.day))
    const leadingOk = months[0] <= monthIndex(from)
    const trailingOk = monthIndex(to) - months[months.length - 1] <= 1
    const interiorOk = months.every((m, i) => i === 0 || m - months[i - 1] <= 1)
    complete = leadingOk && trailingOk && interiorOk
  }

  return { factor, complete, points: inWindow.length }
}
