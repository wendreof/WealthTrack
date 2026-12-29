import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { supabase } from "@/lib/supabase"
import {
  currentPushSupport,
  disablePush,
  enablePush,
} from "@/lib/push-subscribe"

type ControlState = "checking" | "unsupported" | "denied" | "off" | "on" | "busy" | "error"

export function NotificationControl({ userId }: { userId: string }) {
  const [state, setState] = useState<ControlState>("checking")

  useEffect(() => {
    let cancelled = false
    void (async () => {
      if (!supabase || !currentPushSupport()) {
        if (!cancelled) setState("unsupported")
        return
      }
      if (Notification.permission === "denied") {
        if (!cancelled) setState("denied")
        return
      }
      if (Notification.permission !== "granted") {
        if (!cancelled) setState("off")
        return
      }
      try {
        const registration = await navigator.serviceWorker.getRegistration()
        const sub = registration ? await registration.pushManager.getSubscription() : null
        if (!cancelled) setState(sub ? "on" : "off")
      } catch {
        if (!cancelled) setState("off")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  async function enable() {
    if (!supabase) return
    setState("busy")
    const result = await enablePush(supabase, userId)
    if (result === "enabled") setState("on")
    else if (result === "denied") setState("denied")
    else if (result === "unsupported") setState("unsupported")
    else setState("error")
  }

  async function disable() {
    if (!supabase) return
    setState("busy")
    try {
      await disablePush(supabase, userId)
      setState("off")
    } catch {
      setState("error")
    }
  }

  if (state === "checking") return null

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">Notificações</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        {state === "unsupported" ? (
          <p className="text-muted-foreground">
            Este navegador não suporta notificações. No iPhone, adicione o app à Tela de Início pelo
            Safari (Compartilhar → Adicionar à Tela de Início) com iOS 16.4 ou mais recente. Os
            alertas continuam disponíveis dentro do aplicativo.
          </p>
        ) : state === "denied" ? (
          <p className="text-muted-foreground">
            Notificações bloqueadas. Libere-as nas configurações do navegador para receber os
            alertas.
          </p>
        ) : (
          <>
            <p className="text-muted-foreground">
              Receba o resumo diário e alertas de patrimônio. Nada é enviado sem você ativar.
            </p>
            {state === "on" ? (
              <div>
                <Button type="button" variant="outline" onClick={() => void disable()}>
                  Desativar notificações
                </Button>
              </div>
            ) : state === "busy" ? (
              <p role="status">Aguarde…</p>
            ) : state === "error" ? (
              <div className="grid gap-2">
                <p role="alert" className="text-sm">
                  Não foi possível ativar as notificações. Tente novamente.
                </p>
                <div>
                  <Button type="button" onClick={() => void enable()}>
                    Ativar notificações
                  </Button>
                </div>
              </div>
            ) : (
              <div>
                <Button type="button" onClick={() => void enable()}>
                  Ativar notificações
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
