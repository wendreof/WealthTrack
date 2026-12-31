/**
 * Browser-side B3 Excel loader (issue #66): SheetJS reads the workbook and
 * yields one cell grid per sheet (header row first) for `parseB3Sheet`.
 * Lazy-imported so SheetJS stays out of the initial bundle.
 */
export async function loadB3Grids(buffer: Uint8Array): Promise<unknown[][][]> {
  const XLSX = await import("xlsx")
  const workbook = XLSX.read(buffer, { type: "array" })
  return workbook.SheetNames.map(
    (name) =>
      XLSX.utils.sheet_to_json(workbook.Sheets[name]!, {
        header: 1,
        raw: false,
        blankrows: false,
      }) as unknown[][],
  )
}
