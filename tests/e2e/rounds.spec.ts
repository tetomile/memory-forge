import { expect, test } from "@playwright/test";

test("public Rounds fallback completes from free response to approved FSRS schedule", async ({ page }) => {
  await page.goto("/rounds");
  await expect(page.locator('main[lang="en"]')).toBeVisible();
  await expect(page.getByRole("heading", { name: /Every mistake becomes/ })).toBeVisible();
  await expect(page.getByText("Verified deterministic fixture · no API call")).toBeVisible();
  await expect(page.getByText("For educational demonstration only.")).toBeVisible();
  // The first dev-server render can finish before Vinext attaches the client
  // boundary. Model a real user pause so the click exercises hydrated UI.
  await page.waitForTimeout(750);
  await page.getByRole("button", { name: "Start a Round" }).click();
  await expect(page.getByLabel("Your clinical reasoning")).toBeVisible();

  await answerWithDemo(page);
  await expect(page.getByText("Missing", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: /Continue · Safety pause/ }).click();
  await expect(page.getByRole("heading", { name: "Safety pause" })).toBeVisible();

  await answerWithDemo(page);
  await page.getByRole("button", { name: /Continue · Differentiate the emergencies/ }).click();

  await answerWithDemo(page);
  await page.getByRole("button", { name: /Continue · Act on the anatomy/ }).click();

  await answerWithDemo(page);
  await page.getByRole("button", { name: /Continue · Handoff under pressure/ }).click();

  await answerWithDemo(page);
  await page.getByRole("button", { name: "Complete Round" }).click();

  await expect(page.getByRole("heading", { name: "Approve only what belongs in review." })).toBeVisible();
  await expect(page.getByText("Public demo queue: stored only in this browser session.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).first().click();
  await page.getByRole("button", { name: /Add approved to FSRS/ }).click();
  await expect(page.getByRole("heading", { name: "Scheduled for future review" })).toBeVisible();
  await expect(page.getByText(/FSRS state: learning/).first()).toBeVisible();
  await expect(page.getByText("Every mistake becomes future practice.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("Rounds switches to Japanese without changing the fixed case or fallback path", async ({ page }) => {
  await page.goto("/rounds");
  await page.waitForTimeout(750);
  await page.getByRole("button", { name: "日本語" }).click();
  await expect(page.locator('main[lang="ja"]')).toBeVisible();
  await expect(page.getByRole("heading", { name: /間違いを、/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "日本語" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Free text · English demo")).toHaveCount(0);

  await page.getByRole("button", { name: "Rounds を始める" }).click();
  await expect(page.getByLabel("あなたの臨床推論")).toBeVisible();

  await answerWithJapaneseDemo(page);
  await page.getByRole("button", { name: /続ける · 安全確認/ }).click();
  await answerWithJapaneseDemo(page);
  await page.getByRole("button", { name: /続ける · 緊急疾患を見分ける/ }).click();
  await answerWithJapaneseDemo(page);
  await page.getByRole("button", { name: /続ける · 解剖学的所見に対応する/ }).click();
  await answerWithJapaneseDemo(page);
  await page.getByRole("button", { name: /続ける · 緊急時のハンドオフ/ }).click();
  await answerWithJapaneseDemo(page);
  await page.getByRole("button", { name: "Roundsを完了する" }).click();

  await expect(page.getByRole("heading", { name: "復習に入れる内容だけを承認してください。" })).toBeVisible();
  await page.getByRole("button", { name: "承認" }).first().click();
  await page.getByRole("button", { name: /承認済みをFSRSへ追加/ }).click();
  await expect(page.getByRole("heading", { name: "将来の復習に予定化しました" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

async function answerWithDemo(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Load demo response" }).click();
  await expect(page.getByLabel("Your clinical reasoning")).not.toHaveValue("");
  await page.getByRole("button", { name: "Commit response" }).click();
  await expect(page.getByText(/Structured evaluation|Verified Fallback/).first()).toBeVisible();
}

async function answerWithJapaneseDemo(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "例文を読み込む" }).click();
  await expect(page.getByLabel("あなたの臨床推論")).not.toHaveValue("");
  await page.getByRole("button", { name: "回答を送信" }).click();
  await expect(page.getByText(/構造化評価|検証済みフォールバック/).first()).toBeVisible();
}
