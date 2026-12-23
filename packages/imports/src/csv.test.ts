import { describe, expect, it } from "vitest"
import { parseCsv } from "./csv"

describe("parseCsv", () => {
  it("parses pt-BR semicolon files with decimal commas", () => {
    const text = [
      "Data;Histórico;Valor",
      "15/11/2026;Supermercado;-123,45",
      "20/11/2026;Salário;5.000,00",
      "",
    ].join("\n")
    const result = parseCsv(text)
    expect(result.ok).toBe(true)
    expect(result.separator).toBe(";")
    expect(result.columns).toEqual({ date: 0, description: 1, amount: 2 })
    expect(result.errors).toEqual([])
    expect(result.transactions).toHaveLength(2)
    expect(result.transactions[0]).toEqual({
      fitid: null,
      postedDate: "2026-11-15",
      amount: "-123.45",
      description: "Supermercado",
      memo: null,
      trntype: null,
    })
    expect(result.transactions[1].amount).toBe("5000")
    expect(result.transactions[1].postedDate).toBe("2026-11-20")
  })

  it("parses en-US comma files with yyyy-mm-dd dates", () => {
    const text = "Date,Description,Amount\n2026-11-15,Coffee,-4.50\n"
    const result = parseCsv(text)
    expect(result.ok).toBe(true)
    expect(result.separator).toBe(",")
    expect(result.transactions).toHaveLength(1)
    expect(result.transactions[0].amount).toBe("-4.5")
  })

  it("handles quoted fields with embedded separators and newlines", () => {
    const text = [
      'Data;Descrição;Valor',
      '15/11/2026;"Compra; com ponto";-10,00',
      '16/11/2026;"Linha um\nlinha dois";-20,00',
      '17/11/2026;"Diga ""oi"" agora";-30,00',
      "",
    ].join("\n")
    const result = parseCsv(text)
    expect(result.ok).toBe(true)
    expect(result.transactions).toHaveLength(3)
    expect(result.transactions[0].description).toBe("Compra; com ponto")
    expect(result.transactions[1].description).toBe("Linha um\nlinha dois")
    expect(result.transactions[2].description).toBe('Diga "oi" agora')
  })

  it("parses a final row without a trailing newline", () => {
    const text = "Date,Description,Amount\n2026-11-15,Coffee,-4.50"
    const result = parseCsv(text)
    expect(result.ok).toBe(true)
    expect(result.transactions).toHaveLength(1)
  })

  it("maps amount columns by name, never saldo", () => {
    const text = [
      "Data;Movimentação;Valor da Operação;Saldo",
      "15/11/2026;Rendimento;10,00;1.100,00",
      "",
    ].join("\n")
    const result = parseCsv(text)
    expect(result.ok).toBe(true)
    expect(result.columns).toEqual({ date: 0, description: 1, amount: 2, balance: 3 })
    expect(result.transactions[0].amount).toBe("10")
  })

  it("rejects files without recognizable columns", () => {
    const result = parseCsv("foo,bar\n1,2\n")
    expect(result.ok).toBe(false)
    expect(result.errors[0].reason).toBe("could not detect date/description/amount columns")
  })

  it("rejects empty files", () => {
    const result = parseCsv("\n\n")
    expect(result.ok).toBe(false)
    expect(result.errors[0].reason).toBe("empty file")
  })

  it("reports bad rows without discarding valid ones", () => {
    const text = [
      "Data;Histórico;Valor",
      "15/11/2026;Sem valor;-",
      "32/13/2026;Data ruim;10,00",
      "Ontem;Sem data;10,00",
      "17/11/2026;;5,00",
      "18/11/2026;Bom;-5,00",
      "",
    ].join("\n")
    const result = parseCsv(text)
    expect(result.ok).toBe(true)
    expect(result.transactions).toHaveLength(1)
    expect(result.transactions[0].description).toBe("Bom")
    expect(result.errors).toEqual([
      { row: 1, reason: "unparseable amount" },
      { row: 2, reason: "unparseable date" },
      { row: 3, reason: "unparseable date" },
      { row: 4, reason: "missing description" },
    ])
  })

  it("honours an explicit separator override", () => {
    const text = "Data;Histórico;Valor\n15/11/2026;X;10,00\n"
    expect(parseCsv(text, { separator: ";" }).ok).toBe(true)
    expect(parseCsv(text, { separator: "," }).ok).toBe(false)
  })
})
