import Decimal from "decimal.js"

export interface PairableRow {
  id: string
  accountId: string
  /** ISO `yyyy-mm-dd`. */
  postedDate: string
  /** Signed from the account holder's side. */
  amount: string
  description: string
  /** Already paired rows are never candidates (idempotent re-runs). */
  transferPairId?: string | null
}

export interface TransferPairMatch {
  rowA: string
  rowB: string
  confidence: "auto" | "suggest"
  dayDiff: number
}

export interface IncomeExpense {
  income: Decimal
  expense: Decimal
}

/** pt-BR transfer-like keywords: transferência, PIX, TED, DOC, entre contas. */
const TRANSFER_LIKE = /(transfer[êe]ncias?|pix|\bted\b|\bdoc\b|entre contas)/i

export function isTransferLike(description: string): boolean {
  return TRANSFER_LIKE.test(description)
}

/** Whole days since the Unix epoch for an ISO `yyyy-mm-dd` date (UTC). */
function parseDay(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number)
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000)
}

/**
 * Bank transfer pairing heuristic.
 *
 * A candidate pair needs: opposite signs, equal absolute amount, different
 * accounts, and |date diff| ≤ 3 days. Confidence is "auto" when the amount
 * matches, the dates are within 1 day, and at least one description looks
 * transfer-like; anything else is a "suggest" for the user to confirm.
 *
 * Idempotent: rows that already carry a `transferPairId` are excluded, and
 * each row is used at most once. Input must be scoped to a single user
 * (RLS); rows from different accounts of that user are the only possible
 * matches, so nothing pairs across users.
 */
export function findTransferPairs(rows: readonly PairableRow[]): TransferPairMatch[] {
  const unpaired = rows.filter((row) => !row.transferPairId)

  interface Candidate {
    a: PairableRow
    b: PairableRow
    dayDiff: number
    auto: boolean
  }
  const candidates: Candidate[] = []
  for (let i = 0; i < unpaired.length; i++) {
    for (let j = i + 1; j < unpaired.length; j++) {
      const a = unpaired[i]
      const b = unpaired[j]
      if (a.accountId === b.accountId) continue
      const amountA = new Decimal(a.amount)
      const amountB = new Decimal(b.amount)
      if (!amountA.times(amountB).isNegative()) continue
      if (!amountA.abs().eq(amountB.abs())) continue
      const dayDiff = Math.abs(parseDay(a.postedDate) - parseDay(b.postedDate))
      if (dayDiff > 3) continue
      const auto =
        dayDiff <= 1 && (isTransferLike(a.description) || isTransferLike(b.description))
      candidates.push({ a, b, dayDiff, auto })
    }
  }

  candidates.sort((x, y) => {
    if (x.auto !== y.auto) return x.auto ? -1 : 1
    if (x.dayDiff !== y.dayDiff) return x.dayDiff - y.dayDiff
    const keyX = [x.a.id, x.b.id].sort().join("|")
    const keyY = [y.a.id, y.b.id].sort().join("|")
    return keyX < keyY ? -1 : keyX > keyY ? 1 : 0
  })

  const used = new Set<string>()
  const matches: TransferPairMatch[] = []
  for (const c of candidates) {
    if (used.has(c.a.id) || used.has(c.b.id)) continue
    used.add(c.a.id)
    used.add(c.b.id)
    // Canonical id order keeps results identical regardless of input order.
    const [rowA, rowB] = c.a.id <= c.b.id ? [c.a.id, c.b.id] : [c.b.id, c.a.id]
    matches.push({
      rowA,
      rowB,
      confidence: c.auto ? "auto" : "suggest",
      dayDiff: c.dayDiff,
    })
  }
  return matches
}

/**
 * Income/expense totals for statement rows: paired transfers are excluded
 * entirely so a ±1000 pair shows zero net effect on either side. Unpaired
 * rows classify by sign (zero rows count as neither).
 */
export function sumIncomeExpense(
  rows: readonly { amount: string; transferPairId?: string | null }[],
): IncomeExpense {
  let income = new Decimal(0)
  let expense = new Decimal(0)
  for (const row of rows) {
    if (row.transferPairId) continue
    const amount = new Decimal(row.amount)
    if (amount.isNegative()) expense = expense.plus(amount.abs())
    else if (!amount.isZero()) income = income.plus(amount)
  }
  return { income, expense }
}
