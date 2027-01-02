import Decimal from "decimal.js"
import { describe, expect, it } from "vitest"
import type { CategoryRow } from "@/lib/contas-data"
import type { CarteiraRow, EntryRow } from "@/lib/portfolio-view"
import {
  aggregateTopExpenses,
  answerQuestion,
  largestPosition,
  QUESTIONS,
  sumIncomeInYear,
  type AssistantFacts,
} from "./assistant-questions"

function entry(overrides: Partial<EntryRow> = {}): EntryRow {
  return {
    id: "e1",
    asset_id: "a1",
    entry_type: "buy",
    quantity: "1",
    unit_price: "10",
    fees: "0",
    factor: null,
    net_amount: "0",
    occurred_on: "2026-03-10",
    transfer_pair_id: null,
    ...overrides,
  }
}

function position(overrides: Partial<CarteiraRow> = {}): CarteiraRow {
  return {
    asset: {
      id: "a1",
      ticker: "PETR4",
      name: "Petrobras",
      asset_class: "stock_br",
      institution: null,
      currency: "BRL",
      price_mode: "market",
      manual_price: null,
      coingecko_id: null,
      indexer: null,
      rate: null,
      maturity: null,
    },
    quantity: new Decimal(10),
    averagePrice: new Decimal(10),
    totalCost: new Decimal(100),
    realizedProfit: new Decimal(0),
    marketValue: new Decimal(150),
    result: new Decimal(50),
    weight: 40,
    quote: null,
    accrued: false,
    accrualIncomplete: false,
    matured: false,
    ...overrides,
  }
}

function fullFacts(): AssistantFacts {
  return {
    netWorth: { value: "5000", investmentsOnly: false },
    dividendsYear: "120.5",
    resultYear: "-300",
    byClass: [
      { label: "stock_br", value: 70, text: "3500" },
      { label: "crypto", value: 30, text: "1500" },
    ],
    topExpenses: [
      { name: "Moradia", amount: "1200.00" },
      { name: "Alimentação", amount: "800.00" },
    ],
    cdiComparison: { dietzRate: "0.0532", cdiFactor: "1.045", incomplete: false },
    concentration: { label: "PETR4", weight: 42.5 },
  }
}

function emptyFacts(): AssistantFacts {
  return {
    netWorth: null,
    dividendsYear: null,
    resultYear: null,
    byClass: null,
    topExpenses: null,
    cdiComparison: null,
    concentration: null,
  }
}

describe("QUESTIONS", () => {
  it("lists the seven closed questions with unique ids", () => {
    expect(QUESTIONS).toHaveLength(7)
    const ids = QUESTIONS.map((q) => q.id)
    expect(new Set(ids).size).toBe(7)
  })

  it("uses pt-BR prompts that end with a question mark", () => {
    for (const q of QUESTIONS) {
      expect(q.prompt.endsWith("?")).toBe(true)
      expect(q.label.length).toBeGreaterThan(0)
    }
  })
})

describe("sumIncomeInYear", () => {
  it("sums dividend, JCP and FII income inside the year", () => {
    const rows = [
      entry({ entry_type: "dividend", net_amount: "100.10", occurred_on: "2026-03-05" }),
      entry({ entry_type: "jcp", net_amount: "50.25", occurred_on: "2026-06-15" }),
      entry({ entry_type: "fii_income", net_amount: "20", occurred_on: "2026-11-30" }),
    ]
    expect(sumIncomeInYear(rows, "2026")).toBe("170.35")
  })

  it("excludes non-income entry types and other years", () => {
    const rows = [
      entry({ entry_type: "buy", net_amount: "999", occurred_on: "2026-01-01" }),
      entry({ entry_type: "dividend", net_amount: "10", occurred_on: "2025-12-31" }),
      entry({ entry_type: "dividend", net_amount: "7", occurred_on: "2027-01-01" }),
    ]
    expect(sumIncomeInYear(rows, "2026")).toBeNull()
  })

  it("returns null when the year has no income entries", () => {
    expect(sumIncomeInYear([], "2026")).toBeNull()
  })
})

