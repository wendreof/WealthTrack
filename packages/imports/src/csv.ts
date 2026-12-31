import { parseAmount } from "./amounts.ts"
import type { ParseError, StatementTransaction } from "./types.ts"

export interface CsvColumnMap {
  date: number
  description: number
  amount: number
  balance?: number
}

export interface CsvResult {
  ok: boolean
  separator: string
  columns: CsvColumnMap | null
  transactions: StatementTransaction[]
  errors: ParseError[]
}

const EMPTY: CsvResult = {
  ok: false,
  separator: ",",
  columns: null,
  transactions: [],
  errors: [],
}

/** RFC-4180-ish tokenizer: quotes, escaped quotes, embedded newlines. */
function parseDelimited(text: string, sep: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let inQuotes = false
  let fieldStarted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += c
      }
    } else if (c === '"' && !fieldStarted) {
      inQuotes = true
      fieldStarted = true
    } else if (c === sep) {
      row.push(field)
      field = ""
      fieldStarted = false
    } else if (c === "\n") {
      row.push(field)
      rows.push(row)
      row = []
      field = ""
      fieldStarted = false
    } else if (c !== "\r") {
      field += c
      fieldStarted = true
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function countUnquoted(line: string, sep: string): number {
  let count = 0
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') inQuotes = !inQuotes
    else if (c === sep && !inQuotes) count++
  }
  return count
}

function detectSeparator(text: string): string {
  const line = text.split(/\r?\n/).find((l) => l.trim() !== "") ?? ""
  const candidates = [";", ",", "\t"] as const
  let best = ","
  let bestCount = 0
  for (const sep of candidates) {
    const count = countUnquoted(line, sep)
    if (count > bestCount) {
      best = sep
      bestCount = count
    }
  }
  return best
}

export function normalizeHeader(cell: string): string {
  return cell
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase()
}

function findColumn(headers: string[], patterns: RegExp[]): number | null {
  for (const pattern of patterns) {
    const idx = headers.findIndex((h) => pattern.test(h))
    if (idx >= 0) return idx
  }
  return null
}

export function parseDate(raw: string): string | null {
  const s = raw.trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return validate(Number(m[1]), Number(m[2]), Number(m[3]))
  m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})/)
  if (m) return validate(Number(m[3]), Number(m[2]), Number(m[1]))
  return null
}

function validate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }
  const mm = String(month).padStart(2, "0")
  const dd = String(day).padStart(2, "0")
  return `${year}-${mm}-${dd}`
}

/**
 * Generic CSV statement parser: detects separator from the header line,
 * maps date/description/amount columns by pt-BR/en header names, and parses
 * rows with the shared pt-BR amount heuristics. No per-bank layouts.
 */
export function parseCsv(text: string, options?: { separator?: string }): CsvResult {
  const separator = options?.separator ?? detectSeparator(text)
  const rows = parseDelimited(text, separator).filter((r) => r.some((c) => c.trim() !== ""))
  if (rows.length === 0) {
    return { ...EMPTY, separator, errors: [{ row: 0, reason: "empty file" }] }
  }

  const headers = rows[0].map(normalizeHeader)
  const date = findColumn(headers, [/^data$/, /data|date|^dt/])
  const description = findColumn(headers, [/descri|historico|memo|lancamento|hist|moviment/])
  const amount = findColumn(headers, [/valor|amount|montante|quantia/])
  if (
    date === null ||
    description === null ||
    amount === null ||
    new Set([date, description, amount]).size !== 3
  ) {
    return {
      ...EMPTY,
      separator,
      errors: [{ row: 0, reason: "could not detect date/description/amount columns" }],
    }
  }
  const balance = findColumn(headers, [/saldo|balance/])
  const columns: CsvColumnMap =
    balance !== null && balance !== date && balance !== description && balance !== amount
      ? { date, description, amount, balance }
      : { date, description, amount }

  const transactions: StatementTransaction[] = []
  const errors: ParseError[] = []
  rows.slice(1).forEach((row, i) => {
    const rowNumber = i + 1
    const postedDate = parseDate(row[date] ?? "")
    const rawAmount = row[amount] ?? ""
    const amountValue = parseAmount(rawAmount)
    const descriptionText = (row[description] ?? "").trim()
    if (postedDate === null) {
      errors.push({ row: rowNumber, reason: "unparseable date" })
      return
    }
    if (amountValue === null) {
      errors.push({ row: rowNumber, reason: "unparseable amount" })
      return
    }
    if (descriptionText === "") {
      errors.push({ row: rowNumber, reason: "missing description" })
      return
    }
    transactions.push({
      fitid: null,
      postedDate,
      amount: amountValue,
      description: descriptionText,
      memo: null,
      trntype: null,
    })
  })

  return { ok: true, separator, columns, transactions, errors }
}
