import type { CategoryRow } from "@/lib/contas-data"
import type {
  BankAccountInput,
  BankRowInput,
  DatedValueInput,
} from "@/lib/patrimonio"
import type { RecurrenceBankRow } from "@/lib/recurrence"
import { supabase } from "@/lib/supabase"

export interface PatrimonioExtra {
  accounts: (BankAccountInput & { name: string })[]
  bankRows: BankRowInput[]
  recurrenceRows: RecurrenceBankRow[]
  otherAssets: DatedValueInput[]
  liabilities: DatedValueInput[]
}

/**
 * Accounts, statement rows (unbounded — the derived balance must see every
 * row), other assets and liabilities for net worth. The same statement
 * fetch also feeds recurrence suggestions (description + pairing columns).
 */
export async function loadPatrimonioExtra(): Promise<PatrimonioExtra | null> {
  if (!supabase) return null
  const [accountsRes, rowsRes, otherRes, liabRes] = await Promise.all([
    supabase.from("accounts").select("id,name,opening_balance"),
    supabase
      .from("bank_transactions")
      .select("account_id,posted_date,amount,description,transfer_pair_id"),
    supabase.from("other_assets").select("id,name,value,updated_at"),
    supabase.from("liabilities").select("id,name,principal,updated_at"),
  ])
  if (accountsRes.error || rowsRes.error || otherRes.error || liabRes.error) {
    return null
  }
  const transactions = ((rowsRes.data ?? []) as {
    account_id: string
    posted_date: string
    amount: string
    description: string
    transfer_pair_id: string | null
  }[]).map((r) => ({
    accountId: r.account_id,
    postedDate: r.posted_date,
    amount: r.amount,
    description: r.description,
    transferPairId: r.transfer_pair_id,
  }))
  return {
    accounts: ((accountsRes.data ?? []) as {
      id: string
      name: string
      opening_balance: string
    }[]).map((a) => ({ id: a.id, name: a.name, openingBalance: a.opening_balance })),
    bankRows: transactions.map(({ accountId, postedDate, amount }) => ({
      accountId,
      postedDate,
      amount,
    })),
    recurrenceRows: transactions,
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

/** Categories for the recurrence rule picker (transfer rules excluded in the UI). */
export async function loadCategories(): Promise<CategoryRow[] | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from("categories")
    .select("id,name,kind")
    .order("name")
  if (error) return null
  return (data ?? []) as CategoryRow[]
}
