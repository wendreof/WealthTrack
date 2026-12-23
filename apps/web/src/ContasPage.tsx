import { useCallback, useEffect, useState, type FormEvent } from "react"
import {
  findTransferPairs,
  type PairableRow,
  type TransferPairMatch,
} from "@wealthtrack/imports"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import Decimal from "decimal.js"
import { formatBRL } from "@/lib/asset-schema"
import {
  ACCOUNT_TYPE_LABELS,
  categoryOptionsFor,
  computeAccountBalance,
  pageBounds,
  type CategoryRow,
  type StatementRow,
} from "@/lib/contas-data"
import { genericError, selectClass } from "@/lib/carteira-data"
import { supabase } from "@/lib/supabase"
import {
  applyTransferPair,
  pairKey,
  parseDismissed,
  serializeDismissed,
  unlinkTransferPair,
} from "@/lib/transfer-pairs"

const DISMISS_KEY = "wt-transfer-dismissed"

function readDismissed(): Set<string> {
  try {
    return parseDismissed(window.sessionStorage.getItem(DISMISS_KEY))
  } catch {
    return new Set()
  }
}

function writeDismissed(dismissed: Set<string>): void {
  try {
    window.sessionStorage.setItem(DISMISS_KEY, serializeDismissed(dismissed))
  } catch {
    // Storage unavailable: dismissal is best-effort for this session.
  }
}

function isoToBr(iso: string): string {
  const [y, m, d] = iso.split("-")
  return `${d}/${m}/${y}`
}

function timestampToBr(iso: string): string {
  return isoToBr(iso.slice(0, 10))
}

/* ------------------------- list: /contas ------------------------- */

interface ListAccount {
  id: string
  name: string
  institution: string | null
  type: string
  last_four_digits: string | null
  opening_balance: string
}

