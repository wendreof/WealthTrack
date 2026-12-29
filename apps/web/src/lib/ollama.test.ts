import { afterEach, describe, expect, it, vi } from "vitest"
import {
  askOllama,
  buildChatRequest,
  initialNdjsonState,
  OLLAMA_MODEL,
  OLLAMA_TIMEOUT_MS,
  ollamaFailureMessage,
  reduceNdjson,
  reduceNdjsonLine,
  resolvePanel,
} from "./ollama"

describe("buildChatRequest", () => {
  it("builds a streaming chat request with system and user messages", () => {
    const request = buildChatRequest("Quanto rendi em 2026?", "Você teve R$ 1.200,00 de rendimento.")
    expect(request.model).toBe(OLLAMA_MODEL)
    expect(request.stream).toBe(true)
    expect(request.messages).toHaveLength(2)
    expect(request.messages[0].role).toBe("system")
    expect(request.messages[0].content).toContain("pt-BR")
    expect(request.messages[1].role).toBe("user")
    expect(request.messages[1].content).toContain("Quanto rendi em 2026?")
    expect(request.messages[1].content).toContain("R$ 1.200,00 de rendimento.")
  })
})

describe("reduceNdjson", () => {
  it("accumulates streamed content across chunk boundaries", () => {
    const first = reduceNdjson(initialNdjsonState, '{"message":{"role":"assistant","content":"Olá, "')
    expect(first.text).toBe("")
    expect(first.done).toBe(false)
    const second = reduceNdjson(first, '},"done":false}\n')
    expect(second.text).toBe("Olá, ")
    const third = reduceNdjson(second, '{"message":{"role":"assistant","content":"mundo"},"done":true}\n')
    expect(third.text).toBe("Olá, mundo")
    expect(third.done).toBe(true)
  })

  it("ignores malformed lines and keeps parsing", () => {
    let state = reduceNdjson(initialNdjsonState, "not json\n")
    state = reduceNdjson(state, '{"message":{"content":"ok"},"done":true}\n')
    expect(state.text).toBe("ok")
    expect(state.done).toBe(true)
  })

  it("handles CRLF line endings and empty lines", () => {
    let state = reduceNdjson(initialNdjsonState, "\r\n")
    state = reduceNdjson(state, '{"message":{"content":"a"},"done":false}\r\n\r\n')
    expect(state.text).toBe("a")
    expect(state.done).toBe(false)
  })

  it("keeps an unterminated line in the buffer", () => {
    const state = reduceNdjson(initialNdjsonState, '{"message":{"content":"x"}')
    expect(state.buffer).toBe('{"message":{"content":"x"}')
    expect(state.text).toBe("")
  })

  it("reduceNdjsonLine parses a single line", () => {
    const state = reduceNdjsonLine(initialNdjsonState, '{"message":{"content":"y"},"done":true}')
    expect(state.text).toBe("y")
    expect(state.done).toBe(true)
  })
})

describe("askOllama", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("streams a successful answer", async () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"message":{"role":"assistant","content":"Olá, "'))
        controller.enqueue(encoder.encode('},"done":false}\n'))
        controller.enqueue(
          encoder.encode('{"message":{"role":"assistant","content":"mundo"},"done":true}\n'),
        )
        controller.close()
      },
    })
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(stream, { status: 200 })),
    )
    const result = await askOllama("Pergunta?", "Fato.")
    expect(result).toEqual({ ok: true, text: "Olá, mundo" })
  })

  it("returns http when the response is not ok", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("not found", { status: 404 })),
    )
    const result = await askOllama("Pergunta?", "Fato.")
    expect(result).toEqual({ ok: false, reason: "http" })
  })

  it("returns unreachable when fetch rejects", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch")
      }),
    )
    const result = await askOllama("Pergunta?", "Fato.")
    expect(result).toEqual({ ok: false, reason: "unreachable" })
  })

  it("returns unreachable when the stream ends without done", async () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"message":{"content":"parcial"},"done":false}\n'))
        controller.close()
      },
    })
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(stream, { status: 200 })),
    )
    const result = await askOllama("Pergunta?", "Fato.")
    expect(result).toEqual({ ok: false, reason: "unreachable" })
  })

  it("returns aborted without calling fetch when the signal is already aborted", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const controller = new AbortController()
    controller.abort()
    const result = await askOllama("Pergunta?", "Fato.", controller.signal)
    expect(result).toEqual({ ok: false, reason: "aborted" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("returns aborted when the signal aborts mid-flight", async () => {
    const controller = new AbortController()
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(new DOMException("The operation was aborted.", "AbortError")),
            )
          }),
      ),
    )
    const promise = askOllama("Pergunta?", "Fato.", controller.signal)
    controller.abort()
    const result = await promise
    expect(result).toEqual({ ok: false, reason: "aborted" })
  })

  it("returns timeout when the model exceeds the time limit", async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(new DOMException("The operation was aborted.", "AbortError")),
            )
          }),
      ),
    )
    const promise = askOllama("Pergunta?", "Fato.")
    await vi.advanceTimersByTimeAsync(OLLAMA_TIMEOUT_MS + 1)
    const result = await promise
    expect(result).toEqual({ ok: false, reason: "timeout" })
  })
})

describe("ollamaFailureMessage", () => {
  it("returns pt-BR messages for each failure", () => {
    expect(ollamaFailureMessage("timeout")).toContain("demorou demais")
    expect(ollamaFailureMessage("unreachable")).toContain("OLLAMA_ORIGINS")
    expect(ollamaFailureMessage("http")).toContain(OLLAMA_MODEL)
    expect(ollamaFailureMessage("aborted")).toBe("")
  })
})

describe("resolvePanel", () => {
  it("stays on the computed answer when the toggle is off", () => {
    expect(resolvePanel(false, false, { text: "modelo" })).toEqual({
      source: "computed",
      notice: "",
    })
  })

  it("stays on the computed answer when facts are missing", () => {
    expect(resolvePanel(true, true, { pending: true })).toEqual({
      source: "computed",
      notice: "",
    })
  })

  it("prefers the model text with its provenance label", () => {
    const panel = resolvePanel(true, false, { text: "resposta do modelo" })
    expect(panel.source).toBe("model")
    expect(panel.notice).toContain("modelo local")
  })

  it("shows the pending notice while generating", () => {
    const panel = resolvePanel(true, false, { pending: true })
    expect(panel.source).toBe("pending")
    expect(panel.notice).toContain("Gerando")
  })

  it("falls back to the computed answer with the error notice", () => {
    const panel = resolvePanel(true, false, { error: "Não foi possível falar com o Ollama." })
    expect(panel.source).toBe("error")
    expect(panel.notice).toBe("Não foi possível falar com o Ollama.")
  })

  it("uses the computed answer before any model slot exists", () => {
    expect(resolvePanel(true, false, undefined)).toEqual({
      source: "computed",
      notice: "",
    })
  })
})
