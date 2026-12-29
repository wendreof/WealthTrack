import { readdirSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { DELETE_CONFIRM_TOKEN, isDeleteConfirmed } from "./delete-account"

const migrationsDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../supabase/migrations",
)
const migrationSources = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => ({ name, sql: readFileSync(resolve(migrationsDir, name), "utf8") }))

describe("isDeleteConfirmed", () => {
  it("accepts the exact token", () => {
    expect(isDeleteConfirmed(DELETE_CONFIRM_TOKEN)).toBe(true)
  })

  it("accepts the token with different case and padding", () => {
    expect(isDeleteConfirmed("  excluir ")).toBe(true)
    expect(isDeleteConfirmed("Excluir")).toBe(true)
  })

  it("rejects anything else", () => {
    expect(isDeleteConfirmed("")).toBe(false)
    expect(isDeleteConfirmed("   ")).toBe(false)
    expect(isDeleteConfirmed("excluir conta")).toBe(false)
    expect(isDeleteConfirmed("EXCLUIR!")).toBe(false)
    expect(isDeleteConfirmed("apagar")).toBe(false)
  })
})

describe("migration cascade completeness", () => {
  it("finds migrations", () => {
    expect(migrationSources.length).toBeGreaterThan(0)
  })

  it("every personal user_id column references auth.users with on delete cascade", () => {
    const userIdLines: string[] = []
    for (const { name, sql } of migrationSources) {
      for (const line of sql.split(/\r?\n/)) {
        if (/^\s*user_id uuid/.test(line)) userIdLines.push(`${name}: ${line.trim()}`)
      }
    }
    expect(userIdLines.length).toBeGreaterThanOrEqual(11)
    for (const line of userIdLines) {
      expect(line, line).toContain("references auth.users")
      expect(line, line).toContain("on delete cascade")
    }
  })

  it("no foreign key between public tables can block the cascade", () => {
    for (const { name, sql } of migrationSources) {
      for (const line of sql.split(/\r?\n/)) {
        if (!line.includes("references public.")) continue
        expect(`${name}: ${line.trim()}`, line).toMatch(/on delete (cascade|set null)/)
      }
    }
  })

  it("defines delete_account as a granted security definer over auth.users", () => {
    const all = migrationSources.map((m) => m.sql).join("\n")
    expect(all).toContain("function public.delete_account()")
    expect(all).toContain("security definer")
    expect(all).toContain("delete from auth.users where id = auth.uid()")
    expect(all).toContain("revoke all on function public.delete_account() from public, anon")
    expect(all).toContain("grant execute on function public.delete_account() to authenticated")
  })
})
