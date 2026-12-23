/**
 * Pair/unpair writes for bank transfers.
 *
 * Pairing needs two updates (each row points at the other), so a failure on
 * the second is compensated by clearing the first — no dangling pointer is
 * left behind. Unlinking clears both rows in a single multi-row UPDATE,
 * which PostgREST runs as one atomic statement.
 */

export interface PairOpResult {
  error: { code?: string } | null
}

export interface PairUpdateBuilder {
  eq(column: string, value: unknown): PromiseLike<PairOpResult>
  in(column: string, values: unknown[]): PromiseLike<PairOpResult>
}

/** Minimal structural slice of the Supabase client used by these helpers. */
export interface PairClient {
  from(table: string): {
    update(values: Record<string, unknown>): PairUpdateBuilder
  }
}

export interface PairOutcome {
  ok: boolean
  /** True when the first update was rolled back after the second failed. */
  rolledBack: boolean
  code?: string
}

export async function applyTransferPair(
  client: PairClient,
  rowId: string,
  counterpartId: string,
  transferCategoryId: string,
): Promise<PairOutcome> {
  const first = await client
    .from("bank_transactions")
    .update({ transfer_pair_id: counterpartId, category_id: transferCategoryId })
    .eq("id", rowId)
  if (first.error) return { ok: false, rolledBack: false, code: first.error.code }

  const second = await client
    .from("bank_transactions")
    .update({ transfer_pair_id: rowId, category_id: transferCategoryId })
    .eq("id", counterpartId)
  if (second.error) {
    await client
      .from("bank_transactions")
      .update({ transfer_pair_id: null, category_id: null })
      .eq("id", rowId)
    return { ok: false, rolledBack: true, code: second.error.code }
  }
  return { ok: true, rolledBack: false }
}

export interface UnlinkOutcome {
  ok: boolean
  code?: string
}

/** Clears both sides of a pair in one atomic UPDATE (`.in` on both ids). */
export async function unlinkTransferPair(
  client: PairClient,
  row: { id: string; transferPairId: string | null },
): Promise<UnlinkOutcome> {
  if (row.transferPairId === null) return { ok: false }
  const { error } = await client
    .from("bank_transactions")
    .update({ transfer_pair_id: null, category_id: null })
    .in("id", [row.id, row.transferPairId])
  if (error) return { ok: false, code: error.code }
  return { ok: true }
}

/* ---------- dismissal of auto-pairs (session-persistent) ---------- */

export function pairKey(a: string, b: string): string {
  return a <= b ? `${a}|${b}` : `${b}|${a}`
}

export function parseDismissed(json: string | null): Set<string> {
  if (!json) return new Set()
  try {
    const parsed: unknown = JSON.parse(json)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((v): v is string => typeof v === "string"))
  } catch {
    return new Set()
  }
}

export function serializeDismissed(dismissed: ReadonlySet<string>): string {
  return JSON.stringify([...dismissed])
}
