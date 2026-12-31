import type { EntryType } from "@wealthtrack/domain"
import { parseAmount } from "./amounts.ts"
import { normalizeHeader, parseDate } from "./csv.ts"
import type { ParseError } from "./types.ts"

/** Entry types the B3 statement maps onto (issue #66 movement mapping). */
export type B3EntryType = Extract<
  EntryType,
  "buy" | "sell" | "dividend" | "jcp" | "fii_income" | "application" | "redemption"
>

export interface B3Row {
  occurredOn: string
  movement: string
  product: string
  /** First segment of `TICKER - long name`; null when the product has no separator. */
  ticker: string | null
  institution: string | null
  side: "credit" | "debit" | null
  quantity: string | null
  unitPrice: string | null
  netAmount: string | null
}

export interface B3MappedRow {
  row: B3Row
  type: B3EntryType
}

export interface B3Skip {
  /** 1-based data row (row after the header), matching ParseError. */
  row: number
  movement: string
  reason: string
}

export interface B3SheetResult {
  /** False when the sheet failed structurally or any row failed to parse. */
  ok: boolean
  rows: B3Row[]
  errors: ParseError[]
}

/** Normalized movement label → entry type (issue #66, D2 applied). */
const MOVEMENT_MAP: Record<string, B3EntryType> = {
  compra: "buy",
  venda: "sell",
  dividendo: "dividend",
  "juros sobre capital proprio": "jcp",
  rendimento: "fii_income",
  aplicacao: "application",
  resgate: "redemption",
  "transferencia - liquidacao": "buy",
}

/** Mapped to null on purpose, never imported (issue #66, D2). */
const SKIPPED_MOVEMENTS: ReadonlySet<string> = new Set(["direito de subscricao"])

const REQUIRED_COLUMNS = [
  "data",
  "movimentacao",
  "produto",
  "quantidade",
  "preco unitario",
  "valor da operacao",
] as const

function cellText(cell: unknown): string {
  if (typeof cell === "string") return cell.trim()
  if (typeof cell === "number" && Number.isFinite(cell)) return String(cell)
  return ""
}

function sideOf(raw: string): "credit" | "debit" | null {
  const value = normalizeHeader(raw)
  if (value.startsWith("cred")) return "credit"
  if (value.startsWith("deb")) return "debit"
  return null
}

function tickerOf(product: string): string | null {
  const parts = product.split(" - ")
  return parts.length > 1 ? parts[0]!.trim() : null
}

/**
 * Parses one B3 Investidor export sheet (movimentação or negociação) given as
 * a grid of cells with the header row first, as produced by SheetJS with
 * `header: 1, raw: false`. Column order and extra columns do not matter;
 * columns are located by normalized header name. Placeholder cells (` - `, as
 * in Direito de Subscrição rows) become null amounts.
 */
export function parseB3Sheet(grid: unknown[][]): B3SheetResult {
  if (grid.length === 0) {
    return { ok: false, rows: [], errors: [{ row: 0, reason: "empty file" }] }
  }
  const header = grid[0]!.map((cell) => normalizeHeader(cellText(cell)))
  const index = Object.fromEntries(REQUIRED_COLUMNS.map((name) => [name, header.indexOf(name)]))
  if (Object.values(index).some((i) => i < 0)) {
    return { ok: false, rows: [], errors: [{ row: 0, reason: "missing required columns" }] }
  }
  const sideColumn = header.indexOf("entrada/saida")
  const institutionColumn = header.indexOf("instituicao")

  const rows: B3Row[] = []
  const errors: ParseError[] = []
  grid.slice(1).forEach((cells, i) => {
    const rowNumber = i + 1
    if (!cells.some((cell) => cellText(cell) !== "")) return
    const movement = cellText(cells[index.movimentacao!])
    const product = cellText(cells[index.produto!])
    const occurredOn = parseDate(cellText(cells[index.data!]))
    if (movement === "") {
      errors.push({ row: rowNumber, reason: "missing movement" })
      return
    }
    if (product === "") {
      errors.push({ row: rowNumber, reason: "missing product" })
      return
    }
    if (occurredOn === null) {
      errors.push({ row: rowNumber, reason: "unparseable date" })
      return
    }
    rows.push({
      occurredOn,
      movement,
      product,
      ticker: tickerOf(product),
      institution: institutionColumn >= 0 ? cellText(cells[institutionColumn]) || null : null,
      side: sideColumn >= 0 ? sideOf(cellText(cells[sideColumn])) : null,
      quantity: parseAmount(cellText(cells[index.quantidade!])),
      unitPrice: parseAmount(cellText(cells[index["preco unitario"]!])),
      netAmount: parseAmount(cellText(cells[index["valor da operacao"]!])),
    })
  })

  return { ok: errors.length === 0, rows, errors }
}

/** Movement label → entry type; null means do not import (skipped or unmapped). */
export function mapB3Movement(movement: string): B3EntryType | null {
  const key = normalizeHeader(movement)
  if (SKIPPED_MOVEMENTS.has(key)) return null
  return MOVEMENT_MAP[key] ?? null
}

/** Splits parsed rows into ledger entries and explicit skips with reasons. */
export function mapB3Rows(rows: B3Row[]): { entries: B3MappedRow[]; skipped: B3Skip[] } {
  const entries: B3MappedRow[] = []
  const skipped: B3Skip[] = []
  rows.forEach((row, i) => {
    const type = MOVEMENT_MAP[normalizeHeader(row.movement)]
    if (type !== undefined) {
      entries.push({ row, type })
      return
    }
    skipped.push({
      row: i + 1,
      movement: row.movement,
      reason: SKIPPED_MOVEMENTS.has(normalizeHeader(row.movement))
        ? "skipped movement"
        : "unmapped movement",
    })
  })
  return { entries, skipped }
}
