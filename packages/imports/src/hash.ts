import Decimal from "decimal.js"

export async function sha256Hex(input: string | Uint8Array<ArrayBuffer>): Promise<string> {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

/** Stable dedupe key when the source carries a bank transaction id (OFX FITID). */
export async function fitidImportHash(accountId: string, fitid: string): Promise<string> {
  return sha256Hex(`fitid:${accountId}:${fitid}`)
}

/**
 * Content fallback for sources without FITID (CSV). Account-scoped so the same
 * (date, amount, description) on two different accounts never collides;
 * amounts normalize through Decimal.
 */
export async function contentImportHash(
  accountId: string,
  tx: { postedDate: string; amount: string; description: string },
): Promise<string> {
  const amount = new Decimal(tx.amount).toString()
  return sha256Hex(`content:${accountId}:${tx.postedDate}|${amount}|${tx.description}`)
}
