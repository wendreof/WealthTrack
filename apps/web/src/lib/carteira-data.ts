import type { AccountRow, AssetRow, EntryRow } from "@/lib/portfolio-view"
import { supabase } from "@/lib/supabase"

export const genericError = "Não foi possível concluir. Tente de novo."

export const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"

export interface CarteiraData {
  assets: AssetRow[]
  entries: EntryRow[]
  accounts: AccountRow[]
}

export async function loadCarteiraData(): Promise<CarteiraData | null> {
  if (!supabase) return null
  const [assetsRes, entriesRes, accountsRes] = await Promise.all([
    supabase
      .from("assets")
      .select("id,ticker,name,asset_class,currency,price_mode,manual_price,indexer,rate,maturity")
      .order("ticker"),
    supabase
      .from("ledger_entries")
      .select("id,asset_id,entry_type,quantity,unit_price,fees,factor,net_amount,occurred_on,transfer_pair_id")
      .order("occurred_on", { ascending: true })
      .limit(1000),
    supabase.from("accounts").select("id,name,institution,currency,type,last_four_digits").order("name"),
  ])
  if (assetsRes.error || entriesRes.error || accountsRes.error) return null
  return {
    assets: (assetsRes.data ?? []) as AssetRow[],
    entries: (entriesRes.data ?? []) as EntryRow[],
    accounts: (accountsRes.data ?? []) as AccountRow[],
  }
}