export function ContasPage() {
  const [accounts, setAccounts] = useState<ListAccount[]>([])
  const [amounts, setAmounts] = useState<{ account_id: string; amount: string }[]>([])
  const [message, setMessage] = useState("")

  const load = useCallback(async () => {
    if (!supabase) return
    // Amount-only select: the derived sum needs every row, but only two light
    // columns come back. The paginated statement list stays strictly bounded.
    const [accountsRes, amountsRes] = await Promise.all([
      supabase
        .from("accounts")
        .select("id,name,institution,type,last_four_digits,opening_balance")
        .order("name"),
      supabase.from("bank_transactions").select("account_id,amount"),
    ])
    if (accountsRes.error || amountsRes.error) {
      setMessage(genericError)
      return
    }
    setAccounts((accountsRes.data ?? []) as ListAccount[])
    setAmounts((amountsRes.data ?? []) as { account_id: string; amount: string }[])
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const balanceOf = (account: ListAccount): string =>
    computeAccountBalance(
      account.opening_balance,
      amounts.filter((m) => m.account_id === account.id).map((m) => m.amount),
    )

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4">
      <h1 className="text-2xl font-semibold">Contas</h1>

      {message ? (
        <p role="alert" className="text-sm">
          {message}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle id="contas-list-title">Suas contas</CardTitle>
        </CardHeader>
        <CardContent>
          {accounts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma conta cadastrada. Contas são cadastradas na{" "}
              <a href="/carteira" className="underline underline-offset-4">
                Carteira
              </a>
              .
            </p>
          ) : (
            <div
              role="region"
              aria-labelledby="contas-list-title"
              tabIndex={0}
              className="overflow-x-auto"
            >
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Conta</th>
                    <th className="py-2 pr-3 font-medium">Tipo</th>
                    <th className="py-2 text-right font-medium">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((a) => (
                    <tr key={a.id} className="border-b border-border/60">
                      <td className="py-2 pr-3">
                        <a href={`/contas/${a.id}`} className="underline underline-offset-4">
                          {a.name}
                          {a.institution ? ` — ${a.institution}` : ""}
                          {a.last_four_digits ? ` (•••• ${a.last_four_digits})` : ""}
                        </a>
                      </td>
                      <td className="py-2 pr-3">{ACCOUNT_TYPE_LABELS[a.type] ?? a.type}</td>
                      <td className="py-2 text-right">{formatBRL(balanceOf(a))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

/* --------------------- detail: /contas/:id --------------------- */

interface AccountDetail {
  id: string
  name: string
  institution: string | null
  type: string
  last_four_digits: string | null
  opening_balance: string
  updated_at: string
}

export function ContaDetailPage({ accountId }: { accountId: string }) {
  const [account, setAccount] = useState<AccountDetail | null>(null)
  const [amounts, setAmounts] = useState<string[]>([])
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [rows, setRows] = useState<StatementRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [filterFrom, setFilterFrom] = useState("")
  const [filterTo, setFilterTo] = useState("")
  const [filterCategory, setFilterCategory] = useState("")
  const [message, setMessage] = useState("")
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<"loading" | "ready" | "notfound">("loading")
  const [ready, setReady] = useState(false)
  const [scanRows, setScanRows] = useState<PairableRow[]>([])
  const [suggestions, setSuggestions] = useState<TransferPairMatch[]>([])
  const [accountNames, setAccountNames] = useState<Record<string, string>>({})

  const loadAccount = useCallback(async () => {
    if (!supabase) return
    const [accRes, amtRes] = await Promise.all([
      supabase
        .from("accounts")
        .select("id,name,institution,type,last_four_digits,opening_balance,updated_at")
        .eq("id", accountId)
        .maybeSingle(),
      supabase.from("bank_transactions").select("amount").eq("account_id", accountId),
    ])
    if (accRes.error || !accRes.data) {
      setStatus("notfound")
      return
    }
    setAccount(accRes.data as AccountDetail)
    if (amtRes.error) {
      setMessage(genericError)
      setStatus("ready")
      return
    }
    setAmounts((amtRes.data ?? []).map((r) => r.amount))
    setStatus("ready")
  }, [accountId])

  const loadCategories = useCallback(async (): Promise<CategoryRow[]> => {
    if (!supabase) return []
    await supabase.rpc("ensure_default_categories")
    const { data, error } = await supabase.from("categories").select("id,name,kind").order("name")
    const cats = error ? [] : ((data ?? []) as CategoryRow[])
    setCategories(cats)
    return cats
  }, [])

  /**
   * App-side pairing scan over the user's unpaired rows (RLS-scoped, so
   * nothing pairs across users): auto-confidence pairs are applied once
   * (session-dismissed pairs stay unlinked), the rest become suggestions.
   */
  const runPairingScan = useCallback(async (cats: CategoryRow[]) => {
    if (!supabase) return
    const [scanRes, accountsRes] = await Promise.all([
      supabase
        .from("bank_transactions")
        .select("id,account_id,posted_date,amount,description,transfer_pair_id")
        .is("transfer_pair_id", null)
        .limit(5000),
      supabase.from("accounts").select("id,name"),
    ])
    if (scanRes.error || accountsRes.error) return
    const rows: PairableRow[] = (scanRes.data ?? []).map((r) => ({
      id: r.id,
      accountId: r.account_id,
      postedDate: r.posted_date,
      amount: r.amount,
      description: r.description,
      transferPairId: r.transfer_pair_id,
    }))
    setScanRows(rows)
    setAccountNames(
      Object.fromEntries((accountsRes.data ?? []).map((a: { id: string; name: string }) => [a.id, a.name])),
    )
    const transferCat = cats.find((c) => c.kind === "transfer")
    const dismissed = readDismissed()
    const remaining: TransferPairMatch[] = []
    for (const match of findTransferPairs(rows)) {
      const key = pairKey(match.rowA, match.rowB)
      if (match.confidence === "auto" && transferCat && !dismissed.has(key)) {
        const outcome = await applyTransferPair(supabase, match.rowA, match.rowB, transferCat.id)
        if (outcome.ok) continue
      }
      remaining.push(match)
    }
    setSuggestions(remaining)
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      await loadAccount()
      const cats = await loadCategories()
      if (cancelled) return
      await runPairingScan(cats)
      if (!cancelled) setReady(true)
    })()
    return () => {
      cancelled = true
    }
  }, [loadAccount, loadCategories, runPairingScan])

  const loadStatement = useCallback(async () => {
    if (!supabase) return
    let query = supabase
      .from("bank_transactions")
      .select("id,posted_date,amount,description,category_id,transfer_pair_id", {
        count: "exact",
      })
      .eq("account_id", accountId)
      .order("posted_date", { ascending: false })
      .order("id", { ascending: false })
    if (filterFrom) query = query.gte("posted_date", filterFrom)
    if (filterTo) query = query.lte("posted_date", filterTo)
    if (filterCategory === "none") query = query.is("category_id", null)
    else if (filterCategory) query = query.eq("category_id", filterCategory)
    const bounds = pageBounds(page, total)
    const { data, error, count } = await query.range(bounds.from, bounds.to)
    if (error) {
      setMessage(genericError)
      return
    }
    setRows((data ?? []) as StatementRow[])
    const nextTotal = count ?? 0
    setTotal(nextTotal)
    if ((data ?? []).length === 0 && nextTotal > 0 && page > 1) {
      setPage(pageBounds(page, nextTotal).totalPages)
    }
  }, [accountId, page, total, filterFrom, filterTo, filterCategory])

  useEffect(() => {
    if (ready) void loadStatement()
  }, [ready, loadStatement])

  async function unlink(row: StatementRow) {
    if (!supabase || !row.transfer_pair_id) return
    const outcome = await unlinkTransferPair(supabase, {
      id: row.id,
      transferPairId: row.transfer_pair_id,
    })
    if (!outcome.ok) {
      setMessage(outcome.code ? genericError : "Não foi possível remover o vínculo.")
      return
    }
    const dismissed = readDismissed()
    dismissed.add(pairKey(row.id, row.transfer_pair_id))
    writeDismissed(dismissed)
    setSuggestions((prev) =>
      prev.filter(
        (m) =>
          !(
            (m.rowA === row.id && m.rowB === row.transfer_pair_id) ||
            (m.rowB === row.id && m.rowA === row.transfer_pair_id)
          ),
      ),
    )
    setMessage("Vínculo de transferência removido.")
    await loadStatement()
  }

  async function pairSuggested(match: TransferPairMatch) {
    if (!supabase) return
    const transferCat = categories.find((c) => c.kind === "transfer")
    if (!transferCat) {
      setMessage("Categoria Transferência não encontrada. Recarregue a página.")
      return
    }
    const outcome = await applyTransferPair(supabase, match.rowA, match.rowB, transferCat.id)
    if (!outcome.ok) {
      setMessage(
        outcome.rolledBack
          ? "Não foi possível vincular a transferência. Tente novamente."
          : genericError,
      )
      return
    }
    setSuggestions((prev) => prev.filter((m) => m !== match))
    setMessage("Transferência vinculada.")
    await loadStatement()
  }

  async function setCategory(row: StatementRow, value: string) {
    if (!supabase) return
    const { error } = await supabase
      .from("bank_transactions")
      .update({ category_id: value === "" ? null : value })
      .eq("id", row.id)
    if (error) {
      setMessage(
        error.code === "23514"
          ? "Linhas pareadas em transferência só aceitam categorias de transferência."
          : genericError,
      )
      return
    }
    setMessage("")
    await loadStatement()
  }

  async function applyCategoryToDescription(row: StatementRow) {
    if (!supabase || !row.category_id) return
    const { data, error } = await supabase
      .from("bank_transactions")
      .update({ category_id: row.category_id })
      .eq("description", row.description)
      .select("id")
    if (error) {
      setMessage(
        error.code === "23514"
          ? "Alguma linha com esta descrição é transferência pareada — use categorias de transferência."
          : genericError,
      )
      return
    }
    setMessage(`Categoria aplicada a ${(data ?? []).length} lançamento(s) com a mesma descrição.`)
    await loadStatement()
  }

  async function saveOpening(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || saving) return
    const raw = String(new FormData(event.currentTarget).get("opening") ?? "").trim()
    let valid = /^-?\d+(\.\d+)?$/.test(raw)
    if (valid) {
      try {
        valid = new Decimal(raw).decimalPlaces() <= 2
      } catch {
        valid = false
      }
    }
    if (!valid) {
      setMessage("Saldo inicial inválido. Use números com até duas casas decimais.")
      return
    }
    setSaving(true)
    setMessage("")
    try {
      const { error } = await supabase
        .from("accounts")
        .update({ opening_balance: raw, updated_at: new Date().toISOString() })
        .eq("id", accountId)
      if (error) throw error
      setMessage("Saldo inicial salvo.")
      await loadAccount()
    } catch {
      setMessage(genericError)
    } finally {
      setSaving(false)
    }
  }

  if (status === "loading") {
    return (
      <main className="mx-auto w-full max-w-3xl p-4">
        <p className="text-sm text-muted-foreground">Carregando…</p>
      </main>
    )
  }

  if (status === "notfound" || !account) {
    return (
      <main className="mx-auto w-full max-w-3xl p-4">
        <p className="text-sm text-muted-foreground">
          Conta não encontrada.{" "}
          <a href="/contas" className="underline underline-offset-4">
            Voltar para Contas
          </a>
        </p>
      </main>
    )
  }

  const balance = computeAccountBalance(account.opening_balance, amounts)
  const bounds = pageBounds(page, total)
  const categoryName = (id: string | null) =>
    id === null ? null : (categories.find((c) => c.id === id)?.name ?? "—")
  const scanById = (id: string) => scanRows.find((r) => r.id === id)
  const visibleSuggestions = suggestions.filter((m) => {
    const a = scanById(m.rowA)
    const b = scanById(m.rowB)
    return a?.accountId === accountId || b?.accountId === accountId
  })

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4">
      <a href="/contas" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        ← Contas
      </a>

      <div>
        <h1 className="text-2xl font-semibold">{account.name}</h1>
        <p className="text-sm text-muted-foreground">
          {[account.institution, ACCOUNT_TYPE_LABELS[account.type] ?? account.type]
            .filter(Boolean)
            .join(" · ")}
          {account.last_four_digits ? ` · •••• ${account.last_four_digits}` : ""}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle id="saldo-title">Saldo</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div>
            <p className="text-3xl font-semibold">{formatBRL(balance)}</p>
            <p className="hint mt-1">Saldo inicial + lançamentos do extrato (derivado, não armazenado).</p>
          </div>

          <form
            action="/contas"
            method="post"
            onSubmit={saveOpening}
            aria-labelledby="saldo-title"
            className="flex flex-wrap items-end gap-3"
          >
            <div className="field w-44">
              <Label htmlFor="opening">Saldo inicial (R$)</Label>
              <Input
                id="opening"
                name="opening"
                type="text"
                inputMode="decimal"
                required
                defaultValue={account.opening_balance}
                enterKeyHint="done"
              />
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? "Salvando…" : "Salvar saldo inicial"}
            </Button>
            <p className="hint w-full sm:w-auto">
              Saldo inicial — valor de abertura da conta; alterações ficam registradas (última edição em{" "}
              {timestampToBr(account.updated_at)}).
            </p>
          </form>
        </CardContent>
      </Card>

      <Card aria-labelledby="extrato-title">
        <CardHeader>
          <CardTitle id="extrato-title">Extrato</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <search>
            <form
              action="/contas"
              method="get"
              className="grid gap-4 sm:grid-cols-3"
              onSubmit={(e) => e.preventDefault()}
            >
              <div className="field">
                <Label htmlFor="filterFrom">De</Label>
                <Input
                  id="filterFrom"
                  type="date"
                  value={filterFrom}
                  onChange={(e) => {
                    setFilterFrom(e.target.value)
                    setPage(1)
                  }}
                />
              </div>
              <div className="field">
                <Label htmlFor="filterTo">Até</Label>
                <Input
                  id="filterTo"
                  type="date"
                  value={filterTo}
                  onChange={(e) => {
                    setFilterTo(e.target.value)
                    setPage(1)
                  }}
                />
              </div>
              <div className="field">
                <Label htmlFor="filterCategory">Categoria</Label>
                <select
                  id="filterCategory"
                  className={selectClass}
                  value={filterCategory}
                  onChange={(e) => {
                    setFilterCategory(e.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">Todas</option>
                  <option value="none">Sem categoria</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </form>
          </search>

          <div role="region" aria-labelledby="extrato-title" tabIndex={0} className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Data</th>
                  <th className="py-2 pr-3 font-medium">Descrição</th>
                  <th className="py-2 pr-3 text-right font-medium">Valor</th>
                  <th className="py-2 pr-3 font-medium">Categoria</th>
                  <th className="py-2 font-medium">Ações</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b border-border/60">
                    <td className="py-2 pr-3 whitespace-nowrap">{isoToBr(row.posted_date)}</td>
                    <td className="py-2 pr-3">
                      <span className="block max-w-56 truncate sm:max-w-none" title={row.description}>
                        {row.description}
                      </span>
                      {row.transfer_pair_id ? (
                        <span className="mt-1 inline-block rounded-full border border-sky-500/40 px-2 py-0.5 text-xs text-sky-700 dark:text-sky-300">
                          Transferência
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap">{formatBRL(row.amount)}</td>
                    <td className="py-2 pr-3">
                      {categoryName(row.category_id) ?? (
                        <span className="text-muted-foreground">Sem categoria</span>
                      )}
                    </td>
                    <td className="py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Categoria de ${row.description}`}
                          className={`${selectClass} h-8 w-36`}
                          value={row.category_id ?? ""}
                          onChange={(e) => void setCategory(row, e.target.value)}
                        >
                          <option value="">Sem categoria</option>
                          {categoryOptionsFor(row, categories).map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={!row.category_id}
                          onClick={() => void applyCategoryToDescription(row)}
                          title="Aplicar esta categoria a todos os lançamentos com a mesma descrição"
                        >
                          Aplicar à descrição
                        </Button>
                        {row.transfer_pair_id ? (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => void unlink(row)}
                            title="Desvincular esta transferência"
                          >
                            Desvincular
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-4 text-muted-foreground">
                      {total === 0 ? (
                        <>
                          Nenhum lançamento nesta conta ainda.{" "}
                          <a href="/importar" className="underline underline-offset-4">
                            Importe um extrato
                          </a>
                          .
                        </>
                      ) : (
                        "Nenhum lançamento com os filtros atuais."
                      )}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">
              Página {bounds.totalPages > 0 ? Math.min(page, bounds.totalPages) : 1} de{" "}
              {bounds.totalPages} · {total} lançamento(s)
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Anterior
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={page >= bounds.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Próxima
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {visibleSuggestions.length > 0 ? (
        <Card aria-labelledby="transfer-suggestions-title">
          <CardHeader>
            <CardTitle id="transfer-suggestions-title">Sugestões de transferência</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {visibleSuggestions.map((match) => {
              const a = scanById(match.rowA)
              const b = scanById(match.rowB)
              if (!a || !b) return null
              return (
                <div
                  key={`${match.rowA}|${match.rowB}`}
                  className="flex flex-col gap-2 rounded-md border border-border/60 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="text-sm">
                    {[a, b].map((side) => (
                      <p key={side.id} className="truncate">
                        {isoToBr(side.postedDate)} · {side.description} ·{" "}
                        {formatBRL(side.amount)} · {accountNames[side.accountId] ?? "—"}
                      </p>
                    ))}
                    <p className="text-xs text-muted-foreground">
                      {match.confidence === "auto" ? "Detecção automática" : "Detecção aproximada"}
                    </p>
                  </div>
                  <Button type="button" onClick={() => void pairSuggested(match)}>
                    Vincular
                  </Button>
                </div>
              )
            })}
          </CardContent>
        </Card>
      ) : null}

      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}
    </div>
  )
}
