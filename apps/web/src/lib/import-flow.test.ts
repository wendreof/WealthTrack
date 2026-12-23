import { describe, expect, it } from "vitest"
import {
  checkFileSize,
  ledgerBalanceWarning,
  MAX_FILE_BYTES,
  parseStatement,
  planImport,
  ptBrError,
} from "./import-flow"

const OFX = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
<OFX>
<STMTRS>
<CURDEF>BRL
<BANKACCTFROM><ACCTID>1<ACCTTYPE>CHECKING
<BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261115120000<TRNAMT>-42.50<FITID>f1<NAME>SHOP
</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261120000000<TRNAMT>1500.00<FITID>f2<NAME>SALARIO
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>1457.50<DTASOF>20261201120000
</LEDGERBAL>
</STMTRS>
</OFX>`

const CSV = "Data;Histórico;Valor\n15/11/2026;Supermercado;-123,45\n20/11/2026;Salário;5.000,00\n"

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

describe("checkFileSize", () => {
  it("accepts files up to the cap and rejects larger ones", () => {
    expect(checkFileSize(MAX_FILE_BYTES)).toBeNull()
    expect(checkFileSize(MAX_FILE_BYTES + 1)).toBe("Arquivo muito grande. O limite é de 5 MB.")
  })
})

describe("parseStatement", () => {
  it("dispatches .ofx files to the OFX parser", () => {
    const parsed = parseStatement("extrato.ofx", bytes(OFX))
    expect(parsed.format).toBe("ofx")
    expect(parsed.transactions).toHaveLength(2)
    expect(parsed.separator).toBeNull()
    expect(parsed.ledgerBalance).toBe("1457.5")
    expect(parsed.ledgerAsOf).toBe("2026-12-01")
    expect(parsed.encoding).toBe("utf-8")
  })

  it("dispatches .qfx files to the OFX parser", () => {
    expect(parseStatement("extrato.qfx", bytes(OFX)).format).toBe("ofx")
  })

  it("dispatches .csv files to the CSV parser with separator metadata", () => {
    const parsed = parseStatement("extrato.csv", bytes(CSV))
    expect(parsed.format).toBe("csv")
    expect(parsed.separator).toBe(";")
    expect(parsed.transactions).toHaveLength(2)
    expect(parsed.ledgerBalance).toBeNull()
  })

  it("sniffs OFX content when the extension is missing", () => {
    expect(parseStatement("extrato", bytes(OFX)).format).toBe("ofx")
    expect(parseStatement("extrato", bytes(CSV)).format).toBe("csv")
  })
})

describe("planImport", () => {
  it("plans new rows and skips hashes already imported", async () => {
    const parsed = parseStatement("extrato.ofx", bytes(OFX))
    const first = await planImport("acct", [], parsed.transactions)
    expect(first.toInsert).toHaveLength(2)
    expect(first.skipped).toBe(0)

    const hashes = first.toInsert.map((c) => c.importHash)
    const second = await planImport("acct", hashes, parsed.transactions)
    expect(second.toInsert).toHaveLength(0)
    expect(second.skipped).toBe(2)
  })

  it("skips duplicates within the same file", async () => {
    const parsed = parseStatement("extrato.csv", bytes(`${CSV}${CSV.split("\n")[1]}\n`))
    expect(parsed.transactions).toHaveLength(3)
    const plan = await planImport("acct", [], parsed.transactions)
    expect(plan.toInsert).toHaveLength(2)
    expect(plan.skipped).toBe(1)
  })

  it("scopes hashes per account", async () => {
    const parsed = parseStatement("extrato.csv", bytes(CSV))
    const a = await planImport("acct-a", [], parsed.transactions)
    const b = await planImport("acct-b", a.toInsert.map((c) => c.importHash), parsed.transactions)
    expect(b.toInsert).toHaveLength(2)
    expect(b.skipped).toBe(0)
  })
})

describe("ledgerBalanceWarning", () => {
  const candidates = [
    { postedDate: "2026-11-15", amount: "-42.5", description: "SHOP", fitid: "f1", importHash: "h1" },
    { postedDate: "2026-11-20", amount: "1500", description: "SALARIO", fitid: "f2", importHash: "h2" },
  ]

  it("returns null when opening + rows up to as-of match the stated balance", () => {
    expect(
      ledgerBalanceWarning({
        openingBalance: "0",
        existing: [],
        candidates,
        ledgerBalance: "1457.5",
        ledgerAsOf: "2026-12-01",
      }),
    ).toBeNull()
  })

  it("warns on mismatch with pt-BR amounts and date", () => {
    const warning = ledgerBalanceWarning({
      openingBalance: "100",
      existing: [],
      candidates,
      ledgerBalance: "1457.5",
      ledgerAsOf: "2026-12-01",
    })
    expect(warning).toContain("R$ 1.457,50")
    expect(warning).toContain("R$ 1.557,50")
    expect(warning).toContain("01/12/2026")
  })

  it("ignores rows posted after the as-of date", () => {
    expect(
      ledgerBalanceWarning({
        openingBalance: "0",
        existing: [],
        candidates,
        ledgerBalance: "-42.5",
        ledgerAsOf: "2026-11-16",
      }),
    ).toBeNull()
  })

  it("returns null without a usable LEDGERBAL", () => {
    expect(
      ledgerBalanceWarning({
        openingBalance: "0",
        existing: [],
        candidates,
        ledgerBalance: null,
        ledgerAsOf: null,
      }),
    ).toBeNull()
  })
})

describe("ptBrError", () => {
  it("maps parser reasons to pt-BR", () => {
    expect(ptBrError("unparseable date")).toBe("data inválida")
    expect(ptBrError("unparseable TRNAMT")).toBe("valor inválido")
    expect(ptBrError("empty file")).toBe("arquivo vazio")
    expect(ptBrError("something new")).toBe("linha inválida")
  })
})
