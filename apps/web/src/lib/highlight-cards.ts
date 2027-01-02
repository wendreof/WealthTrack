import { formatBRL } from "@/lib/asset-schema"

const MASK = "••••"
const TOP = 2

export interface HighlightInput {
  label: string
  value: number
}

export interface Highlight {
  label: string
  pct: string
  value: string
  /** 0–100 share of the total, for the allocation bar width. */
  share: number
}

function formatPct(rate: number): string {
  return `${rate.toFixed(2).replace(".", ",")}%`
}

/** Top `TOP` classes by value plus an aggregated "Outras classes" row. Empty when total is zero. */
export function buildHighlights(
  byClass: readonly HighlightInput[],
  hidden: boolean,
): Highlight[] {
  const sorted = [...byClass].sort((a, b) => b.value - a.value)
  const total = sorted.reduce((sum, c) => sum + c.value, 0)
  if (total <= 0) return []

  const make = (label: string, value: number): Highlight => {
    const share = (value / total) * 100
    return {
      label,
      pct: hidden ? MASK : formatPct(share),
      value: hidden ? MASK : formatBRL(value.toFixed(2)),
      share: hidden ? 0 : share,
    }
  }

  const top = sorted.slice(0, TOP).map((c) => make(c.label, c.value))
  const rest = sorted.slice(TOP).reduce((sum, c) => sum + c.value, 0)
  if (rest > 0) top.push(make("Outras classes", rest))
  return top
}
