import { useEffect, useState } from "react"
import type { Session } from "@supabase/supabase-js"
import { AuthScreen } from "@/AuthScreen"
import { AssistentePage } from "@/AssistentePage"
import { AjustesPage } from "@/AjustesPage"
import { CarteiraDetailPage } from "@/CarteiraDetailPage"
import { CarteiraPage } from "@/CarteiraPage"
import { ContaDetailPage, ContasPage } from "@/ContasPage"
import { DashboardPage } from "@/DashboardPage"
import { ImportarPage } from "@/ImportarPage"
import { OperacoesPage } from "@/OperacoesPage"
import { PatrimonioPage } from "@/PatrimonioPage"
import { Button } from "@/components/ui/button"
import { supabase } from "@/lib/supabase"
import { syncPushOnOpen } from "@/lib/push-subscribe"
import { onPushSubscriptionChange } from "@/push-register"
import { installUserInvalid } from "@/user-invalid"

export function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    installUserInvalid()
    if (!supabase) {
      setReady(true)
      return
    }
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!ready) return
    const path = window.location.pathname
    if (session && path === "/entrar") window.location.replace("/")
    if (session && (path === "/contas" || path.startsWith("/contas/") || path === "/patrimonio")) window.location.replace("/")
    if (!session && path !== "/entrar") window.location.replace("/entrar")
  }, [ready, session])

  useEffect(() => {
    if (!session || !supabase) return
    const client = supabase
    const userId = session.user.id
    void syncPushOnOpen(client, userId).catch(() => {})
    return onPushSubscriptionChange(() => {
      void syncPushOnOpen(client, userId).catch(() => {})
    })
  }, [session])

  if (!supabase) {
    return (
      <main className="mx-auto max-w-md p-6">
        <h1 className="text-2xl font-semibold">WealthTrack</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.
        </p>
      </main>
    )
  }

  if (!ready) return <main className="p-6 text-sm">Carregando…</main>
  if (!session) return <AuthScreen />

  // Hidden per investments-first: redirect runs in the effect above; render
  // nothing meanwhile so the page never flashes.
  const currentPath = window.location.pathname
  if (currentPath === "/contas" || currentPath.startsWith("/contas/") || currentPath === "/patrimonio") {
    return null
  }

  const navLink = (href: string, label: string) => (
    <a
      href={href}
      className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      {label}
    </a>
  )

  return (
    <>
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 p-4 pb-0">
        <a href="/" className="text-lg font-semibold">
          WealthTrack
        </a>
        <nav aria-label="Principal" className="flex items-center gap-4">
          {navLink("/", "Início")}
          {navLink("/carteira", "Carteira")}
          {navLink("/operacoes", "Operações")}
          {navLink("/assistente", "Assistente")}
          {navLink("/importar", "Importar")}
          {navLink("/ajustes", "Ajustes")}
          <span className="hidden text-sm text-muted-foreground sm:inline">{session.user.email}</span>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void supabase?.auth.signOut()
            }}
          >
            Sair
          </Button>
        </nav>
      </header>
      {window.location.pathname === "/operacoes" ? (
        <OperacoesPage userId={session.user.id} />
      ) : window.location.pathname === "/importar" ? (
        <ImportarPage userId={session.user.id} />
      ) : window.location.pathname === "/contas" ? (
        <ContasPage />
      ) : window.location.pathname.startsWith("/contas/") ? (
        <ContaDetailPage accountId={window.location.pathname.slice("/contas/".length)} />
      ) : window.location.pathname === "/patrimonio" ? (
        <PatrimonioPage />
      ) : window.location.pathname === "/assistente" ? (
        <AssistentePage />
      ) : window.location.pathname === "/ajustes" ? (
        <AjustesPage userId={session.user.id} />
      ) : window.location.pathname === "/carteira" ? (
        <CarteiraPage userId={session.user.id} />
      ) : window.location.pathname.startsWith("/carteira/") ? (
        <CarteiraDetailPage assetId={window.location.pathname.slice("/carteira/".length)} />
      ) : (
        <DashboardPage userId={session.user.id} />
      )}
    </>
  )
}
