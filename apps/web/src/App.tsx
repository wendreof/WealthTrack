import { useEffect, useState } from "react"
import type { Session } from "@supabase/supabase-js"
import { AuthScreen } from "@/AuthScreen"
import { Button } from "@/components/ui/button"
import { supabase } from "@/lib/supabase"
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
    if (!session && path !== "/entrar") window.location.replace("/entrar")
  }, [ready, session])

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

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">WealthTrack</h1>
      <p className="text-sm text-muted-foreground">{session.user.email}</p>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          void supabase?.auth.signOut()
        }}
      >
        Sair
      </Button>
    </main>
  )
}
