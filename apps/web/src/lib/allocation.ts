import { ASSET_CLASS_LABELS } from "@/lib/asset-schema"

const TOP = 5

/** Donut slice palette (greens), shared with the dashboard composition chart. */
export const CHART_COLORS = [
  "#22c55e",
  "#16a34a",
  "#15803d",
  "#4ade80",
  "#86efac",
  "#14532d",
  "#a3e635",
]

export type AllocationDimension = "produto" | "classe" | "instituicao"

export const ALLOCATION_DIMENSIONS: readonly AllocationDimension[] = [
  "produto",
  "classe",
  "instituicao",
]

export const ALLOCATION_DIMENSION_LABELS: Record<AllocationDimension, string> = {
  produto: "Produto",
  classe: "Classe",
  instituicao: "Instituição",
}

export interface AllocationAsset {
  ticker: string | null
  name: string
  asset_class: string
  institution: string | null
}

export interface AllocationInput {
  asset: AllocationAsset
  /** Market value when quoted, otherwise cost — same basis as the dashboard composition. */
  basis: number
}

export interface AllocationSegment {
  label: string
  value: number
  pct: string
  /** 0–100 share, for the donut and bar widths. */
  share: number
}

export interface Allocation {
  total: number
  segments: AllocationSegment[]
}

export function productLabel(asset: AllocationAsset): string {
  return asset.ticker ?? asset.name
}

export function formatPct(rate: number): string {
  return `${rate.toFixed(2).replace(".", ",")}%`
}

function labelOf(asset: AllocationAsset, dimension: AllocationDimension): string {
  switch (dimension) {
    case "produto":
      return productLabel(asset)
    case "classe":
      return ASSET_CLASS_LABELS[asset.asset_class as keyof typeof ASSET_CLASS_LABELS] ?? asset.asset_class
    case "instituicao":
      return asset.institution ?? "Sem instituição"
  }
}

/** Groups rows by dimension, sorted by value desc; top `TOP` segments plus aggregated "Outras". */
export function buildAllocation(
  rows: readonly AllocationInput[],
  dimension: AllocationDimension,
): Allocation {
  const groups = new Map<string, number>()
  let total = 0
  for (const row of rows) {
    if (row.basis <= 0) continue
    const label = labelOf(row.asset, dimension)
    groups.set(label, (groups.get(label) ?? 0) + row.basis)
    total += row.basis
  }
  if (total <= 0) return { total: 0, segments: [] }

  const sorted = [...groups.entries()].sort((a, b) => b[1] - a[1])
  const make = (label: string, value: number): AllocationSegment => ({
    label,
    value,
    pct: formatPct((value / total) * 100),
    share: (value / total) * 100,
  })
  const segments = sorted.slice(0, TOP).map(([label, value]) => make(label, value))
  const rest = sorted.slice(TOP).reduce((sum, [, value]) => sum + value, 0)
  if (rest > 0) segments.push(make("Outras", rest))
  return { total, segments }
}
