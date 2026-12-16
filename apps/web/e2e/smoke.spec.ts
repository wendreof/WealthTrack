import { expect, test } from "@playwright/test"

test.describe("unauthenticated access", () => {
  test("home redirects to login", async ({ page }) => {
    await page.goto("/")
    await expect(page).toHaveURL(/\/entrar$/)
    await expect(page.getByRole("heading", { name: "WealthTrack" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: "Criar conta", exact: true })).toBeVisible()
  })

  test("ledger redirects to login", async ({ page }) => {
    await page.goto("/operacoes")
    await expect(page).toHaveURL(/\/entrar$/)
  })

  test("portfolio redirects to login", async ({ page }) => {
    await page.goto("/carteira")
    await expect(page).toHaveURL(/\/entrar$/)
  })

  test("asset detail redirects to login", async ({ page }) => {
    await page.goto("/carteira/00000000-0000-0000-0000-000000000000")
    await expect(page).toHaveURL(/\/entrar$/)
  })
})

// Authenticated flows run only when test credentials are provided
// (locally via env, in CI via repository secrets). The publishable key
// is public; credentials never live in the repo.
const email = process.env.E2E_USER_EMAIL
const password = process.env.E2E_USER_PASSWORD

test.describe("authenticated", () => {
  test.skip(!email || !password, "E2E_USER_EMAIL/E2E_USER_PASSWORD not set")

  test("signs in and sees navigation", async ({ page }) => {
    await page.goto("/entrar")
    await page.getByLabel(/e-mail/i).first().fill(email!)
    await page.getByLabel(/senha/i).first().fill(password!)
    await page.getByRole("button", { name: "Entrar", exact: true }).click()
    await expect(page.getByRole("link", { name: "Carteira" })).toBeVisible()
    await expect(page.getByRole("link", { name: "Operações" })).toBeVisible()
  })
})
