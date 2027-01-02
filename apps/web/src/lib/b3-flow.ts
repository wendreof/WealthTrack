import { parseB3Sheet, mapB3Rows, type B3MappedRow, type B3Row } from "@wealthtrack/imports"
import Decimal from "decimal.js"

/**
 * B3 Excel import flow (issue #66, step 4): pure planning helpers shared by
 * ImportarPage. Persistence and SheetJS decoding live in the page.
 */

export interface B3PlanRow {
  occurredOn: string
  ticker: string | null
  type: string
  quantity: string | null
  unitPrice: string | null
  netAmount: string | null
}

export interface B3ImportPlan {
  toInsert: B3MappedRow[]
  skippedDuplicates: number
}

/** Row-level dedup key: date, ticker, type, normalized amounts. */
export function b3RowKey(row: B3PlanRow, type: string): string {
  const norm = (v: string | null) => (v === null ? "" : new Decimal(v).toString())
  return [
    row.occurredOn,
    row.ticker ?? "",
    type,
    norm(row.quantity),
    norm(row.unitPrice),
    norm(row.netAmount),
  ].join("|")
}

function planRowKey(mapped: B3MappedRow): string {
  return b3RowKey(
    {
      occurredOn: mapped.row.occurredOn,
      ticker: mapped.row.ticker,
      type: mapped.type,
      quantity: mapped.row.quantity,
      unitPrice: mapped.row.unitPrice,
      netAmount: mapped.row.netAmount,
    },
    mapped.type,
  )
}

/**
 * Splits mapped rows into new entries and duplicates of `existingKeys`.
 * Each existing key is consumed once, so identical rows inside one file each
 * keep their own match (count-based, handles re-imports and overlaps).
 */
export function planB3Import(
  rows: B3MappedRow[],
  existingKeys: Iterable<string>,
): B3ImportPlan {
  const pool = new Map<string, number>()
  for (const key of existingKeys) pool.set(key, (pool.get(key) ?? 0) + 1)

  const toInsert: B3MappedRow[] = []
  let skippedDuplicates = 0
  for (const mapped of rows) {
    const key = planRowKey(mapped)
    const available = pool.get(key) ?? 0
    if (available > 0) {
      pool.set(key, available - 1)
      skippedDuplicates += 1
    } else {
      toInsert.push(mapped)
    }
  }
  return { toInsert, skippedDuplicates }
}

export interface B3AssetCandidate {
  ticker: string | null
  name: string
  /** First non-null institution across the asset's rows (statement "instituicao" column). */
  institution: string | null
}

/**
 * Assets referenced by the rows but missing from `existing` (ticker → id).
 * One candidate per ticker; product without `TICKER - name` keeps its full
 * text as the name.
 */
export function assetCandidates(
  rows: B3MappedRow[],
  existing: Map<string, string>,
): B3AssetCandidate[] {
  const indexOf = new Map<string, number>()
  const out: B3AssetCandidate[] = []
  for (const { row } of rows) {
    const ticker = row.ticker
    const key = ticker ?? `__name__${row.product}`
    if (ticker !== null && existing.has(ticker)) continue
    const seen = indexOf.get(key)
    if (seen !== undefined) {
      if (out[seen]!.institution === null && row.institution !== null) {
        out[seen] = { ...out[seen]!, institution: row.institution }
      }
      continue
    }
    const name = ticker !== null && row.product.includes(" - ")
      ? row.product.split(" - ").slice(1).join(" - ").trim()
      : row.product
    indexOf.set(key, out.length)
    out.push({ ticker, name, institution: row.institution })
  }
  return out
}

export { parseB3Sheet, mapB3Rows }
export type { B3MappedRow, B3Row }
