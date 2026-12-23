export type StatementEncoding = "utf-8" | "windows-1252"

/**
 * Decode statement bytes: UTF-8 with BOM, strict UTF-8, then Windows-1252
 * fallback (common for Brazilian bank exports). Never throws.
 */
export function decodeStatement(bytes: Uint8Array): {
  text: string
  encoding: StatementEncoding
} {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "utf-8" }
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8" }
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes), encoding: "windows-1252" }
  }
}
