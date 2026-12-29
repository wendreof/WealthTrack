import { useEffect, useRef, useState } from "react"
import { accumulateRateFactor, modifiedDietz, type IndexPoint } from "@wealthtrack/domain"
import {
  aggregateTopExpenses,
  answerQuestion,
  largestPosition,
  QUESTIONS,
  sumIncomeInYear,
  type Answer,
  type AssistantFacts,
  type ExpenseRow,
} from "@/lib/assistant-questions"
import { ensureSeries } from "@/lib/bcb-series"
import { genericError, loadCarteiraData } from "@/lib/carteira-data"
import {
  askOllama,
  OLLAMA_CORS_HINT,
  OLLAMA_STORAGE_KEY,
  ollamaFailureMessage,
  resolvePanel,
  type ModelSlot,
} from "@/lib/ollama"
import { computeComposition, linkedAccountIds } from "@/lib/patrimonio"
import { loadCategories, loadPatrimonioExtra } from "@/lib/patrimonio-data"
import {
  computeCarteira,
  computeDashboard,
  toDomainInput,
  type AccrualContext,
} from "@/lib/portfolio-view"
import { supabase } from "@/lib/supabase"

function isoToday(now: Date = new Date()): string {
  const mm = String(now.getMonth() + 1).padStart(2, "0")
  const dd = String(now.getDate()).padStart(2, "0")
  return `${now.getFullYear()}-${mm}-${dd}`
}

async function loadExpenseRows(): Promise<ExpenseRow[] | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from("bank_transactions")
    .select("amount,category_id,transfer_pair_id")
  if (error) return null
  return (data ?? []) as ExpenseRow[]
}

