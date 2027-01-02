import Decimal from "decimal.js"
import { formatBRL } from "@/lib/asset-schema"
import { INCOME_TYPES } from "@/lib/assistant-questions"
import type { EntryRow } from "@/lib/portfolio-view"

const MASK = "••••"

export interface HeroInput {
  patrimony: Decimal
  monthNet: Decimal
  dividends90d: Decimal
  /** ISO date, e.g. "2027-01-02". */
  asOf: string
  hidden: boolean
}

export interface HeroCopy {
  patrimony: string
  monthVerb: "subiu" | "reduziu" | "ficou estável"
  monthValue: string
  monthPct: string | null
  monthTone: "positive" | "negative" | "neutral"
  proventos: string
  proventosVisible: boolean
  asOf: string
}

function formatPct(rate: Decimal): string {
  return `${rate.toFixed(2).replace(".", ",")}%`
}

function formatIsoBr(iso: string): string {
  const [yyyy, mm, dd] = iso.split("-")
  return `${dd}/${mm}/${yyyy}`
}

export function buildHero(input: HeroInput): HeroCopy {
  const { patrimony, monthNet, dividends90d, asOf, hidden } = input
  const monthTone = monthNet.greaterThan(0)
    ? "positive"
    : monthNet.lessThan(0)
      ? "negative"
      : "neutral"
  const monthVerb = monthTone === "positive" ? "subiu" : monthTone === "negative" ? "reduziu" : "ficou estável"
  // Percent base is today's patrimony: month result over current holdings.
  const monthPct = patrimony.greaterThan(0)
    ? formatPct(monthNet.dividedBy(patrimony).times(100))
    : null

  return {
    patrimony: hidden ? MASK : formatBRL(patrimony.toString()),
    monthVerb,
    monthValue: hidden ? MASK : formatBRL(monthNet.abs().toString()),
    monthPct: hidden ? MASK : monthPct,
    monthTone,
    proventos: hidden ? MASK : formatBRL(dividends90d.toString()),
    proventosVisible: dividends90d.greaterThan(0),
    asOf: formatIsoBr(asOf),
  }
}

/** Cash income (dividend, JCP, FII) received in [today − 90 days, today], inclusive. */
export function sumIncome90d(entries: readonly EntryRow[], today: Date): Decimal {
  const toIso = (d: Date) => d.toISOString().slice(0, 10)
  const start = new Date(today)
  start.setUTCDate(start.getUTCDate() - 90)
  const fromIso = toIso(start)
  const toIsoDate = toIso(today)
  return entries.reduce((sum, e) => {
    if (!INCOME_TYPES.has(e.entry_type)) return sum
    if (e.occurred_on < fromIso || e.occurred_on > toIsoDate) return sum
    return sum.plus(e.net_amount)
  }, new Decimal(0))
}