describe("aggregateTopExpenses", () => {
  const categories: CategoryRow[] = [
    { id: "c1", name: "Alimentação", kind: "expense" },
    { id: "c2", name: "Moradia", kind: "expense" },
  ]

  it("groups negative unpaired amounts by category, largest first, capped", () => {
    const rows = [
      { amount: "-50.25", category_id: "c1", transfer_pair_id: null },
      { amount: "-30.75", category_id: "c1", transfer_pair_id: null },
      { amount: "-200", category_id: "c2", transfer_pair_id: null },
      { amount: "-999", category_id: null, transfer_pair_id: null },
      { amount: "-500", category_id: "c1", transfer_pair_id: "pair-1" },
      { amount: "1000", category_id: "c2", transfer_pair_id: null },
    ]
    expect(aggregateTopExpenses(rows, categories, 2)).toEqual([
      { name: "Sem categoria", amount: "999.00" },
      { name: "Moradia", amount: "200.00" },
    ])
  })

  it("groups rows whose category is no longer known under Sem categoria", () => {
    const rows = [{ amount: "-10", category_id: "gone", transfer_pair_id: null }]
    expect(aggregateTopExpenses(rows, categories, 5)).toEqual([
      { name: "Sem categoria", amount: "10.00" },
    ])
  })

  it("returns an empty list when there are no expenses", () => {
    expect(aggregateTopExpenses([], categories, 5)).toEqual([])
  })
})

describe("largestPosition", () => {
  it("picks the highest-weight held position", () => {
    const rows = [
      position({ weight: 40 }),
      position({
        weight: 55,
        asset: { ...position().asset, id: "a2", ticker: "VALE3" },
      }),
      position({ weight: null }),
      position({ quantity: new Decimal(0), weight: 0 }),
    ]
    expect(largestPosition(rows)).toEqual({ label: "VALE3", weight: 55 })
  })

  it("returns null when no position carries weight", () => {
    expect(largestPosition([position({ weight: null }), position({ weight: 0 })])).toBeNull()
    expect(largestPosition([])).toBeNull()
  })
})

describe("answerQuestion", () => {
  it("answers every question from full facts", () => {
    const facts = fullFacts()
    for (const q of QUESTIONS) {
      const answer = answerQuestion(q.id, facts)
      expect(answer.id).toBe(q.id)
      expect(answer.state).toBe("answered")
      expect(answer.text).not.toBe("Dados ausentes.")
    }
  })

  it("returns the missing state for every question without facts", () => {
    for (const q of QUESTIONS) {
      const answer = answerQuestion(q.id, emptyFacts())
      expect(answer.state).toBe("missing")
      expect(answer.text).toBe("Dados ausentes.")
    }
  })

  it("formats the net worth and notes investments-only data", () => {
    const answer = answerQuestion("net_worth", {
      ...emptyFacts(),
      netWorth: { value: "5000", investmentsOnly: true },
    })
    expect(answer.text).toBe(
      "Patrimônio atual: R$ 5.000,00. Investimentos; sem saldos bancários, outros bens ou dívidas ainda.",
    )
  })

  it("formats dividends of the year", () => {
    const answer = answerQuestion("dividends_year", { ...emptyFacts(), dividendsYear: "120.5" })
    expect(answer.text).toBe("Dividendos, JCP e renda de FIIs no ano: R$ 120,50.")
  })

  it("formats a negative annual result", () => {
    const answer = answerQuestion("result_year", { ...emptyFacts(), resultYear: "-300" })
    expect(answer.text).toBe("Resultado no ano: -R$ 300,00 (realizado + renda − taxas).")
  })

  it("lists each class with its share in pt-BR percent format", () => {
    const answer = answerQuestion("by_class", {
      ...emptyFacts(),
      byClass: [
        { label: "stock_br", value: 70, text: "3500" },
        { label: "crypto", value: 30, text: "1500" },
      ],
    })
    expect(answer.text).toBe("Ação BR: R$ 3.500,00 (70,0%)\nCripto: R$ 1.500,00 (30,0%)")
  })

  it("lists the largest expenses under a header line", () => {
    const answer = answerQuestion("top_expenses", {
      ...emptyFacts(),
      topExpenses: [
        { name: "Moradia", amount: "1200.00" },
        { name: "Alimentação", amount: "800.00" },
      ],
    })
    expect(answer.text).toBe(
      "Maiores gastos desde o início:\nMoradia: R$ 1.200,00\nAlimentação: R$ 800,00",
    )
  })

  it("compares the annual Dietz result with the CDI and flags gaps", () => {
    const answer = answerQuestion("cdi_comparison", {
      ...emptyFacts(),
      cdiComparison: { dietzRate: "0.0532", cdiFactor: "1.045", incomplete: true },
    })
    expect(answer.text).toBe(
      "No ano: Dietz 5,32% vs CDI 4,50%. Comparação incompleta: lacunas nas séries do período.",
    )
  })

  it("names the largest concentration with one decimal", () => {
    const answer = answerQuestion("concentration", {
      ...emptyFacts(),
      concentration: { label: "PETR4", weight: 42.5 },
    })
    expect(answer.text).toBe("Maior concentração: PETR4 com 42,5% do patrimônio.")
  })

  it("keeps the missing state for a CDI comparison without series", () => {
    const answer = answerQuestion("cdi_comparison", emptyFacts())
    expect(answer.state).toBe("missing")
    expect(answer.text).toBe("Dados ausentes.")
  })
})
