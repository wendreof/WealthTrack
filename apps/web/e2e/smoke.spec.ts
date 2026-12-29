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

  test("assistant redirects to login", async ({ page }) => {
    await page.goto("/assistente")
    await expect(page).toHaveURL(/\/entrar$/)
  })

  test("settings redirects to login", async ({ page }) => {
    await page.goto("/ajustes")
    await expect(page).toHaveURL(/\/entrar$/)
  })

  test("asset detail redirects to login", async ({ page }) => {
    await page.goto("/carteira/00000000-0000-0000-0000-000000000000")
    await expect(page).toHaveURL(/\/entrar$/)
  })
})

// Authenticated flow runs only when test credentials are provided
// (locally via env, in CI via repository secrets). The publishable key
// is public; credentials never live in the repo.
const email = process.env.E2E_USER_EMAIL
const password = process.env.E2E_USER_PASSWORD

test.describe("authenticated", () => {
  test.skip(!email || !password, "E2E_USER_EMAIL/E2E_USER_PASSWORD not set")

  test("signs in, creates asset and buy, sees the position", async ({ page }, testInfo) => {
    const ticker = `E2E${Date.now().toString().slice(-6)}`
    let createdAssetId = ""

    try {
      await page.goto("/entrar")
      await page.getByLabel(/e-mail/i).first().fill(email!)
      await page.getByLabel(/senha/i).first().fill(password!)
      await page.getByRole("button", { name: "Entrar", exact: true }).click()

      await expect(page.getByRole("link", { name: "Carteira" })).toBeVisible()
      await expect(page.getByRole("link", { name: "Operações" })).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath("01-signed-in.png") })

      // Create an asset on /carteira.
      await page.goto("/carteira")
      const assetForm = page.locator('form[aria-labelledby="novo-ativo-title"]')
      await assetForm.locator("#ticker").fill(ticker)
      await assetForm.locator("#name").fill(`E2E test ${ticker}`)
      await assetForm.getByRole("button", { name: "Cadastrar ativo" }).click()
      await expect(page.getByRole("link", { name: ticker })).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath("02-asset-created.png") })

      const href = await page.getByRole("link", { name: ticker }).getAttribute("href")
      createdAssetId = href?.replace("/carteira/", "") ?? ""
      expect(createdAssetId).toBeTruthy()

      // Record a buy on /operacoes.
      await page.goto("/operacoes")
      const entryForm = page.locator('form[aria-labelledby="novo-title"]')
      await expect(entryForm.locator("#assetId option", { hasText: ticker })).toBeAttached()
      await entryForm.locator("#assetId").selectOption(createdAssetId)
      await entryForm.locator("#occurredOn").fill(new Date().toISOString().slice(0, 10))
      await entryForm.locator("#quantity").fill("10")
      await entryForm.locator("#unitPrice").fill("25.50")
      await entryForm.getByRole("button", { name: "Salvar operação" }).click()
      await expect(page.locator("table tbody tr", { hasText: ticker })).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath("03-buy-recorded.png") })

      // Portfolio shows the position; detail shows the same numbers.
      await page.goto("/carteira")
      const row = page.locator("tr", { hasText: ticker })
      await expect(row).toBeVisible()
      await expect(row).toContainText("R$ 25,50")
      await page.getByRole("link", { name: ticker }).click()
      await expect(page.getByText("Posição")).toBeVisible()
      await expect(page.locator("text=R$ 25,50")).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath("04-asset-detail.png") })

      // Dashboard aggregates the position.
      await page.goto("/")
      await expect(page.getByText("Patrimônio", { exact: true })).toBeVisible()
      await expect(page.getByText("Composição por classe")).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath("05-dashboard.png") })
    } finally {
      // Best-effort cleanup: delete the created asset (cascades its entries).
      if (createdAssetId) {
        page.on("dialog", (dialog) => void dialog.accept())
        await page.goto(`/carteira/${createdAssetId}`).catch(() => {})
        await page
          .getByRole("button", { name: "Excluir ativo" })
          .click({ timeout: 5_000 })
          .catch(() => {})
      }
    }
  })
})
