import { describe, expect, test } from "vitest"
import { mapB3Movement, mapB3Rows, parseB3Sheet } from "./b3"

// Synthetic PII-free fixtures shaped like the B3 Investidor Excel exports
// (movimentação: sheet header row 0, 344-row sample described in issue #66).
const MOVIMENTACAO = [
  [
    "Entrada/Saída",
    "Data",
    "Movimentação",
    "Produto",
    "Instituição",
    "Quantidade",
    "Preço unitário",
    "Valor da Operação",
  ],
  [
    "Credito",
    "29/12/2025",
    "Transferência - Liquidação",
    "PETR4 - PETROBRAS PN",
    "NU INVESTIMENTOS S.A. - CTVM",
    "100",
    "30.50",
    "3050.00",
  ],
  [
    "Debito",
    "15/01/2026",
    "Dividendo",
    "TAEE11 - TAESA UNT N2",
    "NU INVESTIMENTOS S.A. - CTVM",
    "50",
    "1.21",
    "60.50",
  ],
  [
    "Credito",
    "20/01/2026",
    "Juros Sobre Capital Próprio",
    "VALE3 - VALE ON",
    "NU INVESTIMENTOS S.A. - CTVM",
    "10",
    "2.03",
    "20.30",
  ],
  [
    "Credito",
    "01/02/2026",
    "Rendimento",
    "BOVA11 - IBOVESP ETF",
    "NU INVESTIMENTOS S.A. - CTVM",
    "5",
    "0.203",
    "1.015",
  ],
  [
    "Debito",
    "10/03/2026",
    "Compra",
    "ITSA4 - ITAUSA PN",
    "NU INVESTIMENTOS S.A. - CTVM",
    "200",
    "9.80",
    "1960.00",
  ],
  [
    "Debito",
    "11/03/2026",
    "Venda",
    "ITSA4 - ITAUSA PN",
    "NU INVESTIMENTOS S.A. - CTVM",
    "50",
    "10.20",
    "510.00",
  ],
  [
    "Credito",
    "12/03/2026",
    "Aplicação",
    "CDB123 - CDB BANCO X",
    "NU INVESTIMENTOS S.A. - CTVM",
    "1",
    "1000.00",
    "1000.00",
  ],
  [
    "Debito",
    "13/03/2026",
    "Resgate",
    "CDB123 - CDB BANCO X",
    "NU INVESTIMENTOS S.A. - CTVM",
    "1",
    "1000.00",
    "400.00",
  ],
  [
    "Credito",
    "14/03/2026",
    "Direito de Subscrição",
    "EMBRA3 - EMBRAER ON",
    "NU INVESTIMENTOS S.A. - CTVM",
    "31",
    " - ",
    " - ",
  ],
]

const NEGOCIACAO = [
  ["Data", "Movimentação", "Produto", "Instituição", "Quantidade", "Preço unitário", "Valor da Operação"],
  ["20/03/2026", "Compra", "PETR4 - PETROBRAS PN", "NU INVESTIMENTOS S.A. - CTVM", "100", "29.90", "2990.00"],
  ["21/03/2026", "Venda", "PETR4 - PETROBRAS PN", "NU INVESTIMENTOS S.A. - CTVM", "40", "31.00", "1240.00"],
]

