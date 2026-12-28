import {
  detectRecurring,
  type RecurrenceRow,
  type RecurrenceSuggestion,
} from "@wealthtrack/imports"

/**
 * Recurrence suggestions at read time (Phase 4 tracer 7).
 *
 * Nothing is persisted server-side: dismissal and category rules live in
 * localStorage (documented choice — no schema churn). The heuristic itself
 * runs on every read from `@wealthtrack/imports`. Paired transfer rows are
 * excluded — they are transfers, not subscriptions, and their category is
 * locked to `kind = transfer` by the DB trigger.
 */

export const RECURRENCE_DISMISS_KEY = "wt-recurrence-dismissed"
export const CATEGORY_RULES_KEY = "wt-category-rules"

export interface RecurrenceAccount {
  id: string
  name: string
}

export interface RecurrenceBankRow {
  accountId: string
  postedDate: string
  amount: string
  description: string
  transferPairId: string | null
}

export interface RecurrenceView extends RecurrenceSuggestion {
  accountNames: string[]
}

export interface CategoryRule {
  /** Exact raw description the rule applies to. */
  description: string
  categoryId: string
}

/** Suggestion list for the patrimony page: heuristic + account names. */
export function buildSuggestions(
  accounts: readonly RecurrenceAccount[],
  rows: readonly RecurrenceBankRow[],
): RecurrenceView[] {
  const names = new Map(accounts.map((a) => [a.id, a.name]))
  const eligible: RecurrenceRow[] = rows
    .filter((r) => r.transferPairId === null)
    .map((r) => ({
      accountId: r.accountId,
      description: r.description,
      amount: r.amount,
      postedDate: r.postedDate,
    }))
  return detectRecurring(eligible).map((s) => ({
    ...s,
    accountNames: s.accountIds.map((id) => names.get(id) ?? id),
  }))
}

/* ---------- dismissal (localStorage) ---------- */

export function parseDismissed(json: string | null): Set<string> {
  if (!json) return new Set()
  try {
    const parsed: unknown = JSON.parse(json)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((v): v is string => typeof v === "string"))
  } catch {
    return new Set()
  }
}

export function serializeDismissed(dismissed: ReadonlySet<string>): string {
  return JSON.stringify([...dismissed])
}

/* ---------- category rules (localStorage) ---------- */

export function parseCategoryRules(json: string | null): CategoryRule[] {
  if (!json) return []
  try {
    const parsed: unknown = JSON.parse(json)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (r): r is CategoryRule =>
        typeof r === "object" &&
        r !== null &&
        typeof (r as CategoryRule).description === "string" &&
        typeof (r as CategoryRule).categoryId === "string",
    )
  } catch {
    return []
  }
}

export function serializeCategoryRules(rules: readonly CategoryRule[]): string {
  return JSON.stringify(rules)
}

/** One rule per exact description: creating again replaces the old target. */
export function withRule(rules: readonly CategoryRule[], rule: CategoryRule): CategoryRule[] {
  return [...rules.filter((r) => r.description !== rule.description), rule]
}

/** Exact-description lookup used when applying rules at import time. */
export function rulesForDescriptions(
  rules: readonly CategoryRule[],
  descriptions: readonly string[],
): CategoryRule[] {
  const wanted = new Set(descriptions)
  return rules.filter((r) => wanted.has(r.description))
}
