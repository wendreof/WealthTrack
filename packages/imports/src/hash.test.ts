import { describe, expect, it } from "vitest"
import { decodeStatement } from "./decode"
import { contentImportHash, fitidImportHash, sha256Hex } from "./hash"

describe("decodeStatement", () => {
  it("decodes UTF-8", () => {
    const { text, encoding } = decodeStatement(new TextEncoder().encode("olá, mundo"))
    expect(encoding).toBe("utf-8")
    expect(text).toBe("olá, mundo")
  })

  it("strips a UTF-8 BOM", () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("abc")])
    const { text, encoding } = decodeStatement(bytes)
    expect(encoding).toBe("utf-8")
    expect(text).toBe("abc")
  })

  it("falls back to Windows-1252 for Latin-1 bytes", () => {
    // "CAFÉ" in windows-1252: É = 0xC9 (invalid as UTF-8 lead sequence here).
    const bytes = new Uint8Array([0x43, 0x41, 0x46, 0xc9])
    const { text, encoding } = decodeStatement(bytes)
    expect(encoding).toBe("windows-1252")
    expect(text).toBe("CAFÉ")
  })

  it("handles empty input", () => {
    const { text, encoding } = decodeStatement(new Uint8Array())
    expect(encoding).toBe("utf-8")
    expect(text).toBe("")
  })
})

describe("sha256Hex", () => {
  it("matches the known SHA-256 vector for 'abc'", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    )
  })
})

describe("import hashes", () => {
  it("fitid hash is deterministic and account-scoped", async () => {
    const a1 = await fitidImportHash("acct-1", "fit-9")
    const a2 = await fitidImportHash("acct-1", "fit-9")
    const b = await fitidImportHash("acct-2", "fit-9")
    expect(a1).toBe(a2)
    expect(a1).not.toBe(b)
    expect(a1).toMatch(/^[0-9a-f]{64}$/)
  })

  it("content hash is account-scoped, normalizes amounts and keys on all fields", async () => {
    const base = { postedDate: "2026-11-15", amount: "10", description: "X" }
    const same = await contentImportHash("acct-1", { ...base, amount: "10.0" })
    expect(await contentImportHash("acct-1", base)).toBe(same)
    expect(await contentImportHash("acct-2", base)).not.toBe(same)
    expect(await contentImportHash("acct-1", { ...base, postedDate: "2026-11-16" })).not.toBe(same)
    expect(await contentImportHash("acct-1", { ...base, description: "Y" })).not.toBe(same)
  })

  it("sha256Hex accepts raw bytes (file hashing)", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    )
  })
})
