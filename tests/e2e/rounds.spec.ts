import { expect, test } from "@playwright/test";

test("public Rounds fallback completes from free response to approved FSRS schedule", async ({ page }) => {
  await page.goto("/rounds");
  await expect(page.getByRole("heading", { name: /Every mistake becomes/ })).toBeVisible();
  await expect(page.getByText("Verified deterministic fixture · no API call")).toBeVisible();
  // The first dev-server render can finish before Vinext attaches the client
  // boundary. Model a real user pause so the click exercises hydrated UI.
  await page.waitForTimeout(750);
  await page.getByRole("button", { name: "Start a Round" }).click();
  await expect(page.getByLabel("Your clinical reasoning")).toBeVisible();

  await answer(page, "ACS is possible. I would obtain an ECG first.");
  await expect(page.getByText("Missed", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: /Continue · Safety pause/ }).click();
  await expect(page.getByRole("heading", { name: "Safety pause" })).toBeVisible();

  await answer(page, "Reconsider aortic dissection and order CT angiography before committing to ACS therapy.");
  await page.getByRole("button", { name: /Continue · Discriminate the emergencies/ }).click();

  await answer(page, "Order CTA of the aorta and continue serial troponin assessment.");
  await page.getByRole("button", { name: /Continue · Act on the anatomy/ }).click();

  await answer(page, "This is Stanford type A dissection. Start IV beta blockade for anti-impulse therapy and call the aortic surgical team immediately.");
  await page.getByRole("button", { name: /Continue · Handoff under pressure/ }).click();

  await answer(page, "Type A aortic dissection: continue anti-impulse beta blockade and proceed with the aortic surgical team for emergency repair.");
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

async function answer(page: import("@playwright/test").Page, value: string) {
  await page.getByLabel("Your clinical reasoning").fill(value);
  await page.getByRole("button", { name: "Commit response" }).click();
  await expect(page.getByText(/Structured evaluation|Verified deterministic fallback/).first()).toBeVisible();
}
