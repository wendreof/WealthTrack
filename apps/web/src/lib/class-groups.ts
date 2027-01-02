import { ASSET_CLASS_LABELS } from "@/lib/asset-schema"
import { formatPct, productLabel, type AllocationInput } from "@/lib/allocation"

export interface ClassHolding {
  label: string
  value: number
  /** Share of the class group, in percent. */
  pct: string
}

export interface ClassGroup {
  label: string
  count: number
  /** Share of the portfolio, in percent. */
  pct: string
  value: number
  holdings: ClassHolding[]
}

/** Classes sorted by value desc; holdings inside each class sorted by value desc. Zero-basis rows excluded. */
export function buildClassGroups(rows: readonly AllocationInput[]): ClassGroup[] {
  const byClass = new Map<string, AllocationInput[]>()
  let total = 0
  for (const row of rows) {
    if (row.basis <= 0) continue
    const key = row.asset.asset_class
    const list = byClass.get(key)
    if (list) list.push(row)
    else byClass.set(key, [row])
    total += row.basis
  }
  if (total <= 0) return []

  const groups: ClassGroup[] = []
  for (const [key, items] of byClass) {
    const value = items.reduce((sum, r) => sum + r.basis, 0)
    const holdings = [...items]
      .sort((a, b) => b.basis - a.basis)
      .map((r) => ({
        label: productLabel(r.asset),
        value: r.basis,
        pct: formatPct((r.basis / value) * 100),
      }))
    groups.push({
      label:
        ASSET_CLASS_LABELS[key as keyof typeof ASSET_CLASS_LABELS] ?? key,
      count: items.length,
      pct: formatPct((value / total) * 100),
      value,
      holdings,
    })
  }
  return groups.sort((a, b) => b.value - a.value)
}
