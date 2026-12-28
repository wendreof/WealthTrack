import { useCallback, useEffect, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatBRL } from "@/lib/asset-schema"
import {
  checkFileSize,
  ledgerBalanceWarning,
  parseStatement,
  planImport,
  ptBrError,
  sha256Hex,
  type ImportCandidate,
  type ParsedStatement,
} from "@/lib/import-flow"
import {
  CATEGORY_RULES_KEY,
  parseCategoryRules,
} from "@/lib/recurrence"
import { supabase } from "@/lib/supabase"

const genericError = "Não foi possível concluir. Tente de novo."

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"

interface AccountOption {
  id: string
  name: string
  institution: string | null
  opening_balance: string
}

interface Preview {
  accountId: string
  fileName: string
  fileHash: string
  parsed: ParsedStatement
  toInsert: ImportCandidate[]
  skipped: number
  warning: string | null
}

function isoToBr(iso: string): string {
  const [y, m, d] = iso.split("-")
  return `${d}/${m}/${y}`
}

function encodingLabel(encoding: string): string {
  return encoding === "utf-8" ? "UTF-8" : "Windows-1252"
}

export function ImportarPage({ userId }: { userId: string }) {
  const [accounts, setAccounts] = useState<AccountOption[]>([])
  const [preview, setPreview] = useState<Preview | null>(null)
  const [message, setMessage] = useState("")
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    if (!supabase) return
    const { data, error } = await supabase
      .from("accounts")
      .select("id,name,institution,opening_balance")
      .order("name")
    if (!error) setAccounts((data ?? []) as AccountOption[])
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function resetPreview() {
    setPreview(null)
    setMessage("")
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || saving) return
    const form = event.currentTarget
    const raw = Object.fromEntries(new FormData(form).entries())
    const accountId = String(raw.accountId ?? "")
    const file = raw.file
    if (!accountId || !(file instanceof File) || file.size === 0) {
      setMessage("Escolha uma conta e um arquivo de extrato.")
      return
    }
    const sizeError = checkFileSize(file.size)
    if (sizeError) {
      setMessage(sizeError)
      return
    }
    setSaving(true)
    setMessage("")
    setPreview(null)
    try {
      const buffer = new Uint8Array(await file.arrayBuffer())
      const fileHash = await sha256Hex(buffer)
      const parsed = parseStatement(file.name, buffer)
      if (parsed.transactions.length === 0 && parsed.errors.length === 0) {
        setMessage("Nenhum lançamento reconhecido no arquivo.")
        return
      }
      const [hashesRes, rowsRes] = await Promise.all([
        supabase.from("bank_transactions").select("import_hash").eq("account_id", accountId),
        supabase.from("bank_transactions").select("posted_date,amount").eq("account_id", accountId),
      ])
      if (hashesRes.error) throw hashesRes.error
      if (rowsRes.error) throw rowsRes.error
      const plan = await planImport(
        accountId,
        (hashesRes.data ?? []).map((r) => r.import_hash as string),
        parsed.transactions,
      )
      const account = accounts.find((a) => a.id === accountId)
      const existingRows = (rowsRes.data ?? []).map((r) => ({
        postedDate: r.posted_date,
        amount: r.amount,
      }))
      const warning = ledgerBalanceWarning({
        openingBalance: account?.opening_balance ?? "0",
        existing: existingRows,
        candidates: plan.toInsert,
        ledgerBalance: parsed.ledgerBalance,
        ledgerAsOf: parsed.ledgerAsOf,
      })
      setPreview({
        accountId,
        fileName: file.name,
        fileHash,
        parsed,
        toInsert: plan.toInsert,
        skipped: plan.skipped,
        warning,
      })
    } catch {
      setMessage(genericError)
    } finally {
      setSaving(false)
    }
  }

  async function confirmImport() {
    if (!supabase || !preview || saving) return
    setSaving(true)
    setMessage("")
    try {
      const { data: batch, error: batchError } = await supabase
        .from("import_batches")
        .insert({
          user_id: userId,
          account_id: preview.accountId,
          format: preview.parsed.format,
          file_name: preview.fileName,
          file_hash: preview.fileHash,
          total_rows: preview.toInsert.length + preview.skipped + preview.parsed.errors.length,
          imported_rows: preview.toInsert.length,
          skipped_rows: preview.skipped,
          error_rows: preview.parsed.errors.length,
          errors: preview.parsed.errors.map((e) => ({ row: e.row, reason: ptBrError(e.reason) })),
        })
        .select("id")
        .single()
      if (batchError) throw batchError
      const { error: rowsError } = await supabase.from("bank_transactions").insert(
        preview.toInsert.map((c) => ({
          user_id: userId,
          account_id: preview.accountId,
          posted_date: c.postedDate,
          amount: c.amount,
          description: c.description,
          fitid: c.fitid,
          import_hash: c.importHash,
          import_batch_id: batch.id,
          category_id: null,
        })),
      )
      if (rowsError) {
        // Roll the batch back: no half-imported batch ever stays behind.
        await supabase.from("import_batches").delete().eq("id", batch.id)
        if (rowsError.code === "23505") {
          setMessage("Alguns lançamentos já foram importados. Tente de novo.")
        } else {
          throw rowsError
        }
        return
      }
      // Category rules from recurrence suggestions: exact-description bulk
      // apply scoped to this batch, so future imports land categorized.
      // Best-effort — a rule pointing at a deleted category must never fail
      // an import that already succeeded.
      let ruled = 0
      try {
        for (const rule of parseCategoryRules(localStorage.getItem(CATEGORY_RULES_KEY))) {
          const { data, error } = await supabase
            .from("bank_transactions")
            .update({ category_id: rule.categoryId })
            .eq("import_batch_id", batch.id)
            .eq("description", rule.description)
            .select("id")
          if (!error) ruled += (data ?? []).length
        }
      } catch {
        // Network failure after a successful insert: keep the import result.
      }
      const parts = [
        `${preview.toInsert.length} lançamento(s) importado(s).`,
        `${preview.skipped} ignorado(s) por duplicidade.`,
      ]
      if (ruled > 0) parts.push(`${ruled} já categorizado(s) por regra.`)
      if (preview.parsed.errors.length > 0) {
        parts.push(`${preview.parsed.errors.length} linha(s) com erro de leitura.`)
      }
      setMessage(parts.join(" "))
      setPreview(null)
      formReset()
    } catch {
      setMessage(genericError)
    } finally {
      setSaving(false)
    }
  }

  const [formKey, setFormKey] = useState(0)
  function formReset() {
    setFormKey((k) => k + 1)
  }

  const dates = (preview?.parsed.transactions ?? [])
    .map((t) => t.postedDate)
    .filter((d): d is string => d !== null)
  const period =
    dates.length > 0
      ? `${isoToBr(dates.reduce((a, b) => (a < b ? a : b)))} – ${isoToBr(
          dates.reduce((a, b) => (a > b ? a : b)),
        )}`
      : "—"
  const previewErrors = preview?.parsed.errors ?? []
  const previewRows = preview?.toInsert.slice(0, 10) ?? []

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4">
      <h1 className="text-2xl font-semibold">Importar extrato</h1>

      <Card>
        <CardHeader>
          <CardTitle id="importar-title">Arquivo de extrato</CardTitle>
        </CardHeader>
        <CardContent>
          {accounts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma conta cadastrada ainda. Cadastre uma conta na carteira antes de importar.
            </p>
          ) : (
            <form
              key={formKey}
              action="/importar"
              method="post"
              onSubmit={submit}
              aria-labelledby="importar-title"
              className="grid gap-4"
            >
              <div className="field">
                <Label htmlFor="accountId">
                  Conta <span aria-hidden="true">*</span>
                </Label>
                <select id="accountId" name="accountId" required className={selectClass} defaultValue="">
                  <option value="" disabled>
                    Selecione uma conta
                  </option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.institution ? `${a.institution} — ${a.name}` : a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <Label htmlFor="file">
                  Arquivo (.ofx, .qfx ou .csv) <span aria-hidden="true">*</span>
                </Label>
                <Input id="file" name="file" type="file" accept=".ofx,.qfx,.csv" required />
                <span className="hint">
                  O arquivo é lido no seu navegador e nunca é enviado para nenhum servidor.
                </span>
              </div>

              <Button type="submit" disabled={saving}>
                {saving ? "Lendo…" : "Ler extrato"}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {preview ? (
        <Card aria-labelledby="prev-title">
          <CardHeader>
            <CardTitle id="prev-title">Prévia da importação</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">Arquivo</dt>
                <dd className="truncate" title={preview.fileName}>
                  {preview.fileName}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Formato</dt>
                <dd>{preview.parsed.format === "ofx" ? "OFX" : "CSV"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Codificação</dt>
                <dd>{encodingLabel(preview.parsed.encoding)}</dd>
              </div>
              {preview.parsed.format === "csv" ? (
                <div>
                  <dt className="text-muted-foreground">Separador</dt>
                  <dd>{preview.parsed.separator ?? "—"}</dd>
                </div>
              ) : null}
              <div>
                <dt className="text-muted-foreground">Período</dt>
                <dd>{period}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Novos / duplicados / erros</dt>
                <dd>
                  {preview.toInsert.length} / {preview.skipped} / {previewErrors.length}
                </dd>
              </div>
            </dl>

            {preview.warning ? (
              <p role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                {preview.warning}
              </p>
            ) : null}

            {previewErrors.length > 0 ? (
              <div className="text-sm">
                <p className="font-medium">Linhas ignoradas na leitura</p>
                <ul className="mt-1 list-inside list-disc text-muted-foreground">
                  {previewErrors.slice(0, 5).map((e, i) => (
                    <li key={`${e.row}-${i}`}>
                      Linha {e.row}: {ptBrError(e.reason)}
                    </li>
                  ))}
                  {previewErrors.length > 5 ? (
                    <li>… e mais {previewErrors.length - 5} linha(s)</li>
                  ) : null}
                </ul>
              </div>
            ) : null}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="pb-2 text-left text-sm text-muted-foreground">
                  {preview.toInsert.length > 10
                    ? `Primeiros 10 de ${preview.toInsert.length} lançamentos a importar`
                    : `${preview.toInsert.length} lançamento(s) a importar`}
                </caption>
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Data</th>
                    <th className="py-2 pr-3 font-medium">Descrição</th>
                    <th className="py-2 text-right font-medium">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((c) => (
                    <tr key={c.importHash} className="border-b border-border/60">
                      <td className="py-2 pr-3 whitespace-nowrap">{isoToBr(c.postedDate)}</td>
                      <td className="py-2 pr-3">{c.description}</td>
                      <td className="py-2 text-right">{formatBRL(c.amount)}</td>
                    </tr>
                  ))}
                  {previewRows.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-4 text-muted-foreground">
                        Nenhum lançamento novo — tudo já foi importado antes.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                onClick={() => void confirmImport()}
                disabled={saving || preview.toInsert.length === 0}
              >
                {saving
                  ? "Importando…"
                  : preview.toInsert.length === 0
                    ? "Nada a importar"
                    : `Importar ${preview.toInsert.length} lançamento(s)`}
              </Button>
              <Button type="button" variant="outline" onClick={resetPreview} disabled={saving}>
                Cancelar
              </Button>
            </div>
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
