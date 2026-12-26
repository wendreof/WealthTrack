import { computePortfolio } from "@wealthtrack/domain"
import Decimal from "decimal.js"
import { toDomainInput, type EntryRow } from "@/lib/portfolio-view"

/**
 * Patrimony composition and evolution.
 *
 * Double-count guard (documented rule, mirrored in docs/esquema.md): an
 * `accounts` row linked to `ledger_entries.account_id` is an investment
 * account — its worth is counted once through the investments component
 * (cost basis of those entries), and its derived balance is excluded from
 * the bank component. Cash-only accounts (no linked entries) count fully.
 */

export interface BankAccountInput {
  id: string
  openingBalance: string
}

export interface BankRowInput {
  accountId: string
  postedDate: string
  amount: string
}

export interface DatedValueInput {
  id: string
  value: string
  /** ISO timestamp (`other_assets.updated_at` / `liabilities.updated_at`). */
  updatedAt: string
}

export type LinkedAccountIds = ReadonlySet<string>

export function linkedAccountIds(
  entries: ReadonlyArray<{ account_id?: string | null }>,
): Set<string> {
  const ids = new Set<string>()
  for (const e of entries) {
    if (e.account_id) ids.add(e.account_id)
  }
  return ids
}

export interface CompositionInput {
  /**
   * Current investments basis: market value when quoted, otherwise cost
   * basis including Phase 3 accrual. Each position contributes exactly one
   * basis — accrual is never stacked on top of a market price.
   */
  investments: Decimal | string
  accounts: BankAccountInput[]
  bankRows: BankRowInput[]
  otherAssets: DatedValueInput[]
  liabilities: DatedValueInput[]
  linkedAccounts: LinkedAccountIds
}

export interface Composition {
  investments: Decimal
  bank: Decimal
  other: Decimal
  liabilities: Decimal
  /** investments + bank + other − liabilities. */
  net: Decimal
  /** Component has rows/accounts behind it — false means "no data", not zero. */
  hasInvestments: boolean
  hasBank: boolean
  hasOther: boolean
  hasLiabilities: boolean
}

/** Derived balance of non-linked accounts at `cutoff` (inclusive). */
export function bankBalanceAt(
  accounts: BankAccountInput[],
  bankRows: BankRowInput[],
  cutoff: string,
  linkedAccounts: LinkedAccountIds,
): Decimal {
  let total = new Decimal(0)
  for (const account of accounts) {
    if (linkedAccounts.has(account.id)) continue
    let balance = new Decimal(account.openingBalance)
    for (const row of bankRows) {
      if (row.accountId === account.id && row.postedDate <= cutoff) {
        balance = balance.plus(row.amount)
      }
    }
    total = total.plus(balance)
  }
  return total
}

function sumDated(rows: DatedValueInput[], cutoff: string): Decimal {
  let total = new Decimal(0)
  for (const row of rows) {
    if (row.updatedAt.slice(0, 10) <= cutoff) total = total.plus(row.value)
  }
  return total
}

export function computeComposition(input: CompositionInput): Composition {
  const investments = new Decimal(input.investments)
  const bank = bankBalanceAt(
    input.accounts,
    input.bankRows,
    "9999-12-31",
    input.linkedAccounts,
  )
  const other = sumDated(input.otherAssets, "9999-12-31")
  const liabilities = sumDated(input.liabilities, "9999-12-31")
  return {
    investments,
    bank,
    other,
    liabilities,
    net: investments.plus(bank).plus(other).minus(liabilities),
    hasInvestments: investments.greaterThan(0),
    hasBank: input.accounts.some((a) => !input.linkedAccounts.has(a.id)),
    hasOther: input.otherAssets.length > 0,
    hasLiabilities: input.liabilities.length > 0,
  }
}

export const EVOLUTION_MONTHS = 12

const MONTH_LABELS = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
]

/** Last `count` month-end dates (YYYY-MM-DD), ascending, ending with the current month. */
export function monthEnds(now: Date, count = EVOLUTION_MONTHS): string[] {
  const ends: string[] = []
  for (let i = 0; i < count; i++) {
    // Day 0 of the next month = last day of month (now.getMonth() - i).
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - i + 1, 0))
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0")
    const dd = String(d.getUTCDate()).padStart(2, "0")
    ends.push(`${d.getUTCFullYear()}-${mm}-${dd}`)
  }
  return ends.reverse()
}

function monthLabel(monthEnd: string): string {
  const month = Number(monthEnd.slice(5, 7)) - 1
  const yy = monthEnd.slice(2, 4)
  return `${MONTH_LABELS[month]}/${yy}`
}

export interface EvolutionInput {
  entries: EntryRow[]
  accounts: BankAccountInput[]
  bankRows: BankRowInput[]
  otherAssets: DatedValueInput[]
  liabilities: DatedValueInput[]
  linkedAccounts: LinkedAccountIds
  now?: Date
  months?: number
}

export interface EvolutionPoint {
  /** Last day of the month (YYYY-MM-DD). */
  monthEnd: string
  /** pt-BR label like `jan/26`. */
  label: string
  /** Investments at cost basis (incl. accrual) up to the month end. */
  investments: Decimal
  /** Derived bank balances of non-linked accounts up to the month end. */
  bank: Decimal
  /** Other assets whose latest snapshot is on/before the month end. */
  other: Decimal
  /** Liabilities whose latest snapshot is on/before the month end. */
  liabilities: Decimal
  net: Decimal
}

/**
 * Monthly evolution. Investments and bank balances are recomputed at each
 * month end; other assets and liabilities use the latest snapshot on or
 * before the month end (older values are overwritten in place, so months
 * before a row's `updated_at` show no value — labeled as an approximation
 * in the UI: historical prices/snapshots do not exist).
 */
export function computeEvolution(input: EvolutionInput): EvolutionPoint[] {
  const now = input.now ?? new Date()
  const ends = monthEnds(now, input.months ?? EVOLUTION_MONTHS)
  return ends.map((monthEnd) => {
    const { positions } = computePortfolio(
      input.entries
        .filter((e) => e.occurred_on <= monthEnd)
        .map(toDomainInput),
      // Windowed cutoff: a ledger transfer pair straddling the boundary
      // shows one side only and must not throw (same rule as periodTotals).
      { requireCompleteTransferPairs: false },
    )
    let investments = new Decimal(0)
    for (const p of Object.values(positions)) investments = investments.plus(p.totalCost)
    const bank = bankBalanceAt(input.accounts, input.bankRows, monthEnd, input.linkedAccounts)
    const other = sumDated(input.otherAssets, monthEnd)
    const liabilities = sumDated(input.liabilities, monthEnd)
    return {
      monthEnd,
      label: monthLabel(monthEnd),
      investments,
      bank,
      other,
      liabilities,
      net: investments.plus(bank).plus(other).minus(liabilities),
    }
  })
}
