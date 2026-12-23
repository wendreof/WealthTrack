import Decimal from "decimal.js"

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input))
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

/** Stable dedupe key when the source carries a bank transaction id (OFX FITID). */
export async function fitidImportHash(accountId: string, fitid: string): Promise<string> {
  return sha256Hex(`fitid:${accountId}:${fitid}`)
}

/** Content fallback for sources without FITID (CSV). Amounts normalize via Decimal. */
export async function contentImportHash(tx: {
  postedDate: string
  amount: string
  description: string
}): Promise<string> {
  const amount = new Decimal(tx.amount).toString()
  return sha256Hex(`content:${tx.postedDate}|${amount}|${tx.description}`)
}
