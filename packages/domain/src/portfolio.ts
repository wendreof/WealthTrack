import Decimal from "decimal.js"

export type EntryType =
  | "buy"
  | "sell"
  | "dividend"
  | "jcp"
  | "fii_income"
  | "bonus"
  | "split"
  | "reverse_split"
  | "fee"
  | "adjustment"
  | "transfer"
  | "application"
  | "redemption"

export type DecimalInput = string | Decimal

export interface LedgerEntryInput {
  id: string
  assetId: string
  type: EntryType
  quantity?: DecimalInput
  unitPrice?: DecimalInput
  fees?: DecimalInput
  netAmount?: DecimalInput
  occurredOn: string
  transferPairId?: string
  /** Split/reverse-split multiplier applied to quantity (new shares per old share). */
  factor?: DecimalInput
}

export interface AssetPosition {
  assetId: string
  quantity: Decimal
  averagePrice: Decimal
  totalCost: Decimal
  realizedProfit: Decimal
}

export interface PortfolioResult {
  positions: Record<string, AssetPosition>
  totalIncome: Decimal
  totalFees: Decimal
  realizedProfit: Decimal
}

const INCOME_TYPES: ReadonlySet<EntryType> = new Set(["dividend", "jcp", "fii_income"])

function dec(value: DecimalInput | undefined): Decimal {
  return value === undefined ? new Decimal(0) : new Decimal(value)
}

function nonNegative(name: string, value: Decimal): Decimal {
  if (value.isNegative()) throw new Error(`${name} must not be negative`)
  return value
}

export interface PortfolioOptions {
  /**
   * When false, a transfer pair seen only partially (a date-windowed view of
   * the ledger) is tolerated instead of throwing. Full-history runs keep the
   * strict check so a genuinely orphaned pair is still caught.
   */
  requireCompleteTransferPairs?: boolean
}

/**
 * Computes per-asset positions from ledger entries.
 *
 * Brazilian weighted average price (never FIFO). Position, average price and
 * net worth are derived here; there is no balance table to diverge from.
 * Entries are processed in `occurredOn` order (stable for same-date ties).
 */
export function computePortfolio(
  entries: LedgerEntryInput[],
  options: PortfolioOptions = {},
): PortfolioResult {
  const requireCompletePairs = options.requireCompleteTransferPairs ?? true
  const sorted = [...entries].sort(
    (a, b) => (a.occurredOn < b.occurredOn ? -1 : a.occurredOn > b.occurredOn ? 1 : 0),
  )

  const open = new Map<string, { quantity: Decimal; totalCost: Decimal; realizedProfit: Decimal }>()
  const transferPairs = new Map<string, number>()
  let totalIncome = new Decimal(0)
  let totalFees = new Decimal(0)

  const positionOf = (assetId: string) => {
    let p = open.get(assetId)
    if (!p) {
      p = { quantity: new Decimal(0), totalCost: new Decimal(0), realizedProfit: new Decimal(0) }
      open.set(assetId, p)
    }
    return p
  }

  for (const entry of sorted) {
    const quantity = nonNegative("quantity", dec(entry.quantity))
    const unitPrice = nonNegative("unitPrice", dec(entry.unitPrice))
    const fees = nonNegative("fees", dec(entry.fees))

    switch (entry.type) {
      case "buy":
      case "application": {
        const p = positionOf(entry.assetId)
        p.quantity = p.quantity.plus(quantity)
        p.totalCost = p.totalCost.plus(quantity.times(unitPrice)).plus(fees)
        break
      }
      case "sell":
      case "redemption": {
        const p = positionOf(entry.assetId)
        if (quantity.gt(p.quantity)) {
          throw new Error(`cannot sell ${quantity.toString()} of ${entry.assetId}: only ${p.quantity.toString()} held`)
        }
        const proceeds = quantity.times(unitPrice).minus(fees)
        // Selling the whole remainder snaps the removed cost to the exact total.
        const costRemoved = quantity.equals(p.quantity)
          ? p.totalCost
          : p.totalCost.div(p.quantity.isZero() ? new Decimal(1) : p.quantity).times(quantity)
        p.realizedProfit = p.realizedProfit.plus(proceeds).minus(costRemoved)
        p.quantity = p.quantity.minus(quantity)
        p.totalCost = p.totalCost.minus(costRemoved)
        break
      }
      case "bonus": {
        // Zero additional cost: dilutes the average price.
        const p = positionOf(entry.assetId)
        p.quantity = p.quantity.plus(quantity)
        break
      }
      case "split":
      case "reverse_split": {
        const factor = dec(entry.factor)
        if (!factor.isPositive()) throw new Error(`${entry.type} requires a positive factor`)
        const p = positionOf(entry.assetId)
        p.quantity = p.quantity.times(factor)
        break
      }
      case "dividend":
      case "jcp":
      case "fii_income": {
        const received = entry.netAmount !== undefined ? dec(entry.netAmount) : quantity.times(unitPrice).minus(fees)
        totalIncome = totalIncome.plus(received)
        break
      }
      case "fee": {
        totalFees = totalFees.plus(entry.netAmount !== undefined ? dec(entry.netAmount) : fees)
        break
      }
      case "adjustment": {
        // Signed correction booked by the user (e.g. brokerage statement differs).
        totalIncome = totalIncome.plus(dec(entry.netAmount))
        break
      }
      case "transfer": {
        if (!entry.transferPairId) throw new Error("transfer requires transferPairId")
        transferPairs.set(entry.transferPairId, (transferPairs.get(entry.transferPairId) ?? 0) + 1)
        break
      }
      default: {
        const exhaustive: never = entry.type
        throw new Error(`unknown entry type: ${exhaustive}`)
      }
    }
  }

  if (requireCompletePairs) {
    for (const [pairId, count] of transferPairs) {
      if (count !== 2) throw new Error(`transfer pair ${pairId} is incomplete (${count} entries, expected 2)`)
    }
  }

  const positions: Record<string, AssetPosition> = {}
  let realizedProfit = new Decimal(0)
  for (const [assetId, p] of open) {
    realizedProfit = realizedProfit.plus(p.realizedProfit)
    positions[assetId] = {
      assetId,
      quantity: p.quantity,
      averagePrice: p.quantity.isZero() ? new Decimal(0) : p.totalCost.div(p.quantity),
      totalCost: p.totalCost,
      realizedProfit: p.realizedProfit,
    }
  }

  return { positions, totalIncome, totalFees, realizedProfit }
}

export { INCOME_TYPES }
