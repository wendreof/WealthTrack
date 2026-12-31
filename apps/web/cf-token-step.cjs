const { chromium } = require("@playwright/test");
const fs = require("fs");
const OUT = "C:\\Users\\wendreof\\AppData\\Local\\Temp\\opencode";

(async () => {
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
  const ctx = browser.contexts()[0];
  let page = ctx.pages().find((p) => p.url().includes("cloudflare.com"));
  if (!page) page = await ctx.newPage();
  await page.goto("https://dash.cloudflare.com/profile/api-tokens", { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(4000);
  console.log("URL:", page.url());
  console.log("TITLE:", await page.title());
  const shot = `${OUT}\\cf-step1.png`;
  await page.screenshot({ path: shot, fullPage: false });
  console.log("SHOT:", shot);
  const body = await page.locator("body").innerText().catch(() => "");
  console.log("BODY_SNIPPET:", body.slice(0, 1200).replace(/\n{2,}/g, "\n"));
})().catch((e) => { console.error("ERR:", e.message); process.exit(1); });