describe("parseB3Sheet (movimentação)", () => {
  test("parses rows: ISO dates, side, ticker, decimal strings", () => {
    const r = parseB3Sheet(MOVIMENTACAO)
    expect(r.ok).toBe(true)
    expect(r.errors).toEqual([])
    expect(r.rows).toHaveLength(9)

    const first = r.rows[0]!
    expect(first.occurredOn).toBe("2025-12-29")
    expect(first.side).toBe("credit")
    expect(first.movement).toBe("Transferência - Liquidação")
    expect(first.ticker).toBe("PETR4")
    expect(first.institution).toBe("NU INVESTIMENTOS S.A. - CTVM")
    expect(first.quantity).toBe("100")
    expect(first.unitPrice).toBe("30.5")
    expect(first.netAmount).toBe("3050")

    expect(r.rows[1]!.side).toBe("debit")
    expect(r.rows[1]!.occurredOn).toBe("2026-01-15")
  })

  test("placeholder cells ( - ) become null amounts, not errors", () => {
    const r = parseB3Sheet(MOVIMENTACAO)
    const rights = r.rows[8]!
    expect(rights.movement).toBe("Direito de Subscrição")
    expect(rights.quantity).toBe("31")
    expect(rights.unitPrice).toBeNull()
    expect(rights.netAmount).toBeNull()
    expect(r.errors).toEqual([])
  })

  test("unparseable date or missing product is an error", () => {
    const grid = [MOVIMENTACAO[0]!, ["Credito", "31/02/2026", "Compra", "X - Y", "B", "1", "1.00", "1.00"]]
    const r = parseB3Sheet(grid)
    expect(r.ok).toBe(false)
    expect(r.errors).toHaveLength(1)
    expect(r.errors[0]!.reason).toBe("unparseable date")
  })

  test("missing required column fails the sheet", () => {
    const r = parseB3Sheet([["Data", "Produto"], ["29/12/2025", "X - Y"]])
    expect(r.ok).toBe(false)
    expect(r.errors[0]!.reason).toBe("missing required columns")
  })

  test("empty grid fails", () => {
    const r = parseB3Sheet([])
    expect(r.ok).toBe(false)
    expect(r.errors[0]!.reason).toBe("empty file")
  })

  test("numeric cells and short rows normalize through cellText", () => {
    const grid = [
      MOVIMENTACAO[0]!,
      ["Credito", "03/04/2026", "Compra", "X - Y", "B", 100, 30.5, 3050],
      ["Credito", "02/04/2026", "Compra", "X - Y"],
    ]
    const r = parseB3Sheet(grid)
    expect(r.ok).toBe(true)
    expect(r.rows[0]!.quantity).toBe("100")
    expect(r.rows[0]!.unitPrice).toBe("30.5")
    expect(r.rows[0]!.netAmount).toBe("3050")
    // Short row: missing cells read as empty; amounts become null, not errors.
    expect(r.rows[1]!.quantity).toBeNull()
    expect(r.rows[1]!.unitPrice).toBeNull()
    expect(r.rows[1]!.netAmount).toBeNull()
  })

  test("unrecognized side value becomes null", () => {
    const grid = [MOVIMENTACAO[0]!, ["N/A", "02/04/2026", "Compra", "X - Y", "B", "1", "1.00", "1.00"]]
    const r = parseB3Sheet(grid)
    expect(r.ok).toBe(true)
    expect(r.rows[0]!.side).toBeNull()
  })

  test("missing movement or product is an error", () => {
    const noMovement = parseB3Sheet([
      MOVIMENTACAO[0]!,
      ["Credito", "02/04/2026", "", "X - Y", "B", "1", "1.00", "1.00"],
    ])
    expect(noMovement.ok).toBe(false)
    expect(noMovement.errors[0]!.reason).toBe("missing movement")

    const noProduct = parseB3Sheet([
      MOVIMENTACAO[0]!,
      ["Credito", "02/04/2026", "Compra", "", "B", "1", "1.00", "1.00"],
    ])
    expect(noProduct.ok).toBe(false)
    expect(noProduct.errors[0]!.reason).toBe("missing product")
  })
})

describe("parseB3Sheet (negociação, no Entrada/Saída column)", () => {
  test("trades parse with side null", () => {
    const r = parseB3Sheet(NEGOCIACAO)
    expect(r.ok).toBe(true)
    expect(r.rows).toHaveLength(2)
    expect(r.rows[0]!.side).toBeNull()
    expect(r.rows[0]!.movement).toBe("Compra")
    expect(r.rows[0]!.ticker).toBe("PETR4")
    expect(r.rows[1]!.movement).toBe("Venda")
  })
})

describe("mapB3Movement", () => {
  test.each([
    ["Compra", "buy"],
    ["Venda", "sell"],
    ["Dividendo", "dividend"],
    ["Juros Sobre Capital Próprio", "jcp"],
    ["Rendimento", "fii_income"],
    ["Aplicação", "application"],
    ["Resgate", "redemption"],
    ["Transferência - Liquidação", "buy"],
  ] as const)("%s → %s", (movement, type) => {
    expect(mapB3Movement(movement)).toBe(type)
  })

  test("Direito de Subscrição and unknown movements map to null", () => {
    expect(mapB3Movement("Direito de Subscrição")).toBeNull()
    expect(mapB3Movement("Algo Que Não Existe")).toBeNull()
  })
})

describe("mapB3Rows", () => {
  test("maps entries and counts skips: rights skipped, unknown unmapped", () => {
    const parsed = parseB3Sheet(MOVIMENTACAO)
    const { entries, skipped } = mapB3Rows(parsed.rows)
    expect(entries).toHaveLength(8)
    expect(skipped).toHaveLength(1)
    expect(skipped[0]!.movement).toBe("Direito de Subscrição")
    expect(skipped[0]!.reason).toBe("skipped movement")
    expect(entries.map((e) => e.type)).toEqual([
      "buy",
      "dividend",
      "jcp",
      "fii_income",
      "buy",
      "sell",
      "application",
      "redemption",
    ])
  })

  test("unmapped movements are skipped with their own reason", () => {
    const parsed = parseB3Sheet([
      MOVIMENTACAO[0]!,
      ["Credito", "01/04/2026", "Leilão", "X - Y", "B", "1", "1.00", "1.00"],
    ])
    const { entries, skipped } = mapB3Rows(parsed.rows)
    expect(entries).toHaveLength(0)
    expect(skipped[0]!.reason).toBe("unmapped movement")
  })
})
