import { useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { supabase } from "@/lib/supabase"

const genericError = "Não foi possível concluir. Tente de novo."

function Field({
  id,
  label,
  type,
  autoComplete,
  hint,
  error,
  minLength,
}: {
  id: string
  label: string
  type: string
  autoComplete: string
  hint: string
  error: string
  minLength?: number
}) {
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  return (
    <div className="field">
      <Label htmlFor={id}>
        {label} <span aria-hidden="true">*</span>
      </Label>
      <span id={hintId} className="hint">
        {hint}
      </span>
      <Input
        id={id}
        name={id.includes("password") ? "password" : "email"}
        type={type}
        autoComplete={autoComplete}
        spellCheck={false}
        required
        minLength={minLength}
        enterKeyHint="done"
        aria-invalid="false"
        aria-describedby={hintId}
        data-error={errorId}
      />
      <p id={errorId} className="error-msg">
        <span role="img" aria-label="Erro">
          !
        </span>{" "}
        {error}
      </p>
    </div>
  )
}

export function AuthScreen() {
  const [message, setMessage] = useState("")
  const [pending, setPending] = useState<"in" | "up" | null>(null)
  const [showPassword, setShowPassword] = useState(false)

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const data = new FormData(event.currentTarget)
    setPending("in")
    setMessage("")
    const { error } = await supabase.auth.signInWithPassword({
      email: String(data.get("email")),
      password: String(data.get("password")),
    })
    setPending(null)
    if (error) setMessage(genericError)
  }

  async function signUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const data = new FormData(event.currentTarget)
    setPending("up")
    setMessage("")
    const { error } = await supabase.auth.signUp({
      email: String(data.get("email")),
      password: String(data.get("password")),
      options: { emailRedirectTo: window.location.origin },
    })
    setPending(null)
    setMessage(error ? genericError : "Conta criada. Entre se o e-mail já estiver confirmado.")
  }

  async function resetPassword(form: HTMLFormElement) {
    if (!supabase) return
    const email = new FormData(form).get("email")
    const input = form.elements.namedItem("email")
    if (!(input instanceof HTMLInputElement) || !input.checkValidity()) {
      if (input instanceof HTMLInputElement) input.reportValidity()
      return
    }
    setMessage("")
    const { error } = await supabase.auth.resetPasswordForEmail(String(email), {
      redirectTo: window.location.origin,
    })
    setMessage(error ? genericError : "Se o e-mail existir, enviamos o link para redefinir a senha.")
  }

  const passwordType = showPassword ? "text" : "password"

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 p-4">
      <h1 className="text-2xl font-semibold">WealthTrack</h1>
      <Card>
        <CardHeader>
          <CardTitle id="entrar-title">Entrar</CardTitle>
        </CardHeader>
        <CardContent>
          <form action="/entrar" method="post" onSubmit={signIn} className="grid gap-4" aria-labelledby="entrar-title">
            <Field
              id="email"
              label="E-mail"
              type="email"
              autoComplete="username"
              hint="Formato: voce@exemplo.com"
              error="Digite um e-mail no formato voce@exemplo.com."
            />
            <Field
              id="password"
              label="Senha"
              type={passwordType}
              autoComplete="current-password"
              hint="A senha da sua conta."
              error="Digite a senha."
            />
            <Button type="button" variant="outline" onClick={() => setShowPassword((v) => !v)}>
              {showPassword ? "Ocultar senha" : "Mostrar senha"}
            </Button>
            <Button type="submit" disabled={pending === "in"}>
              {pending === "in" ? "Entrando…" : "Entrar"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={(event) => {
                const form = event.currentTarget.form
                if (form) void resetPassword(form)
              }}
            >
              Esqueci a senha
            </Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle id="criar-title">Criar conta</CardTitle>
        </CardHeader>
        <CardContent>
          <form action="/entrar" method="post" onSubmit={signUp} className="grid gap-4" aria-labelledby="criar-title">
            <Field
              id="signup-email"
              label="E-mail"
              type="email"
              autoComplete="username"
              hint="Formato: voce@exemplo.com"
              error="Digite um e-mail no formato voce@exemplo.com."
            />
            <Field
              id="signup-password"
              label="Senha"
              type={passwordType}
              autoComplete="new-password"
              hint="Pelo menos 6 caracteres."
              error="Digite uma senha com pelo menos 6 caracteres."
              minLength={6}
            />
            <Button type="submit" disabled={pending === "up"}>
              {pending === "up" ? "Criando…" : "Criar conta"}
            </Button>
          </form>
        </CardContent>
      </Card>
      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}
    </main>
  )
}
