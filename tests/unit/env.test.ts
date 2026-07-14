import { describe, expect, it } from "vitest";
import { parsePublicEnv } from "@/lib/env";

describe("parsePublicEnv", () => {
  it("accepts a valid Supabase URL and publishable key", () => {
    const result = parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_1234567890",
    });
    expect(result.success).toBe(true);
  });

  it("allows an explicit local development Supabase URL", () => {
    const result = parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_1234567890",
    });
    expect(result.success).toBe(true);
  });

  it("rejects placeholders and non-local insecure URLs", () => {
    const result = parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "http://example.com",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "short",
    });
    expect(result.success).toBe(false);
  });
});
