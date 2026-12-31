import Decimal from "decimal.js"
import {
  accumulateRateFactor,
  parseDay,
  type IndexPoint,
} from "./performance.ts"
import { computePortfolio, type DecimalInput, type LedgerEntryInput } from "./portfolio.ts"

export type FixedIncomeIndexer = "cdi" | "ipca" | "fixed" | "selic"

export interface AccrualParams {
  indexer: FixedIncomeIndexer
  /**
   * Contracted rate semantics per indexer: `cdi` = percent of CDI,
   * `ipca` = fixed spread % a.a. over IPCA, `fixed` = fixed % a.a.
   * `selic` is unsupported in the MVP (target rate is display-only).
   */
  rate: DecimalInput
  maturity?: string | null
}

export interface AccrualSeries {
  cdi: IndexPoint[]
  ipca: IndexPoint[]
}

export interface AccruedValue {
  /** Accrued value at asOf (raw; callers fall back to cost when incomplete). */
  value: Decimal
  /** Average-price cost basis at asOf. */
  costBasis: Decimal
  /** False when an indexer series has gaps (or the indexer is unsupported). */
  complete: boolean
  matured: boolean
}

function dec(value: DecimalInput | undefined): Decimal {
  return value === undefined ? new Decimal(0) : new Decimal(value)
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function firstOfNextMonth(iso: string): string {
  const [y, m] = iso.split("-").map(Number)
  const d = new Date(Date.UTC(y, m, 1))
  return d.toISOString().slice(0, 10)
}

interface Tranche {
  principal: Decimal
  startDay: string
}

function trancheFactor(
  startDay: string,
  asOf: string,
  params: AccrualParams,
  series: AccrualSeries,
): { factor: Decimal; complete: boolean } {
  const days = parseDay(asOf) - parseDay(startDay)
  if (days <= 0) return { factor: new Decimal(1), complete: true }
  const rate = dec(params.rate)

  switch (params.indexer) {
    case "fixed":
      return {
        factor: new Decimal(1).plus(rate.div(100)).pow(days / 365),
        complete: true,
      }
    case "cdi": {
      const seg = accumulateRateFactor(
        series.cdi,
        addDaysIso(startDay, 1),
        asOf,
        "daily",
        rate,
      )
      return { factor: seg.factor, complete: seg.complete }
    }
    case "ipca": {
      const seg = accumulateRateFactor(
        series.ipca,
        firstOfNextMonth(startDay),
        asOf,
        "monthly",
      )
      const spread = new Decimal(1).plus(rate.div(100)).pow(days / 365)
      return { factor: seg.factor.times(spread), complete: seg.complete }
    }
    case "selic":
      return { factor: new Decimal(1), complete: false }
  }
}

/**
 * Accrued value of one fixed-income asset from its ledger entries
 * (single-asset entries; the caller filters). Buys become principal
 * tranches (cost-basis delta, fees included) accruing from their own
 * date; sells remove principal pro-rata, mirroring average-price cost
 * removal. Ledger semantics are never rewritten.
 */
export function accruedValue(
  entries: LedgerEntryInput[],
  params: AccrualParams,
  series: AccrualSeries,
  asOf: string,
): AccruedValue {
  const sorted = [...entries]
    .filter((e) => e.occurredOn <= asOf)
    .sort((a, b) => (a.occurredOn < b.occurredOn ? -1 : a.occurredOn > b.occurredOn ? 1 : 0))

  const tranches: Tranche[] = []
  let prevCost = new Decimal(0)
  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i]
    // Incremental window: a transfer pair may straddle `i`; tolerate it.
    const after = computePortfolio(sorted.slice(0, i + 1), { requireCompleteTransferPairs: false })
    const position = Object.values(after.positions)[0]
    const cost = position?.totalCost ?? new Decimal(0)
    const delta = cost.minus(prevCost)
    if ((entry.type === "buy" || entry.type === "application") && delta.greaterThan(0)) {
      tranches.push({ principal: delta, startDay: entry.occurredOn })
    } else if (
      (entry.type === "sell" || entry.type === "redemption") &&
      delta.lessThan(0) &&
      prevCost.greaterThan(0)
    ) {
      const keepRatio = new Decimal(1).minus(delta.negated().div(prevCost))
      for (const t of tranches) t.principal = t.principal.times(keepRatio)
    }
    prevCost = cost
  }

  // Accrual stops at maturity: after that the holder has a redemption
  // claim, not a growing balance.
  const accrualAsOf =
    params.maturity && asOf > params.maturity ? params.maturity : asOf

  let value = new Decimal(0)
  let complete = true
  for (const tranche of tranches) {
    if (tranche.principal.lessThanOrEqualTo(0)) continue
    const { factor, complete: segComplete } = trancheFactor(
      tranche.startDay,
      accrualAsOf,
      params,
      series,
    )
    complete = complete && segComplete
    value = value.plus(tranche.principal.times(factor))
  }

  return {
    value,
    costBasis: prevCost,
    complete,
    matured: params.maturity ? asOf > params.maturity : false,
  }
}
