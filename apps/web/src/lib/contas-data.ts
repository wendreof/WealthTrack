import Decimal from "decimal.js"

export const STATEMENT_PAGE_SIZE = 50

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  bank: "Banco",
  brokerage: "Corretora",
  other: "Outro",
}

export interface StatementRow {
  id: string
  posted_date: string
  amount: string
  description: string
  category_id: string | null
  transfer_pair_id: string | null
}

export interface CategoryRow {
  id: string
  name: string
  kind: string
}

/**
 * Derived balance: opening_balance + Σ signed statement amounts.
 * Pure Decimal math — never cached in a column (Phase 2 rule).
 */
export function computeAccountBalance(
  openingBalance: string | null | undefined,
  amounts: readonly string[],
): string {
  let balance = new Decimal(openingBalance && openingBalance.length > 0 ? openingBalance : "0")
  for (const amount of amounts) balance = balance.plus(amount)
  return balance.toFixed(2)
}

export interface PageBounds {
  from: number
  to: number
  totalPages: number
}

/** 1-based page → PostgREST range bounds; pages past the end clamp to the last. */
export function pageBounds(
  page: number,
  totalCount: number,
  pageSize: number = STATEMENT_PAGE_SIZE,
): PageBounds {
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
  const current = Math.min(Math.max(1, Math.floor(page)), totalPages)
  return { from: (current - 1) * pageSize, to: current * pageSize - 1, totalPages }
}

/**
 * A paired transfer row may only carry a category of kind "transfer"
 * (DB trigger enforces it); unpaired rows accept any category.
 */
export function categoryOptionsFor(
  row: Pick<StatementRow, "transfer_pair_id">,
  categories: readonly CategoryRow[],
): CategoryRow[] {
  if (row.transfer_pair_id === null) return [...categories]
  return categories.filter((c) => c.kind === "transfer")
}
