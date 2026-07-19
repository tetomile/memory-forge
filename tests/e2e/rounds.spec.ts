import { expect, test } from "@playwright/test";

test("public Rounds fallback completes from free response to approved FSRS schedule", async ({ page }) => {
  await page.goto("/rounds");
  await expect(page.locator('[lang="en"]')).toBeVisible();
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
  await expect(page.getByText("“Every mistake becomes future practice.”")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

async function answerWithDemo(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Load demo response" }).click();
  await expect(page.getByLabel("Your clinical reasoning")).not.toHaveValue("");
  await page.getByRole("button", { name: "Commit response" }).click();
  await expect(page.getByText(/Structured evaluation|Verified deterministic fallback/).first()).toBeVisible();
}
