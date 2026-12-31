import { z } from "zod"
import Decimal from "decimal.js"

export const ENTRY_TYPES = [
  "buy",
  "sell",
  "dividend",
  "jcp",
  "fii_income",
  "bonus",
  "split",
  "reverse_split",
  "fee",
  "adjustment",
  "application",
  "redemption",
] as const

export type EntryTypeForm = (typeof ENTRY_TYPES)[number]

export const ENTRY_TYPE_LABELS: Record<EntryTypeForm, string> = {
  buy: "Compra",
  sell: "Venda",
  dividend: "Dividendo",
  jcp: "JCP",
  fii_income: "Rendimento de FII",
  bonus: "Bonificação",
  split: "Desdobramento",
  reverse_split: "Grupamento",
  fee: "Taxa",
  adjustment: "Ajuste",
  application: "Aplicação",
  redemption: "Resgate",
}

const unsignedDecimal = z
  .string()
  .trim()
  .regex(/^\d+(\.\d+)?$/, "Use um número válido, por exemplo 10.50.")

const signedDecimal = z
  .string()
  .trim()
  .regex(/^-?\d+(\.\d+)?$/, "Use um número válido, por exemplo 10.50.")

const optionalUnsigned = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? "0" : v),
  unsignedDecimal,
)

const optionalSigned = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? "0" : v),
  signedDecimal,
)

const isPositive = (v: string) => new Decimal(v).greaterThan(0)

export const entryFormSchema = z
  .object({
    assetId: z.string().uuid("Selecione um ativo."),
    type: z.enum(ENTRY_TYPES),
    occurredOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Selecione uma data.")
      .refine((v) => v <= new Date().toISOString().slice(0, 10), "A data não pode ser futura."),
    quantity: unsignedDecimal.default("0"),
    unitPrice: unsignedDecimal.default("0"),
    factor: optionalUnsigned,
    fees: optionalUnsigned,
    netAmount: optionalSigned,
  })
  .superRefine((values, ctx) => {
    const needPositive = (field: "quantity" | "unitPrice" | "factor", message: string) => {
      if (!isPositive(values[field])) {
        ctx.addIssue({ code: "custom", path: [field], message })
      }
    }
    switch (values.type) {
      case "buy":
      case "sell":
      case "application":
      case "redemption":
        needPositive("quantity", "Informe uma quantidade maior que zero.")
        needPositive("unitPrice", "Informe um preço maior que zero.")
        break
      case "bonus":
        needPositive("quantity", "Informe uma quantidade maior que zero.")
        break
      case "split":
      case "reverse_split":
        needPositive("factor", "Informe um fator maior que zero (ex.: 2 para desdobramento 2:1).")
        break
      case "dividend":
      case "jcp":
      case "fii_income":
        if (!new Decimal(values.netAmount).greaterThan(0)) {
          ctx.addIssue({ code: "custom", path: ["netAmount"], message: "Informe o valor recebido." })
        }
        break
      case "fee":
        if (!new Decimal(values.fees).greaterThan(0)) {
          ctx.addIssue({ code: "custom", path: ["fees"], message: "Informe o valor da taxa." })
        }
        break
      case "adjustment":
        if (new Decimal(values.netAmount).isZero()) {
          ctx.addIssue({ code: "custom", path: ["netAmount"], message: "Informe o valor do ajuste (pode ser negativo)." })
        }
        break
    }
  })

export type EntryFormValues = z.infer<typeof entryFormSchema>

export function toInsertPayload(values: EntryFormValues) {
  const quantity = new Decimal(values.quantity)
  const unitPrice = new Decimal(values.unitPrice)
  const fees = new Decimal(values.fees)
  const netAmount = new Decimal(values.netAmount)

  let storedNet = netAmount
  switch (values.type) {
    case "buy":
    case "application":
      storedNet = quantity.times(unitPrice).plus(fees)
      break
    case "sell":
    case "redemption":
      storedNet = quantity.times(unitPrice).minus(fees)
      break
    case "fee":
      storedNet = fees
      break
    default:
      break
  }

  return {
    asset_id: values.assetId,
    entry_type: values.type,
    quantity: quantity.toString(),
    unit_price: unitPrice.toString(),
    fees: fees.toString(),
    factor:
      values.type === "split" || values.type === "reverse_split" ? values.factor : null,
    net_amount: storedNet.toString(),
    occurred_on: values.occurredOn,
    transfer_pair_id: null,
    note: null,
  }
}
