import { describe, expect, it } from "vitest"
import { parseOfx } from "./ofx"

const SGML = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE
<OFX>
<SIGNONMSGSRSV1>
<SONRS>
<STATUS><CODE>0<SEVERITY>INFO
<DTSERVER>20261201120000.000[-03:00]
<LANGUAGE>POR
</SONRS>
</SIGNONMSGSRSV1>
<BANKMSGSRSV1>
<STMTTRNRS>
<TRNUID>1
<STMTRS>
<CURDEF>BRL
<BANKACCTFROM>
<BANKID>001
<ACCTID>12345
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20261101000000
<DTEND>20261201000000
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261115120000.000[-03:00]
<TRNAMT>-42.50
<FITID>20261115-0007
<NAME>EXAMPLE SHOP
<MEMO>card purchase
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261120000000
<TRNAMT>1500.00
<FITID>20261120-0001
<NAME>SALARIO EMPRESA
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>1873.20
<DTASOF>20261201120000.000[-03:00]
</LEDGERBAL>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="220" SECURITY="NONE" OLDFILEUID="NONE" NEWFILEUID="NONE"?>
<OFX>
<CREDITCARDMSGSRSV1>
<CCSTMTTRNRS>
<CCSTMTRS>
<CURDEF>BRL
<CCACCTFROM><ACCTID>9999</CCACCTFROM>
<BANKTRANLIST>
<DTSTART>20261101000000
<DTEND>20261201000000
<STMTTRN>
<TRNTYPE>DEBIT</TRNTYPE>
<DTPOSTED>20261110</DTPOSTED>
<TRNAMT>-89.90</TRNAMT>
<FITID>cc-1</FITID>
<NAME>STREAMING SERVICE</NAME>
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>-250.10</BALAMT>
<DTASOF>20261201000000</DTASOF>
</LEDGERBAL>
</CCSTMTRS>
</CCSTMTTRNRS>
</CREDITCARDMSGSRSV1>
</OFX>`

describe("parseOfx", () => {
  it("parses 1.x SGML with unclosed value tags", () => {
    const result = parseOfx(SGML)
    expect(result.ok).toBe(true)
    expect(result.accountType).toBe("CHECKING")
    expect(result.currency).toBe("BRL")
    expect(result.ledgerBalance).toBe("1873.2")
    expect(result.ledgerAsOf).toBe("2026-12-01")
    expect(result.errors).toEqual([])
    expect(result.transactions).toHaveLength(2)
    expect(result.transactions[0]).toEqual({
      fitid: "20261115-0007",
      postedDate: "2026-11-15",
      amount: "-42.5",
      description: "EXAMPLE SHOP",
      memo: "card purchase",
      trntype: "DEBIT",
    })
    expect(result.transactions[1].postedDate).toBe("2026-11-20")
    expect(result.transactions[1].amount).toBe("1500")
    expect(result.transactions[1].memo).toBeNull()
  })

  it("parses 2.x XML credit-card statements", () => {
    const result = parseOfx(XML)
    expect(result.ok).toBe(true)
    expect(result.accountType).toBe("CREDITCARD")
    expect(result.currency).toBe("BRL")
    expect(result.ledgerBalance).toBe("-250.1")
    expect(result.transactions).toHaveLength(1)
    expect(result.transactions[0].fitid).toBe("cc-1")
    expect(result.transactions[0].amount).toBe("-89.9")
  })

  it("reports malformed rows without discarding valid ones", () => {
    const broken = `<OFX><STMTRS><CURDEF>BRL
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>garbage<TRNAMT>-10.00<FITID>bad
</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261110<TRNAMT>notanumber<FITID>bad2
</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261111<TRNAMT>20.00<FITID>good
</STMTTRN>
</STMTRS></OFX>`
    const result = parseOfx(broken)
    expect(result.ok).toBe(true)
    expect(result.transactions).toHaveLength(1)
    expect(result.transactions[0].fitid).toBe("good")
    expect(result.errors).toEqual([
      { row: 1, reason: "unparseable DTPOSTED" },
      { row: 2, reason: "unparseable TRNAMT" },
    ])
  })

  it("rejects invalid calendar dates", () => {
    const result = parseOfx(
      `<OFX><STMTRS><STMTTRN><DTPOSTED>20261301<TRNAMT>10.00<FITID>x</STMTTRN></STMTRS></OFX>`,
    )
    expect(result.errors).toEqual([{ row: 1, reason: "unparseable DTPOSTED" }])
    expect(result.transactions).toHaveLength(0)
  })

  it("accepts an OFX statement with zero transactions", () => {
    const result = parseOfx(`<OFX><STMTRS><CURDEF>BRL</STMTRS></OFX>`)
    expect(result.ok).toBe(true)
    expect(result.transactions).toEqual([])
    expect(result.currency).toBe("BRL")
  })

  it("rejects non-OFX text", () => {
    expect(parseOfx("Data;Valor\n15/11/2026;10,00").ok).toBe(false)
    expect(parseOfx("<STMTRS></OFX>").ok).toBe(false)
  })

  it("rejects an OFX envelope without a statement", () => {
    const result = parseOfx(`<OFX><SONRS><STATUS><CODE>0</SONRS></OFX>`)
    expect(result.ok).toBe(false)
    expect(result.errors).toEqual([{ row: 0, reason: "not an OFX file" }])
  })
})
