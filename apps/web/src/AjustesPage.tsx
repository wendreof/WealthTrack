import { useEffect, useState, type FormEvent } from "react"
import { NotificationControl } from "@/components/NotificationControl"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { ALERT_DEFAULT_THRESHOLDS, type AlertType } from "@/lib/alerts"
import {
  alertRulePayload,
  loadAlertRules,
  saveAlertRule,
  serializeThreshold,
  thresholdForInput,
  type AlertRuleRow,
  type ThresholdAlertType,
} from "@/lib/alert-rules"
import { isDeleteConfirmed } from "@/lib/delete-account"
import { fetchExportPayload } from "@/lib/export-data"
import { MONTHLY_CAP } from "@/lib/quotes-core"
import { supabase } from "@/lib/supabase"

interface UsageRow {
  provider: string
  cycle_start: string
  count: number
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: string }>
}

interface ThresholdField {
  type: ThresholdAlertType
  title: string
  label: string
  unit: string
}

const THRESHOLD_FIELDS: readonly ThresholdField[] = [
  { type: "stale_quote", title: "Cotação manual desatualizada", label: "Avisar após", unit: "dias" },
  { type: "concentration", title: "Concentração acima do limite", label: "Limite", unit: "%" },
  { type: "due_soon", title: "Vencimentos próximos", label: "Avisar com antecedência", unit: "dias" },
]

const PROVIDER_LABELS: Record<string, string> = {
  brapi: "brapi",
  coingecko: "CoinGecko",
}

function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(
    new Date(iso),
  )
}

function formatDate(isoDate: string): string {
  return `${isoDate.slice(8, 10)}/${isoDate.slice(5, 7)}`
}

async function loadUsage(): Promise<UsageRow[] | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from("provider_usage")
    .select("provider,cycle_start,count")
    .order("cycle_start", { ascending: false })
  if (error) return null
  return (data ?? []) as UsageRow[]
}

async function loadLastSync(): Promise<string | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from("quote_cache")
    .select("fetched_at")
    .order("fetched_at", { ascending: false })
    .limit(1)
  if (error) return null
  const row = (data ?? [])[0] as { fetched_at: string } | undefined
  return row?.fetched_at ?? null
}

