import { supabase } from "./supabase"

export const EXPORT_TABLES = [
  "profiles",
  "accounts",
  "assets",
  "ledger_entries",
  "categories",
  "bank_transactions",
  "other_assets",
  "liabilities",
  "alert_rules",
] as const

export type ExportTable = (typeof EXPORT_TABLES)[number]

export type ExportRows = Record<ExportTable, readonly unknown[]>

export interface ExportPayload {
  exported_at: string
  data: ExportRows
}

export function buildExportPayload(rows: Partial<ExportRows>, exportedAt: Date): ExportPayload {
  const data = {} as ExportRows
  for (const table of EXPORT_TABLES) {
    data[table] = rows[table] ?? []
  }
  return { exported_at: exportedAt.toISOString(), data }
}

const PAGE_SIZE = 1000

export async function fetchAllRows(table: ExportTable): Promise<readonly unknown[] | null> {
  if (!supabase) return null
  const rows: unknown[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .range(from, from + PAGE_SIZE - 1)
    if (error) return null
    const batch = data ?? []
    rows.push(...batch)
    if (batch.length < PAGE_SIZE) return rows
  }
}

export async function fetchExportPayload(exportedAt: Date): Promise<ExportPayload | null> {
  const entries = await Promise.all(
    EXPORT_TABLES.map(async (table) => [table, await fetchAllRows(table)] as const),
  )
  const rows: Partial<ExportRows> = {}
  for (const [table, fetched] of entries) {
    if (fetched === null) return null
    rows[table] = fetched
  }
  return buildExportPayload(rows, exportedAt)
}
