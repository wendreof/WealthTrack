import { parseAmount } from "./amounts.ts"
import type { ParseError, StatementTransaction } from "./types.ts"

export interface OfxResult {
  ok: boolean
  accountType: string | null
  currency: string | null
  ledgerBalance: string | null
  /** ISO date of LEDGERBAL/DTASOF, when present. */
  ledgerAsOf: string | null
  transactions: StatementTransaction[]
  errors: ParseError[]
}

function tagValue(block: string, tag: string): string | null {
  const m = block.match(new RegExp(`<${tag}>([^<]*)`, "i"))
  if (!m) return null
  const value = m[1].trim()
  return value === "" ? null : value
}

/** OFX DTPOSTED: `YYYYMMDD[HHMMSS.XXX[offset]]` → ISO date. */
function parseOfxDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{4})(\d{2})(\d{2})/)
  if (!m) return null
  const [, y, mo, d] = m
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)))
  if (
    date.getUTCFullYear() !== Number(y) ||
    date.getUTCMonth() !== Number(mo) - 1 ||
    date.getUTCDate() !== Number(d)
  ) {
    return null
  }
  return `${y}-${mo}-${d}`
}

/**
 * Tolerant OFX scanner: accepts 1.x SGML (unclosed value tags) and 2.x XML
 * with the same tag regexes. Malformed STMTTRN blocks become row errors and
 * never discard the rest of the file.
 */
export function parseOfx(text: string): OfxResult {
  const empty: OfxResult = {
    ok: false,
    accountType: null,
    currency: null,
    ledgerBalance: null,
    ledgerAsOf: null,
    transactions: [],
    errors: [],
  }
  if (!/<ofx/i.test(text)) {
    return { ...empty, errors: [{ row: 0, reason: "not an OFX file" }] }
  }

  const currency = tagValue(text, "CURDEF")
  const acctType = tagValue(text, "ACCTTYPE")
  const accountType = /<CCSTMTRS>/i.test(text) ? "CREDITCARD" : acctType

  let ledgerBalance: string | null = null
  let ledgerAsOf: string | null = null
  const ledgerIdx = text.search(/<LEDGERBAL>/i)
  if (ledgerIdx >= 0) {
    const ledgerBlock = text.slice(ledgerIdx)
    const balRaw = tagValue(ledgerBlock, "BALAMT")
    ledgerBalance = balRaw !== null ? parseAmount(balRaw) : null
    const asOfRaw = tagValue(ledgerBlock, "DTASOF")
    ledgerAsOf = asOfRaw !== null ? parseOfxDate(asOfRaw) : null
  }

  const blocks = text.split(/<STMTTRN>/i).slice(1)
  const transactions: StatementTransaction[] = []
  const errors: ParseError[] = []
  blocks.forEach((rawBlock, i) => {
    const row = i + 1
    const block = rawBlock.split(/<\/STMTTRN>/i)[0]
    const dateRaw = tagValue(block, "DTPOSTED")
    const amountRaw = tagValue(block, "TRNAMT")
    const postedDate = dateRaw !== null ? parseOfxDate(dateRaw) : null
    const amount = amountRaw !== null ? parseAmount(amountRaw) : null
    if (postedDate === null || amount === null) {
      errors.push({
        row,
        reason: postedDate === null ? "unparseable DTPOSTED" : "unparseable TRNAMT",
      })
      return
    }
    transactions.push({
      fitid: tagValue(block, "FITID"),
      postedDate,
      amount,
      description: tagValue(block, "NAME") ?? "",
      memo: tagValue(block, "MEMO"),
      trntype: tagValue(block, "TRNTYPE"),
    })
  })

  if (blocks.length === 0 && !/<STMTRS>/i.test(text)) {
    return { ...empty, errors: [{ row: 0, reason: "not an OFX file" }] }
  }

  return { ok: true, accountType, currency, ledgerBalance, ledgerAsOf, transactions, errors }
}
