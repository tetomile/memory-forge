import { describe, expect, it } from "vitest";
import { loginSchema, signupSchema } from "@/features/auth/schemas";

describe("auth schemas", () => {
  it("accepts a valid login", () => {
    expect(
      loginSchema.safeParse({
        email: "learner@example.com",
        password: "correct-horse",
      }).success,
    ).toBe(true);
  });

  it("rejects mismatched signup passwords", () => {
    const result = signupSchema.safeParse({
      displayName: "学習者",
      email: "learner@example.com",
      password: "correct-horse",
      confirmPassword: "different-horse",
    });
    expect(result.success).toBe(false);
  });
});
