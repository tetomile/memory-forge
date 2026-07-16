import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { z } from "zod";

const fixturePath = resolve("test-results", "beta-readiness-fixture.json");
const userSchema = z.object({ id: z.uuid(), email: z.email(), password: z.string().min(12) });
const fixtureSchema = z.object({ desktop: z.object({ owner: userSchema, other: userSchema }), mobile: z.object({ owner: userSchema, other: userSchema }) });
const courseSchema = z.object({ id: z.uuid() });
const objectSchema = z.object({ id: z.uuid(), prompt: z.string().min(1) });

type TestUser = z.infer<typeof userSchema>;

test("local beta core flow works and owner data remains private", async ({ page, browser }, testInfo) => {
  const users = await usersForProject(testInfo);
  await login(page, users.owner);

  await page.goto("/onboarding");
  await page.getByRole("button", { name: "サンプル教材で試す" }).click();
  await expect(page.getByRole("heading", { name: "準備済みデモ教材を用意する" })).toBeVisible();
  await page.getByRole("button", { name: "デモ教材を用意する" }).click();
  await expect(page.getByText("準備済みデモ教材をあなた専用の非公開教材として用意しました。", { exact: true })).toBeVisible({ timeout: 90_000 });

  await expect.poll(() => sampleCourseId(users.owner), { timeout: 30_000 }).not.toBeNull();
  const courseId = await sampleCourseId(users.owner);
  if (!courseId) throw new Error("Sample course was not created for the local E2E owner.");
  const objects = await objectsForCourse(users.owner, courseId);
  expect(objects).toHaveLength(13);

  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "今日、何を覚える？" })).toBeVisible();
  await expect(page.getByText("β版をご利用中です")).toBeVisible();
  await page.getByRole("button", { name: "今日の計画を作成" }).first().click();
  await expect(page.getByRole("heading", { name: "今日の学習計画" })).toBeVisible();
  await page.getByRole("button", { name: "今日の学習を開始" }).first().click();

  await expect(page.getByText(/^問題 1 \/ /)).toBeVisible();
  await page.getByLabel("あなたの回答").fill("確認用の回答");
  await page.getByRole("button", { name: "回答を確認" }).click();
  await expect(page.getByText(/^根拠検証:/)).toBeVisible();
  await page.getByText("この問題はどうでしたか？").click();
  await page.getByRole("button", { name: "良い問題" }).click();
  await expect(page.getByRole("button", { name: "良い問題" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Again" }).click();
  await expect(page.getByRole("heading", { name: "どこでつまずきましたか？" })).toBeVisible();
  await expect(page.getByText("補強後は、試験日と学習予定に合わせて再確認します。", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "今回は回答しない" }).click();

  await expect.poll(() => reviewSnapshot(users.owner)).toEqual({ reviews: 1, states: 1, feedback: 1, completedSessionItems: 1 });

  await verifyOtherUserCannotView(browser, users.other, objects[0]!);
  const signOut = page.getByRole("button", { name: "ログアウト" });
  if (testInfo.project.name === "mobile") {
    const mobileMenu = page.locator(".mobile-header").getByRole("button", { name: "メニューを開く" });
    await mobileMenu.press("Enter");
    await expect(page.locator(".sidebar")).toHaveClass(/sidebar-open/);
  }
  await signOut.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "無料で学習スペースを作る" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

async function login(page: Page, user: TestUser): Promise<void> {
  await page.goto("/login");
  await page.waitForTimeout(1_000);
  const submit = page.getByRole("button", { name: "ログイン" });
  const email = page.getByLabel("メールアドレス");
  const password = page.getByLabel("パスワード");
  await email.fill(user.email);
  await password.fill(user.password);
  await expect(email).toHaveValue(user.email);
  await expect(password).toHaveValue(user.password);
  await expect(submit).toBeEnabled();
  const authResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" && response.url().includes("/auth/v1/token"),
  );
  await submit.click();
  expect((await authResponse).ok()).toBe(true);
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function verifyOtherUserCannotView(browser: Browser, user: TestUser, object: z.infer<typeof objectSchema>): Promise<void> {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await login(page, user);
    await page.goto(`/questions/${object.id}`);
    await expect(page.getByText("問題が見つかりません")).toBeVisible();
    await expect(page.getByText(object.prompt, { exact: false })).toHaveCount(0);
  } finally {
    await context.close();
  }
}

async function usersForProject(testInfo: TestInfo): Promise<{ owner: TestUser; other: TestUser }> {
  const fixture = fixtureSchema.parse(JSON.parse(await readFile(fixturePath, "utf8")) as unknown);
  return testInfo.project.name === "mobile" ? fixture.mobile : fixture.desktop;
}

async function userClient(user: TestUser) {
  const client = createClient(requiredEnvironment("E2E_SUPABASE_URL"), requiredEnvironment("E2E_SUPABASE_PUBLISHABLE_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error) throw new Error(`Could not authenticate local E2E inspection user: ${error.message}`);
  return client;
}

async function sampleCourseId(user: TestUser): Promise<string | null> {
  const { data, error } = await (await userClient(user)).from("courses").select("id").eq("user_id", user.id).eq("sample_version", 1).maybeSingle();
  if (error) throw new Error(`Could not inspect local sample course: ${error.message}`);
  const parsed = courseSchema.nullable().safeParse(data as unknown);
  if (!parsed.success) throw new Error("Local sample course response was invalid.");
  return parsed.data?.id ?? null;
}

async function objectsForCourse(user: TestUser, courseId: string): Promise<z.infer<typeof objectSchema>[]> {
  const client = await userClient(user);
  const { data: knowledge, error: knowledgeError } = await client.from("knowledge_items").select("id").eq("course_id", courseId);
  if (knowledgeError) throw new Error(`Could not inspect local sample Knowledge Items: ${knowledgeError.message}`);
  const ids = z.array(z.object({ id: z.uuid() })).parse(knowledge as unknown).map((row) => row.id);
  const { data, error } = await client.from("learning_objects").select("id, prompt").in("knowledge_item_id", ids).order("created_at");
  if (error) throw new Error(`Could not inspect local sample Learning Objects: ${error.message}`);
  return z.array(objectSchema).parse(data as unknown);
}

async function reviewSnapshot(user: TestUser): Promise<{ reviews: number; states: number; feedback: number; completedSessionItems: number }> {
  const client = await userClient(user);
  const [{ count: reviews, error: reviewError }, { count: states, error: stateError }, { count: feedback, error: feedbackError }, { count: sessionItems, error: sessionItemError }] = await Promise.all([
    client.from("review_logs").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    client.from("review_states").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    client.from("learning_object_feedback").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    client.from("study_session_items").select("id", { count: "exact", head: true }).eq("user_id", user.id).not("completed_at", "is", null),
  ]);
  if (reviewError || stateError || feedbackError || sessionItemError) throw new Error("Could not inspect local review persistence.");
  return { reviews: reviews ?? 0, states: states ?? 0, feedback: feedback ?? 0, completedSessionItems: sessionItems ?? 0 };
}

function requiredEnvironment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for local browser E2E.`);
  return value;
}
