export const OLLAMA_URL = "http://localhost:11434/api/chat"
export const OLLAMA_MODEL = "llama3.2"
export const OLLAMA_TIMEOUT_MS = 30_000
export const OLLAMA_STORAGE_KEY = "wealthtrack:ollama"
export const OLLAMA_CORS_HINT =
  "Para ativar, instale o Ollama (ollama.com) e inicie com OLLAMA_ORIGINS=https://wealthtrack-5i6.pages.dev — por padrão ele só aceita requisições locais. O modelo roda na sua máquina; nada é enviado para servidores externos."
export const OLLAMA_PROVENANCE_LABEL =
  "Texto gerado pelo modelo local (Ollama) — confira os números."
export const OLLAMA_PENDING_NOTICE = "Gerando resposta com o modelo local…"

export type OllamaFailure = "timeout" | "unreachable" | "http" | "aborted"

export interface ChatMessage {
  role: "system" | "user"
  content: string
}

export interface ChatRequest {
  model: string
  stream: true
  messages: ChatMessage[]
}

const SYSTEM_PROMPT = [
  "Você é o assistente financeiro do WealthTrack.",
  "Responda sempre em pt-BR, usando APENAS o fato calculado fornecido pelo usuário.",
  "Mantenha exatamente todos os números do fato, sem inventar valores novos.",
  "Seja direto e curto.",
].join(" ")

export function buildChatRequest(question: string, facts: string): ChatRequest {
  return {
    model: OLLAMA_MODEL,
    stream: true,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: `Pergunta: ${question}\n\nFato calculado:\n${facts}` },
    ],
  }
}

export interface NdjsonState {
  buffer: string
  text: string
  done: boolean
}

export const initialNdjsonState: NdjsonState = { buffer: "", text: "", done: false }

export function reduceNdjsonLine(state: NdjsonState, line: string): NdjsonState {
  const trimmed = line.trim()
  if (!trimmed) return state
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return state
  }
  if (typeof parsed !== "object" || parsed === null) return state
  const obj = parsed as { message?: { content?: unknown }; done?: unknown }
  let text = state.text
  const message = obj.message
  if (message !== null && typeof message === "object" && typeof message.content === "string") {
    text += message.content
  }
  return { buffer: state.buffer, text, done: state.done || obj.done === true }
}

export function reduceNdjson(state: NdjsonState, chunk: string): NdjsonState {
  const buffer = state.buffer + chunk
  const parts = buffer.split("\n")
  const rest = parts.pop() ?? ""
  let next: NdjsonState = { ...state, buffer: rest }
  for (const line of parts) next = reduceNdjsonLine(next, line)
  return next
}

export type OllamaResult = { ok: true; text: string } | { ok: false; reason: OllamaFailure }

export async function askOllama(
  question: string,
  facts: string,
  external?: AbortSignal,
): Promise<OllamaResult> {
  if (external?.aborted) return { ok: false, reason: "aborted" }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort("timeout"), OLLAMA_TIMEOUT_MS)
  const onExternalAbort = () => controller.abort("external")
  external?.addEventListener("abort", onExternalAbort)
  const failure = (): OllamaFailure => {
    if (external?.aborted) return "aborted"
    if (controller.signal.aborted && controller.signal.reason === "timeout") return "timeout"
    return "unreachable"
  }
  try {
    const res = await fetch(OLLAMA_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildChatRequest(question, facts)),
      signal: controller.signal,
    })
    if (external?.aborted) return { ok: false, reason: "aborted" }
    if (!res.ok || !res.body) return { ok: false, reason: "http" }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let state = initialNdjsonState
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        state = reduceNdjson(state, decoder.decode(value, { stream: true }))
        if (state.done) {
          await reader.cancel().catch(() => undefined)
          break
        }
      }
      state = reduceNdjson(state, "\n")
    } finally {
      reader.releaseLock()
    }
    if (external?.aborted) return { ok: false, reason: "aborted" }
    if (controller.signal.aborted && controller.signal.reason === "timeout") {
      return { ok: false, reason: "timeout" }
    }
    if (!state.done) return { ok: false, reason: "unreachable" }
    return { ok: true, text: state.text }
  } catch {
    return { ok: false, reason: failure() }
  } finally {
    clearTimeout(timer)
    external?.removeEventListener("abort", onExternalAbort)
  }
}

export function ollamaFailureMessage(reason: OllamaFailure): string {
  switch (reason) {
    case "timeout":
      return "O modelo local demorou demais para responder. Tente de novo."
    case "unreachable":
      return `Não foi possível falar com o Ollama. Verifique se ele está rodando e se foi iniciado com OLLAMA_ORIGINS=https://wealthtrack-5i6.pages.dev.`
    case "http":
      return `O Ollama recusou a requisição. Confira se o modelo ${OLLAMA_MODEL} está instalado (ollama pull ${OLLAMA_MODEL}).`
    case "aborted":
      return ""
  }
}

export interface ModelSlot {
  text?: string
  error?: string
  pending?: boolean
}

export type PanelSource = "computed" | "pending" | "model" | "error"

export function resolvePanel(
  enabled: boolean,
  computedMissing: boolean,
  model: ModelSlot | undefined,
): { source: PanelSource; notice: string } {
  if (!enabled || computedMissing) return { source: "computed", notice: "" }
  if (model?.text) return { source: "model", notice: OLLAMA_PROVENANCE_LABEL }
  if (model?.pending) return { source: "pending", notice: OLLAMA_PENDING_NOTICE }
  if (model?.error) return { source: "error", notice: model.error }
  return { source: "computed", notice: "" }
}
