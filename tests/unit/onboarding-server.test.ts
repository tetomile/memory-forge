import { describe, expect, it } from "vitest";
import { mapOnboardingState } from "@/lib/supabase/onboarding-server";

describe("onboarding state RPC mapping", () => {
  it("treats PostgreSQL's nullable composite result as absent state for a new user", () => {
    expect(mapOnboardingState({
      user_id: null,
      onboarding_version: null,
      selected_path: null,
      last_step: null,
      sample_course_id: null,
      started_at: null,
      dismissed_at: null,
      resumed_at: null,
      completed_at: null,
      created_at: null,
      updated_at: null,
    })).toBeNull();
  });

  it("continues to reject malformed persisted onboarding state", () => {
    expect(() => mapOnboardingState({ user_id: "not-a-uuid" })).toThrow("オンボーディング状態の形式が不正です");
  });
});
