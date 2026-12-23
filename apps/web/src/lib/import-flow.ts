import {
  contentImportHash,
  decodeStatement,
  fitidImportHash,
  parseCsv,
  parseOfx,
  sha256Hex,
  type ParseError,
  type StatementTransaction,
} from "@wealthtrack/imports"
import Decimal from "decimal.js"

/** Hard cap checked before the file is read into memory (tracer #31). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024

export type StatementFormat = "ofx" | "csv"

export interface ParsedStatement {
  format: StatementFormat
  transactions: StatementTransaction[]
  errors: ParseError[]
  /** CSV only: detected or overridden field separator. */
  separator: string | null
  encoding: string
  ledgerBalance: string | null
  ledgerAsOf: string | null
}

export interface ImportCandidate {
  postedDate: string
  amount: string
  description: string
  fitid: string | null
  importHash: string
}

export interface ImportPlan {
  toInsert: ImportCandidate[]
  skipped: number
}

const ERROR_LABELS: Record<string, string> = {
  "unparseable date": "data inválida",
  "unparseable DTPOSTED": "data inválida",
  "unparseable amount": "valor inválido",
  "unparseable TRNAMT": "valor inválido",
  "missing description": "descrição vazia",
  "not an OFX file": "arquivo OFX inválido",
  "empty file": "arquivo vazio",
  "could not detect date/description/amount columns": "colunas não reconhecidas",
}

export function ptBrError(reason: string): string {
  return ERROR_LABELS[reason] ?? "linha inválida"
}

/** Returns a pt-BR message when the file exceeds the cap, otherwise null. */
export function checkFileSize(byteLength: number): string | null {
  if (byteLength > MAX_FILE_BYTES) {
    return "Arquivo muito grande. O limite é de 5 MB."
  }
  return null
}

/** Decode + dispatch by extension, with `<OFX` sniffing as a fallback. */
export function parseStatement(fileName: string, bytes: Uint8Array): ParsedStatement {
  const ext = fileName.toLowerCase().split(".").pop() ?? ""
  const { text, encoding } = decodeStatement(bytes)
  const wantOfx =
    ext === "ofx" || ext === "qfx" || ((ext !== "csv" && ext !== "txt") && /<ofx/i.test(text))
  if (wantOfx) {
    const result = parseOfx(text)
    return {
      format: "ofx",
      transactions: result.transactions,
      errors: result.errors,
      separator: null,
      encoding,
      ledgerBalance: result.ledgerBalance,
      ledgerAsOf: result.ledgerAsOf,
    }
  }
  const result = parseCsv(text)
  return {
    format: "csv",
    transactions: result.transactions,
    errors: result.errors,
    separator: result.separator,
    encoding,
    ledgerBalance: null,
    ledgerAsOf: null,
  }
}

/**
 * Build the insert plan: FITID hash when the source has one, content hash
 * otherwise (both account-scoped). Rows already present — in the account or
 * earlier in this file — are skipped and counted, never inserted twice.
 */
export async function planImport(
  accountId: string,
  existingHashes: Iterable<string>,
  transactions: StatementTransaction[],
): Promise<ImportPlan> {
  const seen = new Set(existingHashes)
  const toInsert: ImportCandidate[] = []
  let skipped = 0
  for (const tx of transactions) {
    if (tx.postedDate === null || tx.amount === null) continue
    const importHash = tx.fitid
      ? await fitidImportHash(accountId, tx.fitid)
      : await contentImportHash(accountId, {
          postedDate: tx.postedDate,
          amount: tx.amount,
          description: tx.description,
        })
    if (seen.has(importHash)) {
      skipped++
      continue
    }
    seen.add(importHash)
    toInsert.push({
      postedDate: tx.postedDate,
      amount: tx.amount,
      description: tx.description,
      fitid: tx.fitid,
      importHash,
    })
  }
  return { toInsert, skipped }
}

function brl(value: Decimal): string {
  const fixed = value.toDecimalPlaces(2).toFixed(2)
  const negative = fixed.startsWith("-")
  const [intPart, frac] = (negative ? fixed.slice(1) : fixed).split(".")
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  return `${negative ? "-" : ""}R$ ${grouped},${frac}`
}

function isoToBr(iso: string): string {
  const [y, m, d] = iso.split("-")
  return `${d}/${m}/${y}`
}

/**
 * Non-blocking OFX cross-check: opening balance + signed amounts up to the
 * statement's LEDGERBAL date must match the file's closing balance.
 * Returns a pt-BR warning when they diverge, null when consistent or when
 * the file carries no usable LEDGERBAL.
 */
export function ledgerBalanceWarning(params: {
  openingBalance: string
  existing: { postedDate: string; amount: string }[]
  candidates: ImportCandidate[]
  ledgerBalance: string | null
  ledgerAsOf: string | null
}): string | null {
  const { openingBalance, existing, candidates, ledgerBalance, ledgerAsOf } = params
  if (ledgerBalance === null || ledgerAsOf === null) return null
  let expected = new Decimal(openingBalance)
  for (const row of [...existing, ...candidates]) {
    if (row.postedDate <= ledgerAsOf) expected = expected.plus(row.amount)
  }
  const stated = new Decimal(ledgerBalance)
  if (expected.minus(stated).abs().lte("0.005")) return null
  return (
    `Saldo final do extrato (${brl(stated)} em ${isoToBr(ledgerAsOf)}) não confere ` +
    `com o saldo calculado (${brl(expected)}). Pode faltar lançamento anterior — importe e confira depois.`
  )
}

export { sha256Hex }