export function AjustesPage({ userId }: { userId: string }) {
  const [usage, setUsage] = useState<UsageRow[] | null>(null)
  const [lastSync, setLastSync] = useState<string | null>(null)
  const [rules, setRules] = useState<AlertRuleRow[] | null>(null)
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)
  const [exportState, setExportState] = useState<"idle" | "working" | "done" | "error">("idle")
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle")
  const [thresholdErrors, setThresholdErrors] = useState<Partial<Record<ThresholdAlertType, boolean>>>({})
  const [deleteState, setDeleteState] = useState<"idle" | "working" | "error">("idle")
  const [deleteInvalid, setDeleteInvalid] = useState(false)

  useEffect(() => {
    void (async () => {
      const [usageRows, syncIso, ruleRows] = await Promise.all([
        loadUsage(),
        loadLastSync(),
        loadAlertRules(),
      ])
      setUsage(usageRows)
      setLastSync(syncIso)
      setRules(ruleRows ?? [])
    })()
  }, [])

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }
    const onInstalled = () => setInstallPrompt(null)
    window.addEventListener("beforeinstallprompt", onPrompt)
    window.addEventListener("appinstalled", onInstalled)
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt)
      window.removeEventListener("appinstalled", onInstalled)
    }
  }, [])

  async function promptInstall() {
    if (!installPrompt) return
    await installPrompt.prompt()
    const choice = await installPrompt.userChoice
    if (choice.outcome === "accepted") setInstallPrompt(null)
  }

  async function exportData() {
    setExportState("working")
    const payload = await fetchExportPayload(new Date())
    if (!payload) {
      setExportState("error")
      return
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = `wealthtrack-export-${payload.exported_at.slice(0, 10)}.json`
    anchor.click()
    URL.revokeObjectURL(url)
    setExportState("done")
  }

  function ruleFor(type: AlertType): AlertRuleRow | undefined {
    return rules?.find((r) => r.type === type)
  }

  async function submitAlerts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const invalid: ThresholdAlertType[] = []
    for (const field of THRESHOLD_FIELDS) {
      const raw = String(data.get(`threshold-${field.type}`) ?? "")
      const usable = raw.trim() === "" || serializeThreshold(raw) !== null
      if (!usable) invalid.push(field.type)
    }
    const errors: Partial<Record<ThresholdAlertType, boolean>> = {}
    for (const type of invalid) errors[type] = true
    setThresholdErrors(errors)
    if (invalid.length > 0) {
      form.querySelector<HTMLInputElement>(`[name="threshold-${invalid[0]}"]`)?.focus()
      return
    }
    setSaveState("saving")
    const payloads = [
      alertRulePayload(userId, "daily_summary", null, data.get("enabled-daily_summary") === "on"),
      ...THRESHOLD_FIELDS.map((field) =>
        alertRulePayload(
          userId,
          field.type,
          serializeThreshold(String(data.get(`threshold-${field.type}`) ?? "")),
          data.get(`enabled-${field.type}`) === "on",
        ),
      ),
    ]
    const results = await Promise.all(payloads.map((payload) => saveAlertRule(payload)))
    if (results.every(Boolean)) {
      setRules((current) =>
        payloads.map((payload) => ({
          type: payload.type,
          threshold: payload.threshold,
          enabled: payload.enabled,
          last_sent_at:
            current?.find((r) => r.type === payload.type)?.last_sent_at ?? null,
        })),
      )
      setSaveState("saved")
    } else {
      setSaveState("error")
    }
  }

  function clearThresholdError(type: ThresholdAlertType) {
    setThresholdErrors((current) => (current[type] ? { ...current, [type]: false } : current))
  }

  async function submitDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const typed = String(new FormData(form).get("confirm") ?? "")
    if (!isDeleteConfirmed(typed)) {
      setDeleteInvalid(true)
      form.querySelector<HTMLInputElement>(`[name="confirm"]`)?.focus()
      return
    }
    setDeleteInvalid(false)
    setDeleteState("working")
    if (!supabase) {
      setDeleteState("error")
      return
    }
    const { error } = await supabase.rpc("delete_account")
    if (error) {
      setDeleteState("error")
      return
    }
    await supabase.auth.signOut()
  }

  const latestUsage = new Map<string, UsageRow>()
  for (const row of usage ?? []) {
    if (!latestUsage.has(row.provider)) latestUsage.set(row.provider, row)
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">Ajustes</h1>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">Conta</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-1 text-sm">
          {usage === null ? (
            <p className="text-muted-foreground">Uso de cotações indisponível no momento.</p>
          ) : latestUsage.size === 0 ? (
            <p className="text-muted-foreground">Sem requisições externas neste ciclo.</p>
          ) : (
            [...latestUsage.values()].map((row) => (
              <p key={row.provider}>
                {PROVIDER_LABELS[row.provider] ?? row.provider}: {row.count} de {MONTHLY_CAP}{" "}
                requisições no ciclo desde {formatDate(row.cycle_start)}.
              </p>
            ))
          )}
          <p className="text-muted-foreground">
            {lastSync
              ? `Última sincronização de cotações: ${formatDateTime(lastSync)}.`
              : "Ainda não houve sincronização de cotações."}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Exportar dados (LGPD)
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <p className="text-muted-foreground">
            Baixa um arquivo JSON com seus dados: perfis, contas, ativos, lançamentos, categorias,
            extratos, outros bens, dívidas e regras de alerta.
          </p>
          <div>
            <Button
              type="button"
              variant="outline"
              disabled={exportState === "working"}
              onClick={() => void exportData()}
            >
              {exportState === "working" ? "Exportando…" : "Exportar dados (JSON)"}
            </Button>
          </div>
          {exportState === "done" ? (
            <p role="status">Exportação concluída.</p>
          ) : exportState === "error" ? (
            <p role="alert">Não foi possível exportar. Tente novamente.</p>
          ) : null}
        </CardContent>
      </Card>

      {installPrompt ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Instalar app
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <p className="text-muted-foreground">
              Instale o WealthTrack para usá-lo como aplicativo, em tela cheia e sem navegador.
            </p>
            <div>
              <Button type="button" variant="outline" onClick={() => void promptInstall()}>
                Instalar WealthTrack
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <NotificationControl userId={userId} />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle id="alertas-title" className="text-sm font-medium text-muted-foreground">
            Alertas
          </CardTitle>
        </CardHeader>
        <CardContent>
          {rules === null ? (
            <p className="text-sm text-muted-foreground">Carregando…</p>
          ) : (
            <form
              aria-labelledby="alertas-title"
              className="grid gap-4"
              onSubmit={(event) => void submitAlerts(event)}
            >
              <fieldset className="grid gap-2">
                <legend className="text-sm font-medium">Resumo do dia</legend>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="enabled-daily_summary"
                    defaultChecked={ruleFor("daily_summary")?.enabled ?? true}
                    className="size-4 accent-primary"
                  />
                  Ativar o resumo diário de patrimônio e resultado
                </label>
              </fieldset>

              {THRESHOLD_FIELDS.map((field) => (
                <fieldset key={field.type} className="grid gap-2">
                  <legend className="text-sm font-medium">{field.title}</legend>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name={`enabled-${field.type}`}
                      defaultChecked={ruleFor(field.type)?.enabled ?? true}
                      className="size-4 accent-primary"
                    />
                    Ativar este alerta
                  </label>
                  <div className="grid gap-1">
                    <label htmlFor={`threshold-${field.type}`} className="text-sm">
                      {field.label} ({field.unit})
                    </label>
                    <Input
                      id={`threshold-${field.type}`}
                      name={`threshold-${field.type}`}
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      className="w-28"
                      defaultValue={thresholdForInput(ruleFor(field.type)?.threshold)}
                      placeholder={`Padrão: ${ALERT_DEFAULT_THRESHOLDS[field.type]}`}
                      aria-describedby={`hint-${field.type}`}
                      aria-invalid={thresholdErrors[field.type] ? "true" : undefined}
                      onChange={() => clearThresholdError(field.type)}
                    />
                    <span id={`hint-${field.type}`} className="hint">
                      Padrão: {ALERT_DEFAULT_THRESHOLDS[field.type]} {field.unit}. Deixe em branco
                      para usar o padrão.
                    </span>
                    {thresholdErrors[field.type] ? (
                      <p role="alert" className="text-sm">
                        Informe um número maior que zero ou deixe em branco.
                      </p>
                    ) : null}
                  </div>
                </fieldset>
              ))}

              <div className="grid gap-2">
                <div>
                  <Button type="submit" disabled={saveState === "saving"}>
                    {saveState === "saving" ? "Salvando…" : "Salvar alertas"}
                  </Button>
                </div>
                {saveState === "saved" ? (
                  <p role="status" className="text-sm">
                    Alertas salvos.
                  </p>
                ) : saveState === "error" ? (
                  <p role="alert" className="text-sm">
                    Não foi possível salvar os alertas. Tente novamente.
                  </p>
                ) : null}
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      <Card className="border-destructive/50">
        <CardHeader className="pb-2">
          <CardTitle id="excluir-title" className="text-sm font-medium text-destructive">
            Excluir conta
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            aria-labelledby="excluir-title"
            className="grid gap-4 text-sm"
            onSubmit={(event) => void submitDelete(event)}
          >
            <p className="text-muted-foreground">
              Apaga permanentemente a conta e todos os dados: perfis, contas, ativos, lançamentos,
              categorias, extratos, importações, outros bens, dívidas, alertas e inscrições de
              notificação. Esta ação não pode ser desfeita.
            </p>
            <div className="grid gap-1">
              <label htmlFor="delete-confirm">
                Digite <strong>EXCLUIR</strong> para confirmar
              </label>
              <Input
                id="delete-confirm"
                name="confirm"
                type="text"
                autoComplete="off"
                className="w-40"
                aria-describedby={deleteInvalid ? "delete-hint delete-error" : "delete-hint"}
                aria-invalid={deleteInvalid ? "true" : undefined}
                onChange={() => setDeleteInvalid(false)}
              />
              <span id="delete-hint" className="hint">
                A exclusão é imediata e irreversível.
              </span>
              {deleteInvalid ? (
                <p id="delete-error" role="alert" className="text-sm">
                  Digite EXCLUIR exatamente para confirmar.
                </p>
              ) : null}
            </div>
            <div className="grid gap-2">
              <div>
                <Button
                  type="submit"
                  variant="outline"
                  disabled={deleteState === "working"}
                  className="border-destructive/60 text-destructive hover:bg-destructive/10"
                >
                  {deleteState === "working" ? "Excluindo…" : "Excluir conta"}
                </Button>
              </div>
              {deleteState === "error" ? (
                <p role="alert" className="text-sm">
                  Não foi possível excluir a conta. Tente novamente.
                </p>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
