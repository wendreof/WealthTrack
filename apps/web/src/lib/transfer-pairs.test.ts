import { describe, expect, it } from "vitest"
import {
  applyTransferPair,
  pairKey,
  parseDismissed,
  serializeDismissed,
  unlinkTransferPair,
  type PairClient,
  type PairOpResult,
} from "./transfer-pairs"

interface Call {
  table: string
  values: Record<string, unknown>
  op: "eq" | "in"
  column: string
  args: unknown[]
}

function fakeClient(behaviors: Array<PairOpResult | undefined> = []): {
  client: PairClient
  calls: Call[]
} {
  const calls: Call[] = []
  let i = 0
  const next = (): Promise<PairOpResult> => {
    const behavior = behaviors[i++]
    return Promise.resolve(behavior ?? { error: null })
  }
  const client: PairClient = {
    from(table) {
      return {
        update(values) {
          return {
            eq(column, value) {
              calls.push({ table, values, op: "eq", column, args: [value] })
              return next()
            },
            in(column, args) {
              calls.push({ table, values, op: "in", column, args })
              return next()
            },
          }
        },
      }
    },
  }
  return { client, calls }
}

describe("applyTransferPair", () => {
  it("points each row at the other with the transfer category", async () => {
    const { client, calls } = fakeClient()
    const outcome = await applyTransferPair(client, "row-a", "row-b", "cat-t")
    expect(outcome).toEqual({ ok: true, rolledBack: false })
    expect(calls).toHaveLength(2)
    expect(calls[0]).toMatchObject({
      table: "bank_transactions",
      values: { transfer_pair_id: "row-b", category_id: "cat-t" },
      op: "eq",
      args: ["row-a"],
    })
    expect(calls[1]).toMatchObject({
      values: { transfer_pair_id: "row-a", category_id: "cat-t" },
      args: ["row-b"],
    })
  })

  it("rolls the first update back when the second fails", async () => {
    const { client, calls } = fakeClient([{ error: null }, { error: { code: "57014" } }])
    const outcome = await applyTransferPair(client, "row-a", "row-b", "cat-t")
    expect(outcome).toEqual({ ok: false, rolledBack: true, code: "57014" })
    expect(calls).toHaveLength(3)
    expect(calls[2]).toMatchObject({
      values: { transfer_pair_id: null, category_id: null },
      args: ["row-a"],
    })
  })

  it("stops without compensating when the first update fails", async () => {
    const { client, calls } = fakeClient([{ error: { code: "42501" } }])
    const outcome = await applyTransferPair(client, "row-a", "row-b", "cat-t")
    expect(outcome).toEqual({ ok: false, rolledBack: false, code: "42501" })
    expect(calls).toHaveLength(1)
  })
})

describe("unlinkTransferPair", () => {
  it("clears both sides in a single atomic update", async () => {
    const { client, calls } = fakeClient()
    const outcome = await unlinkTransferPair(client, { id: "row-a", transferPairId: "row-b" })
    expect(outcome).toEqual({ ok: true })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      table: "bank_transactions",
      values: { transfer_pair_id: null, category_id: null },
      op: "in",
      column: "id",
      args: ["row-a", "row-b"],
    })
  })

  it("does nothing when the row is not paired", async () => {
    const { client, calls } = fakeClient()
    const outcome = await unlinkTransferPair(client, { id: "row-a", transferPairId: null })
    expect(outcome).toEqual({ ok: false })
    expect(calls).toHaveLength(0)
  })

  it("surfaces database errors", async () => {
    const { client } = fakeClient([{ error: { code: "23514" } }])
    const outcome = await unlinkTransferPair(client, { id: "row-a", transferPairId: "row-b" })
    expect(outcome).toEqual({ ok: false, code: "23514" })
  })
})

describe("dismissed pair keys", () => {
  it("is order-independent", () => {
    expect(pairKey("a", "b")).toBe(pairKey("b", "a"))
    expect(pairKey("a", "b")).not.toBe(pairKey("a", "c"))
  })

  it("round-trips through JSON and tolerates junk", () => {
    const dismissed = new Set(["a|b", "c|d"])
    const round = parseDismissed(serializeDismissed(dismissed))
    expect(round).toEqual(dismissed)
    expect(parseDismissed(null)).toEqual(new Set())
    expect(parseDismissed("not json")).toEqual(new Set())
    expect(parseDismissed('{"a":1}')).toEqual(new Set())
    expect(parseDismissed('["ok", 42]')).toEqual(new Set(["ok"]))
  })
})
