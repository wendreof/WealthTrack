export interface ParseError {
  /** 1-based data row (OFX: STMTTRN block index; CSV: row after header). */
  row: number
  reason: string
}

export interface StatementTransaction {
  /** Bank-assigned id (OFX FITID only; CSV rows always null). */
  fitid: string | null
  /** ISO yyyy-mm-dd, or null when the source date is unparseable. */
  postedDate: string | null
  /** Signed (holder's side) decimal string, or null when unparseable. */
  amount: string | null
  description: string
  memo: string | null
  trntype: string | null
}
