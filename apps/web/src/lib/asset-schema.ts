import { z } from "zod"
import Decimal from "decimal.js"

export const ASSET_CLASSES = [
  "stock_br",
  "bdr",
  "etf",
  "fii",
  "fixed_income",
  "crypto",
  "other",
] as const

export const ASSET_CLASS_LABELS: Record<(typeof ASSET_CLASSES)[number], string> = {
  stock_br: "Ação BR",
  bdr: "BDR",
  etf: "ETF",
  fii: "FII",
  fixed_income: "Renda fixa",
  crypto: "Cripto",
  other: "Outro",
}

export const PRICE_MODES = ["manual", "market", "calculated"] as const
export const PRICE_MODE_LABELS: Record<(typeof PRICE_MODES)[number], string> = {
  manual: "Manual",
  market: "Mercado",
  calculated: "Calculado",
}

export const INDEXERS = ["cdi", "ipca", "selic", "fixed"] as const

const unsignedDecimal = z
  .string()
  .trim()
  .regex(/^\d+(\.\d+)?$/, "Use um número válido, por exemplo 10.50.")

export const assetFormSchema = z
  .object({
    ticker: z.string().trim().max(20).optional(),
    name: z.string().trim().min(1, "Informe o nome.").max(120),
    assetClass: z.enum(ASSET_CLASSES),
    currency: z.string().trim().length(3, "Use o código da moeda, ex.: BRL.").default("BRL"),
    priceMode: z.enum(PRICE_MODES).default("manual"),
    manualPrice: z.union([z.literal(""), unsignedDecimal]).optional(),
    coingeckoId: z.string().trim().max(80).optional(),
    institution: z.string().trim().max(120).optional(),
    indexer: z.enum(INDEXERS).optional(),
    rate: z.union([z.literal(""), unsignedDecimal]).optional(),
    maturity: z.string().optional(),
  })
  .superRefine((values, ctx) => {
    if (values.assetClass === "fixed_income") {
      if (!values.indexer) {
        ctx.addIssue({ code: "custom", path: ["indexer"], message: "Selecione o indexador." })
      }
      if (!values.rate || new Decimal(values.rate).isZero()) {
        ctx.addIssue({ code: "custom", path: ["rate"], message: "Informe a taxa contratada." })
      }
      if (!values.maturity) {
        ctx.addIssue({ code: "custom", path: ["maturity"], message: "Informe o vencimento." })
      }
    }
    if (values.assetClass === "crypto" && values.priceMode === "market" && !values.coingeckoId) {
      ctx.addIssue({
        code: "custom",
        path: ["coingeckoId"],
        message: "Informe o ID CoinGecko (ex.: bitcoin).",
      })
    }
  })

export type AssetFormValues = z.infer<typeof assetFormSchema>

export function toAssetPayload(values: AssetFormValues) {
  return {
    ticker: values.ticker?.trim() ? values.ticker.trim().toUpperCase() : null,
    name: values.name.trim(),
    asset_class: values.assetClass,
    institution: values.institution?.trim() ? values.institution.trim() : null,
    currency: values.currency.trim().toUpperCase(),
    price_mode: values.priceMode,
    manual_price: values.manualPrice ? values.manualPrice : null,
    manual_price_at: values.manualPrice ? new Date().toISOString() : null,
    coingecko_id:
      values.assetClass === "crypto" && values.coingeckoId ? values.coingeckoId : null,
    indexer: values.assetClass === "fixed_income" ? (values.indexer ?? null) : null,
    rate: values.assetClass === "fixed_income" && values.rate ? values.rate : null,
    maturity:
      values.assetClass === "fixed_income" && values.maturity ? values.maturity : null,
  }
}

export const accountFormSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome.").max(120),
  institution: z.string().trim().max(120).optional(),
  currency: z.string().trim().length(3).default("BRL"),
  type: z.enum(["bank", "brokerage", "other"]).default("other"),
  lastFourDigits: z
    .string()
    .trim()
    .regex(/^\d{0,4}$/, "Use no máximo 4 dígitos.")
    .optional(),
})

export type AccountFormValues = z.infer<typeof accountFormSchema>

export function toAccountPayload(values: AccountFormValues) {
  return {
    name: values.name.trim(),
    institution: values.institution?.trim() ? values.institution.trim() : null,
    currency: values.currency.trim().toUpperCase(),
    type: values.type,
    last_four_digits: values.lastFourDigits ? values.lastFourDigits : null,
  }
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })

export function formatBRL(value: string | null | undefined): string {
  if (value === null || value === undefined) return "—"
  return brl.format(Number(value))
}

export function formatQty(value: string): string {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 8 }).format(Number(value))
}
