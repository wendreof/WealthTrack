import Decimal from "decimal.js"
import { ASSET_CLASS_LABELS, formatBRL } from "@/lib/asset-schema"
import type { CategoryRow } from "@/lib/contas-data"
import { assetLabel, type CarteiraRow, type EntryRow } from "@/lib/portfolio-view"

export type QuestionId =
  | "net_worth"
  | "dividends_year"
  | "result_year"
  | "by_class"
  | "top_expenses"
  | "cdi_comparison"
  | "concentration"

export interface Question {
  id: QuestionId
  
  label: string
  prompt: string
}

export const QUESTIONS: readonly Question[] = [
  { id: "net_worth", label: "Patrimônio", prompt: "Qual é o meu patrimônio atual?" },
  { id: "dividends_year", label: "Dividendos", prompt: "Quanto recebi de dividendos no ano?" },
  { id: "result_year", label: "Resultado", prompt: "Como foi o resultado no ano?" },
  { id: "by_class", label: "Classes", prompt: "Quanto tenho em cada classe?" },
  { id: "top_expenses", label: "Gastos", prompt: "Quais são os maiores gastos?" },
  { id: "cdi_comparison", label: "CDI", prompt: "Como foi o resultado comparado ao CDI?" },
  { id: "concentration", label: "Concentração", prompt: "Qual é a minha maior concentração?" },
]

export const MISSING_TEXT = "Dados ausentes."

export interface ExpenseFact {
  name: string
  
  amount: string
}

export interface AssistantFacts {
  netWorth: { value: string; investmentsOnly: boolean } | null
  dividendsYear: string | null
  resultYear: string | null
  byClass: readonly { label: string; value: number; text: string }[] | null
  topExpenses: readonly ExpenseFact[] | null
  cdiComparison: { dietzRate: string; cdiFactor: string; incomplete: boolean } | null
  concentration: { label: string; weight: number } | null
}

export interface Answer {
  id: QuestionId
  state: "answered" | "missing"
  text: string
}

export const INCOME_TYPES: ReadonlySet<string> = new Set(["dividend", "jcp", "fii_income"])

export function sumIncomeInYear(entries: readonly EntryRow[], year: string): string | null {
  let sum = new Decimal(0)
  let found = false
  for (const entry of entries) {
    if (!INCOME_TYPES.has(entry.entry_type)) continue
    if (!entry.occurred_on.startsWith(year)) continue
    sum = sum.plus(entry.net_amount)
    found = true
  }
  return found ? sum.toFixed(2) : null
}

export interface ExpenseRow {
  amount: string
  category_id: string | null
  transfer_pair_id: string | null
}

export function aggregateTopExpenses(
  rows: readonly ExpenseRow[],
  categories: readonly CategoryRow[],
  limit: number,
): ExpenseFact[] {
  const nameById = new Map(categories.map((c) => [c.id, c.name]))
  const totals = new Map<string, Decimal>()
  for (const row of rows) {
    if (row.transfer_pair_id !== null) continue
    const amount = new Decimal(row.amount)
    if (!amount.isNegative()) continue
    const name = row.category_id ? (nameById.get(row.category_id) ?? "Sem categoria") : "Sem categoria"
    totals.set(name, (totals.get(name) ?? new Decimal(0)).plus(amount.abs()))
  }
  return [...totals.entries()]
    .map(([name, total]) => ({ name, amount: total.toFixed(2) }))
    .sort((a, b) => {
      const cmp = new Decimal(b.amount).comparedTo(a.amount)
      return cmp === 0 ? a.name.localeCompare(b.name) : cmp
    })
    .slice(0, limit)
}

export function largestPosition(
  rows: readonly CarteiraRow[],
): { label: string; weight: number } | null {
  let best: { label: string; weight: number } | null = null
  for (const row of rows) {
    if (row.weight === null || row.quantity.isZero() || row.weight <= 0) continue
    if (best === null || row.weight > best.weight) {
      best = { label: assetLabel(row.asset), weight: row.weight }
    }
  }
  return best
}

function pct2(rate: Decimal): string {
  return `${rate.times(100).toFixed(2).replace(".", ",")}%`
}

function factorPct(factor: Decimal): string {
  return `${factor.minus(1).times(100).toFixed(2).replace(".", ",")}%`
}

function pct1(value: number): string {
  return `${value.toFixed(1).replace(".", ",")}%`
}

function missing(id: QuestionId): Answer {
  return { id, state: "missing", text: MISSING_TEXT }
}

export function answerQuestion(id: QuestionId, facts: AssistantFacts): Answer {
  switch (id) {
    case "net_worth": {
      if (!facts.netWorth) return missing(id)
      const base = `Patrimônio atual: ${formatBRL(facts.netWorth.value)}.`
      return {
        id,
        state: "answered",
        text: facts.netWorth.investmentsOnly
          ? `${base} Investimentos; sem saldos bancários, outros bens ou dívidas ainda.`
          : base,
      }
    }
    case "dividends_year": {
      if (facts.dividendsYear === null) return missing(id)
      return {
        id,
        state: "answered",
        text: `Dividendos, JCP e renda de FIIs no ano: ${formatBRL(facts.dividendsYear)}.`,
      }
    }
    case "result_year": {
      if (facts.resultYear === null) return missing(id)
      return {
        id,
        state: "answered",
        text: `Resultado no ano: ${formatBRL(facts.resultYear)} (realizado + renda − taxas).`,
      }
    }
    case "by_class": {
      const classes = facts.byClass
      if (!classes || classes.length === 0) return missing(id)
      const total = classes.reduce((sum, c) => sum + c.value, 0)
      const lines = classes.map((c) => {
        const label = ASSET_CLASS_LABELS[c.label as keyof typeof ASSET_CLASS_LABELS] ?? c.label
        const pct = total > 0 ? ((c.value / total) * 100).toFixed(1).replace(".", ",") : "0,0"
        return `${label}: ${formatBRL(c.text)} (${pct}%)`
      })
      return { id, state: "answered", text: lines.join("\n") }
    }
    case "top_expenses": {
      const expenses = facts.topExpenses
      if (!expenses || expenses.length === 0) return missing(id)
      const lines = expenses.map((e) => `${e.name}: ${formatBRL(e.amount)}`)
      return { id, state: "answered", text: `Maiores gastos desde o início:\n${lines.join("\n")}` }
    }
    case "cdi_comparison": {
      const cdi = facts.cdiComparison
      if (!cdi) return missing(id)
      const base = `No ano: Dietz ${pct2(new Decimal(cdi.dietzRate))} vs CDI ${factorPct(new Decimal(cdi.cdiFactor))}.`
      return {
        id,
        state: "answered",
        text: cdi.incomplete
          ? `${base} Comparação incompleta: lacunas nas séries do período.`
          : base,
      }
    }
    case "concentration": {
      const c = facts.concentration
      if (!c) return missing(id)
      return {
        id,
        state: "answered",
        text: `Maior concentração: ${c.label} com ${pct1(c.weight)} do patrimônio.`,
      }
    }
  }
}
