import Decimal from "decimal.js"

/**
 * Parse a pt-BR or en-US money string into a normalized signed decimal
 * string. Returns null for empty/placeholder/unparseable input.
 *
 * Heuristics (documented, shown in the import preview by the UI):
 * - both separators present → the last one is the decimal separator
 *   (`1.234,56` = 1234.56, `1,234.56` = 1234.56);
 * - only `,` → thousands grouping when it matches `1,234[,567…]`, else decimal;
 * - only `.` → thousands grouping when it matches `1.234[.567…]`, else decimal;
 * - `(…)` or trailing `-` means negative; `R$` and spaces are stripped.
 */
export function parseAmount(raw: string): string | null {
  let s = raw.trim()
  if (!s || s === "-" || s === "\u2013" || s === "\u2014") return null

  let negative = false
  if (/^\(.*\)$/.test(s)) {
    negative = true
    s = s.slice(1, -1).trim()
  }
  s = s.replace(/R\$\s?/gi, "").replace(/\u00a0/g, " ").trim()
  if (s.endsWith("-")) {
    negative = true
    s = s.slice(0, -1).trim()
  } else if (s.endsWith("+")) {
    s = s.slice(0, -1).trim()
  }
  if (s.startsWith("-")) {
    negative = true
    s = s.slice(1).trim()
  } else if (s.startsWith("+")) {
    s = s.slice(1).trim()
  }

  s = s.replace(/\s/g, "")
  if (!s || !/\d/.test(s) || /[^\d.,]/.test(s)) return null

  const lastComma = s.lastIndexOf(",")
  const lastDot = s.lastIndexOf(".")
  let decimalSep: "," | "." | null = null
  if (lastComma >= 0 && lastDot >= 0) {
    decimalSep = lastComma > lastDot ? "," : "."
  } else if (lastComma >= 0) {
    decimalSep = /^\d{1,3}(,\d{3})+$/.test(s) ? null : ","
  } else if (lastDot >= 0) {
    decimalSep = /^\d{1,3}(\.\d{3})+$/.test(s) ? null : "."
  }

  let normalized = s
  if (decimalSep) {
    const thousandSep = decimalSep === "," ? "." : ","
    normalized = s.split(thousandSep).join("").replace(decimalSep, ".")
  } else {
    normalized = s.replace(/[.,]/g, "")
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null

  let value = new Decimal(normalized)
  if (negative) value = value.negated()
  return value.toString()
}