export function AssistentePage() {
  const [message, setMessage] = useState("")
  const [answers, setAnswers] = useState<Answer[] | null>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [ollamaEnabled, setOllamaEnabled] = useState(
    () => localStorage.getItem(OLLAMA_STORAGE_KEY) === "1",
  )
  const [modelSlots, setModelSlots] = useState<Record<string, ModelSlot>>({})
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const startedRef = useRef<Set<string>>(new Set())
  const controllerRef = useRef<AbortController | null>(null)
  const modelSlotsRef = useRef<Record<string, ModelSlot>>({})
  const updateSlot = (id: string, slot: ModelSlot) => {
    modelSlotsRef.current = { ...modelSlotsRef.current, [id]: slot }
    setModelSlots(modelSlotsRef.current)
  }

  useEffect(() => {
    void (async () => {
      const [loaded, extra, categories, expenseRows] = await Promise.all([
        loadCarteiraData(),
        loadPatrimonioExtra(),
        loadCategories(),
        loadExpenseRows(),
      ])
      if (!loaded) {
        setMessage(genericError)
        return
      }
      const now = new Date()
      const today = isoToday(now)
      const yyyy = String(now.getFullYear())
      const yearStart = `${yyyy}-01-01`
      const firstEntry = loaded.entries.reduce(
        (min, e) => (e.occurred_on < min ? e.occurred_on : min),
        today,
      )
      const neededFrom = firstEntry < yearStart ? firstEntry : yearStart
      let accrualCtx: AccrualContext | null = loaded.accrual
      let series: Map<number, IndexPoint[]> | null = loaded.accrual
        ? new Map(loaded.accrual.seriesByCode)
        : null
      if (!series && loaded.entries.length > 0) {
        try {
          series = await ensureSeries(neededFrom, today)
          accrualCtx = { seriesByCode: series, asOf: today }
        } catch {
          series = null
        }
      }
      const data = computeDashboard(loaded.assets, loaded.entries, now, loaded.quotes, accrualCtx)
      const linked = linkedAccountIds(loaded.entries)
      const composition = extra
        ? computeComposition({
            investments: data.patrimony,
            accounts: extra.accounts,
            bankRows: extra.bankRows,
            otherAssets: extra.otherAssets,
            liabilities: extra.liabilities,
            linkedAccounts: linked,
          })
        : null
      const hasExtra =
        composition !== null &&
        (composition.hasBank || composition.hasOther || composition.hasLiabilities)
      let cdiComparison: AssistantFacts["cdiComparison"] = null
      if (series && loaded.entries.length > 0) {
        const dietz = modifiedDietz(loaded.entries.map(toDomainInput), yearStart, today)
        const cdi = accumulateRateFactor(series.get(12) ?? [], yearStart, today, "daily")
        if (dietz.rate !== null) {
          cdiComparison = {
            dietzRate: dietz.rate.toString(),
            cdiFactor: cdi.factor.toString(),
            incomplete: !cdi.complete,
          }
        }
      }
      const facts: AssistantFacts = {
        netWorth:
          data.hasEntries || hasExtra
            ? {
                value: (composition ? composition.net : data.patrimony).toString(),
                investmentsOnly: !hasExtra,
              }
            : null,
        dividendsYear: sumIncomeInYear(loaded.entries, yyyy),
        resultYear: data.hasEntries ? data.year.net.toString() : null,
        byClass: data.byClass,
        topExpenses:
          categories && expenseRows ? aggregateTopExpenses(expenseRows, categories, 3) : null,
        cdiComparison,
        concentration: largestPosition(
          computeCarteira(loaded.assets, loaded.entries, loaded.quotes, accrualCtx),
        ),
      }
      setAnswers(QUESTIONS.map((q) => answerQuestion(q.id, facts)))
    })()
  }, [])

  useEffect(() => {
    tabRefs.current[selectedIndex]?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [selectedIndex])

  useEffect(() => {
    if (!ollamaEnabled || !answers) return
    const question = QUESTIONS[selectedIndex]
    const computed = answers[selectedIndex]
    if (computed.state === "missing") return
    const started = startedRef.current
    if (started.has(question.id)) return
    if (modelSlotsRef.current[question.id]?.text) return
    started.add(question.id)
    const controller = new AbortController()
    controllerRef.current = controller
    updateSlot(question.id, { pending: true })
    void (async () => {
      const result = await askOllama(question.prompt, computed.text, controller.signal)
      if (controller.signal.aborted) {
        started.delete(question.id)
        if (modelSlotsRef.current[question.id]?.pending) updateSlot(question.id, {})
        return
      }
      updateSlot(
        question.id,
        result.ok ? { text: result.text } : { error: ollamaFailureMessage(result.reason) },
      )
    })()
    return () => {
      controller.abort()
      started.delete(question.id)
    }
  }, [selectedIndex, ollamaEnabled, answers])

  const toggleOllama = (on: boolean) => {
    setOllamaEnabled(on)
    if (on) localStorage.setItem(OLLAMA_STORAGE_KEY, "1")
    else localStorage.removeItem(OLLAMA_STORAGE_KEY)
    controllerRef.current?.abort()
    startedRef.current.clear()
    modelSlotsRef.current = {}
    setModelSlots({})
  }

  if (message) {
    return (
      <main className="mx-auto w-full max-w-4xl p-4">
        <p role="alert" className="text-sm">
          {message}
        </p>
      </main>
    )
  }

  if (!answers) {
    return (
      <main className="mx-auto w-full max-w-4xl p-4">
        <p className="text-sm text-muted-foreground">Carregando…</p>
      </main>
    )
  }

  const selected = QUESTIONS[selectedIndex]
  const answer = answers[selectedIndex]
  const panel = resolvePanel(ollamaEnabled, answer.state === "missing", modelSlots[selected.id])

  const moveFocus = (next: number) => {
    setSelectedIndex(next)
    tabRefs.current[next]?.focus()
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">Assistente</h1>
      <p className="text-sm text-muted-foreground">
        Perguntas fechadas respondidas com os dados da sua carteira e dos seus extratos.
      </p>
      <div className="rounded-lg border border-border p-4">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={ollamaEnabled}
            onChange={(e) => toggleOllama(e.target.checked)}
            aria-describedby="ollama-hint"
          />
          Usar o modelo local (Ollama) para redigir as respostas
        </label>
        <p id="ollama-hint" className="mt-2 text-xs text-muted-foreground">
          {OLLAMA_CORS_HINT}
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <div
          role="tablist"
          aria-label="Perguntas do assistente"
          className="flex overflow-x-auto"
        >
          {QUESTIONS.map((q, i) => (
            <button
              key={q.id}
              type="button"
              role="tab"
              id={`assistente-tab-${q.id}`}
              aria-selected={i === selectedIndex}
              tabIndex={i === selectedIndex ? 0 : -1}
              className="flex-none"
              onClick={() => setSelectedIndex(i)}
              onKeyDown={(e) => {
                let next: number | null = null
                if (e.key === "ArrowRight") next = (i + 1) % QUESTIONS.length
                else if (e.key === "ArrowLeft") next = (i - 1 + QUESTIONS.length) % QUESTIONS.length
                else if (e.key === "Home") next = 0
                else if (e.key === "End") next = QUESTIONS.length - 1
                if (next === null) return
                e.preventDefault()
                moveFocus(next)
              }}
              ref={(el) => {
                tabRefs.current[i] = el
              }}
            >
              {q.label}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          aria-labelledby={`assistente-tab-${selected.id}`}
          tabIndex={0}
          className="rounded-lg border border-border p-4"
        >
          <h2 className="text-base font-semibold">{selected.prompt}</h2>
          {panel.source === "model" ? (
            <>
              <p role="status" className="mt-2 text-xs text-muted-foreground">
                {panel.notice}
              </p>
              <p className="mt-2 whitespace-pre-line text-sm">
                {modelSlots[selected.id].text ?? ""}
              </p>
            </>
          ) : (
            <>
              {panel.source === "pending" && (
                <p role="status" className="mt-2 text-xs text-muted-foreground">
                  {panel.notice}
                </p>
              )}
              {panel.source === "error" && (
                <p role="alert" className="mt-2 text-sm">
                  {panel.notice}
                </p>
              )}
              <p
                className={
                  answer.state === "missing"
                    ? "mt-2 text-sm text-muted-foreground"
                    : "mt-2 whitespace-pre-line text-sm"
                }
              >
                {answer.text}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
