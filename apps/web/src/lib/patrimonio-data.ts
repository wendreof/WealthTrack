import type {
  BankAccountInput,
  BankRowInput,
  DatedValueInput,
} from "@/lib/patrimonio"
import { supabase } from "@/lib/supabase"

export interface PatrimonioExtra {
  accounts: (BankAccountInput & { name: string })[]
  bankRows: BankRowInput[]
  otherAssets: DatedValueInput[]
  liabilities: DatedValueInput[]
}

/**
 * Accounts, statement rows (amount-only, unbounded — the derived balance
 * must see every row), other assets and liabilities for net worth.
 */
export async function loadPatrimonioExtra(): Promise<PatrimonioExtra | null> {
  if (!supabase) return null
  const [accountsRes, rowsRes, otherRes, liabRes] = await Promise.all([
    supabase.from("accounts").select("id,name,opening_balance"),
    supabase.from("bank_transactions").select("account_id,posted_date,amount"),
    supabase.from("other_assets").select("id,name,value,updated_at"),
    supabase.from("liabilities").select("id,name,principal,updated_at"),
  ])
  if (accountsRes.error || rowsRes.error || otherRes.error || liabRes.error) {
    return null
  }
  return {
    accounts: ((accountsRes.data ?? []) as {
      id: string
      name: string
      opening_balance: string
    }[]).map((a) => ({ id: a.id, name: a.name, openingBalance: a.opening_balance })),
    bankRows: ((rowsRes.data ?? []) as {
      account_id: string
      posted_date: string
      amount: string
    }[]).map((r) => ({
      accountId: r.account_id,
      postedDate: r.posted_date,
      amount: r.amount,
    })),
    otherAssets: ((otherRes.data ?? []) as {
      id: string
      value: string
      updated_at: string
    }[]).map((r) => ({ id: r.id, value: r.value, updatedAt: r.updated_at })),
    liabilities: ((liabRes.data ?? []) as {
      id: string
      principal: string
      updated_at: string
    }[]).map((r) => ({ id: r.id, value: r.principal, updatedAt: r.updated_at })),
  }
}
