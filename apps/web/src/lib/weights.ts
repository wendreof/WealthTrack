export function weightPercent(part: string, total: string): number | null {
  const p = Number(part)
  const t = Number(total)
  if (!Number.isFinite(p) || !Number.isFinite(t) || t <= 0) return null
  return (p / t) * 100
}
