import { z } from "zod"
import { supabase } from "./supabase"

// BCB SGS series persisted in economic_series (Phase 3, #19).
// Legacy JSON data host: CORS `*`, no key. The newer OData platform is
// CORS-blocked from browsers today (spike on #19, 2026-12-22), so this
// client is isolated here to make a future endpoint swap a one-file change.
export const BCB_SERIES = [
  { code: 12, cadence: "daily" },
  { code: 433, cadence: "monthly" },
  { code: 432, cadence: "monthly" },
  { code: 1, cadence: "daily" },
] as const

export interface SeriesPoint {
  /** ISO `yyyy-mm-dd`. */
  day: string
  /** Numeric string as published (parsed into Decimal downstream). */
  value: string
}

export interface PersistedPoint extends SeriesPoint {
  code: number
}

const bcbRowSchema = z.object({
  data: z.string().regex(/^\d{2}\/\d{2}\/\d{4}$/),
  valor: z.string().regex(/^-?\d+(\.\d+)?$/),
})
const bcbPayloadSchema = z.array(bcbRowSchema)

/** ISO `yyyy-mm-dd` -> BCB `dd/mm/yyyy`. */
export function toBcbDate(iso: string): string {
  const [y, m, d] = iso.split("-")
  return `${d}/${m}/${y}`
}

/** BCB `dd/mm/yyyy` -> ISO `yyyy-mm-dd`. */
function fromBcbDate(br: string): string {
  const [d, m, y] = br.split("/")
  return `${y}-${m}-${d}`
}

export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export interface IsoRange {
  from: string
  to: string
}

/** Split [from, to] into consecutive chunks of at most `maxDays` days. */
export function chunkRange(from: string, to: string, maxDays = 364): IsoRange[] {
  const chunks: IsoRange[] = []
  let start = from
  while (start <= to) {
    const endCandidate = addDaysIso(start, maxDays - 1)
    const end = endCandidate < to ? endCandidate : to
    chunks.push({ from: start, to: end })
    start = addDaysIso(end, 1)
  }
  return chunks
}

/** Ranges of [neededFrom, neededTo] not yet persisted, given persisted span. */
export function missingRanges(
  neededFrom: string,
  neededTo: string,
  haveMin: string | null,
  haveMax: string | null,
): IsoRange[] {
  if (!haveMin || !haveMax) return [{ from: neededFrom, to: neededTo }]
  const ranges: IsoRange[] = []
  if (neededFrom < haveMin) {
    ranges.push({ from: neededFrom, to: addDaysIso(haveMin, -1) })
  }
  if (neededTo > haveMax) {
    ranges.push({ from: addDaysIso(haveMax, 1), to: neededTo })
  }
  return ranges.filter((r) => r.from <= r.to)
}

/** Parse one BCB JSON payload for `code` into persisted points. Throws on shape mismatch. */
export function parseBcbRows(code: number, payload: unknown): PersistedPoint[] {
  return bcbPayloadSchema.parse(payload).map((row) => ({
    code,
    day: fromBcbDate(row.data),
    value: row.valor,
  }))
}

async function fetchBcbRange(code: number, from: string, to: string): Promise<PersistedPoint[]> {
  const url =
    `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados` +
    `?formato=json&dataInicial=${toBcbDate(from)}&dataFinal=${toBcbDate(to)}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`BCB series ${code} request failed`)
  return parseBcbRows(code, (await res.json()) as unknown)
}

async function loadPersisted(code: number, from: string, to: string): Promise<SeriesPoint[]> {
  if (!supabase) throw new Error("series unavailable")
  const points: SeriesPoint[] = []
  for (const chunk of chunkRange(from, to)) {
    const { data, error } = await supabase
      .from("economic_series")
      .select("day,value")
      .eq("code", code)
      .gte("day", chunk.from)
      .lte("day", chunk.to)
      .order("day", { ascending: true })
      .limit(1000)
    if (error) throw new Error("series unavailable")
    for (const row of data ?? []) {
      points.push({ day: String(row.day), value: String(row.value) })
    }
  }
  return points
}

/**
 * Ensures every BCB series has [from, to] persisted, fetching only missing
 * ranges from BCB (sequentially, chunked) and returning all points per code.
 */
export async function ensureSeries(
  from: string,
  to: string,
): Promise<Map<number, SeriesPoint[]>> {
  if (!supabase) throw new Error("series unavailable")
  const byCode = new Map<number, SeriesPoint[]>()
  for (const { code } of BCB_SERIES) {
    const persisted = await loadPersisted(code, from, to)
    const haveMin = persisted.length > 0 ? persisted[0].day : null
    const haveMax = persisted.length > 0 ? persisted[persisted.length - 1].day : null

    const fetched: PersistedPoint[] = []
    for (const range of missingRanges(from, to, haveMin, haveMax)) {
      for (const chunk of chunkRange(range.from, range.to)) {
        fetched.push(...(await fetchBcbRange(code, chunk.from, chunk.to)))
      }
    }
    if (fetched.length > 0) {
      const { error } = await supabase
        .from("economic_series")
        .upsert(fetched, { onConflict: "code,day" })
      if (error) throw new Error("series unavailable")
    }

    const merged = new Map<string, SeriesPoint>()
    for (const p of persisted) merged.set(p.day, p)
    for (const p of fetched) merged.set(p.day, { day: p.day, value: p.value })
    byCode.set(
      code,
      [...merged.values()].sort((a, b) => (a.day < b.day ? -1 : 1)),
    )
  }
  return byCode
}
