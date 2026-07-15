import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

const fixturePath = resolve("test-results", "beta-readiness-fixture.json");
const userSchema = z.object({ id: z.uuid(), email: z.email(), password: z.string().min(12) });
const fixtureSchema = z.object({ desktop: z.object({ owner: userSchema, other: userSchema }), mobile: z.object({ owner: userSchema, other: userSchema }) });

type Fixture = z.infer<typeof fixtureSchema>;

export default async function globalSetup(): Promise<() => Promise<void>> {
  const url = requiredEnvironment("E2E_SUPABASE_URL");
  const publishableKey = requiredEnvironment("E2E_SUPABASE_PUBLISHABLE_KEY");
  const serviceRoleKey = requiredEnvironment("E2E_SUPABASE_SERVICE_ROLE_KEY");
  const admin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const fixture: Fixture = fixtureSchema.parse({
    desktop: { owner: await createUser("desktop-owner"), other: await createUser("desktop-other") },
    mobile: { owner: await createUser("mobile-owner"), other: await createUser("mobile-other") },
  });
  await verifyPasswordLogin(url, publishableKey, fixture.desktop.owner);
  await mkdir(dirname(fixturePath), { recursive: true });
  await writeFile(fixturePath, JSON.stringify(fixture), { encoding: "utf8", mode: 0o600 });

  async function createUser(label: string): Promise<z.infer<typeof userSchema>> {
    const password = `Beta-${randomUUID()}-aA1!`;
    const email = `e2e-${label}-${randomUUID().slice(0, 8)}@example.test`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: "Beta E2E" },
    });
    if (error || !data.user) throw new Error(`Local E2E user creation failed: ${error?.message ?? "no user"}`);
    return userSchema.parse({ id: data.user.id, email, password });
  }

  return async () => {
    await rm(fixturePath, { force: true });
  };
}

async function verifyPasswordLogin(
  url: string,
  publishableKey: string,
  user: z.infer<typeof userSchema>,
): Promise<void> {
  const client = createClient(url, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data, error } = await client.auth.signInWithPassword({
    email: user.email,
    password: user.password,
  });
  if (error || !data.session) throw new Error(`Local E2E password login failed: ${error?.message ?? "no session"}`);
}

function requiredEnvironment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for local browser E2E.`);
  return value;
}
