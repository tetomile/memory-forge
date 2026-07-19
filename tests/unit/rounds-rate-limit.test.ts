import { beforeEach, describe, expect, it } from "vitest";
import { consumeRoundEvaluationAllowance, resetRoundRateLimitForTests } from "@/features/rounds/rate-limit";

describe("Rounds public evaluation rate limit", () => {
  beforeEach(() => resetRoundRateLimitForTests());

  it("allows one complete round plus retry room and then stops the session", () => {
    for (let request = 0; request < 10; request += 1) {
      expect(consumeRoundEvaluationAllowance("session-a", 1_000).allowed).toBe(true);
    }
    const blocked = consumeRoundEvaluationAllowance("session-a", 1_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("opens a fresh window after fifteen minutes", () => {
    for (let request = 0; request < 10; request += 1) consumeRoundEvaluationAllowance("session-a", 1_000);
    expect(consumeRoundEvaluationAllowance("session-a", 1_000 + 15 * 60 * 1_000).allowed).toBe(true);
  });
});
