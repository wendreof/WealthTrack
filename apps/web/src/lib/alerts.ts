import { weightPercent } from "./weights.ts"

export type AlertType = "daily_summary" | "stale_quote" | "concentration" | "due_soon"

export const ALERT_TYPES: readonly AlertType[] = [
  "daily_summary",
  "stale_quote",
  "concentration",
  "due_soon",
]

export const ALERT_DEFAULT_THRESHOLDS: Record<Exclude<AlertType, "daily_summary">, number> = {
  stale_quote: 30,
  concentration: 25,
  due_soon: 7,
}

export interface AlertRuleInput {
  type: AlertType
  threshold: string | number | null
  enabled: boolean
  last_sent_at: string | null
}

export interface ManualQuoteFact {
  label: string
  manualPriceAt: string | null
}

export interface PositionFact {
  label: string
  value: string
}

export interface NextChargeFact {
  label: string
  date: string
}

export interface AlertFacts {
  netWorth: string | null
  dayResult: string | null
  manualQuotes: readonly ManualQuoteFact[]
  positions: readonly PositionFact[]
  nextCharges: readonly NextChargeFact[]
}

export interface Alert {
  type: AlertType
  title: string
  body: string
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
const spDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

export function saoPauloDate(now: Date): string {
  return spDay.format(now)
}

export function isSendable(rule: Pick<AlertRuleInput, "last_sent_at">, now: Date): boolean {
  if (!rule.last_sent_at) return true
  const sent = new Date(rule.last_sent_at)
  if (Number.isNaN(sent.getTime())) return true
  return saoPauloDate(sent) < saoPauloDate(now)
}

function dayDiff(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`)
  const b = Date.parse(`${to}T00:00:00Z`)
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.NaN
  return Math.round((b - a) / 86_400_000)
}

export function thresholdOf(
  rule: AlertRuleInput | undefined,
  type: Exclude<AlertType, "daily_summary">,
): number {
  const raw = rule?.threshold
  if (raw !== null && raw !== undefined) {
    const n = Number(raw)
    if (Number.isFinite(n) && n > 0) return n
  }
  return ALERT_DEFAULT_THRESHOLDS[type]
}

function listLabels(labels: readonly string[], max = 3): string {
  if (labels.length <= max) return labels.join(", ")
  return `${labels.slice(0, max).join(", ")} e mais ${labels.length - max}`
}

function formatDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
}

export function evaluateAlerts(
  facts: AlertFacts,
  rules: readonly AlertRuleInput[],
  now: Date,
): Alert[] {
  const alerts: Alert[] = []
  const today = saoPauloDate(now)

  for (const type of ALERT_TYPES) {
    const rule = rules.find((r) => r.type === type)
    const enabled = rule?.enabled ?? true
    if (!enabled) continue
    if (!isSendable(rule ?? { last_sent_at: null }, now)) continue

    if (type === "daily_summary") {
      const parts: string[] = []
      if (facts.netWorth !== null) parts.push(`Patrimônio: ${brl.format(Number(facts.netWorth))}`)
      if (facts.dayResult !== null) {
        parts.push(`Resultado do dia: ${brl.format(Number(facts.dayResult))}`)
      }
      if (parts.length > 0) {
        alerts.push({ type, title: "Resumo do dia", body: parts.join(" · ") })
      }
      continue
    }

    if (type === "stale_quote") {
      const limit = thresholdOf(rule, "stale_quote")
      const stale: string[] = []
      for (const quote of facts.manualQuotes) {
        if (!quote.manualPriceAt) continue
        const age = dayDiff(saoPauloDate(new Date(quote.manualPriceAt)), today)
        if (Number.isFinite(age) && age >= limit) stale.push(quote.label)
      }
      if (stale.length > 0) {
        alerts.push({
          type,
          title: "Cotação manual desatualizada",
          body: `Cotação manual sem atualização há mais de ${limit} dias: ${listLabels(stale)}.`,
        })
      }
      continue
    }

    if (type === "concentration") {
      const limit = thresholdOf(rule, "concentration")
      const values = facts.positions.filter(
        (p) => Number.isFinite(Number(p.value)) && Number(p.value) >= 0,
      )
      const total = values.reduce((sum, p) => sum + Number(p.value), 0)
      if (values.length === 0 || total <= 0) continue
      const totalStr = String(total)
      let heaviest: { label: string; pct: number } | null = null
      for (const p of values) {
        const pct = weightPercent(p.value, totalStr)
        if (pct !== null && (heaviest === null || pct > heaviest.pct)) {
          heaviest = { label: p.label, pct }
        }
      }
      if (heaviest && heaviest.pct > limit) {
        const pct = heaviest.pct.toFixed(1).replace(".", ",")
        alerts.push({
          type,
          title: "Concentração acima do limite",
          body: `Maior concentração: ${heaviest.label} com ${pct}% da carteira (limite: ${String(limit).replace(".", ",")}%).`,
        })
      }
      continue
    }

    const window = thresholdOf(rule, "due_soon")
    const due = facts.nextCharges.filter((charge) => {
      const diff = dayDiff(today, charge.date)
      return Number.isFinite(diff) && diff >= 0 && diff <= window
    })
    if (due.length > 0) {
      const entries = due.map((charge) => `${charge.label} em ${formatDate(charge.date)}`)
      alerts.push({
        type,
        title: "Vencimentos próximos",
        body: `Em até ${window} dias: ${listLabels(entries)}.`,
      })
    }
  }

  return alerts
}
