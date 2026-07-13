import { describe, expect, it } from "vitest";
import {
  createCourseStudyProfileInputSchema,
  isOnboardingComplete,
  toDailyPrescriptionProfile,
  type CourseStudyProfile,
  type CourseStudyProfileInput,
} from "@/features/course-profile/schema";

const courseId = "10000000-0000-4000-8000-000000000001";
const schema = createCourseStudyProfileInputSchema("2026-07-13");

describe("course study profile validation", () => {
  it("accepts all supported exam types and daily minute boundaries", () => {
    const examTypes = ["cbt", "japanese_national_exam", "in_school_exam", "usmle", "general_medicine", "custom"] as const;
    for (const examType of examTypes) {
      expect(schema.safeParse(input({ examType, dailyStudyMinutes: 5, examDate: "2026-07-13" })).success).toBe(true);
      expect(schema.safeParse(input({ examType, dailyStudyMinutes: 720, examDate: "2026-12-31" })).success).toBe(true);
    }
  });

  it("rejects daily minutes outside the safe planning range", () => {
    expect(schema.safeParse(input({ dailyStudyMinutes: 4 })).success).toBe(false);
    expect(schema.safeParse(input({ dailyStudyMinutes: 721 })).success).toBe(false);
  });

  it("rejects an exam date before today and requires one when onboarding completes", () => {
    expect(schema.safeParse(input({ examDate: "2026-07-12" })).success).toBe(false);
    expect(schema.safeParse(input({ examDate: null, completeOnboarding: true })).success).toBe(false);
    expect(schema.safeParse(input({ examDate: "2026-07-13", completeOnboarding: true })).success).toBe(true);
  });

  it("preserves only planning fields for the future daily prescription service", () => {
    const storedProfile = profile();
    expect(toDailyPrescriptionProfile(storedProfile)).toEqual({
      courseId,
      dailyStudyMinutes: 45,
      examDate: "2026-10-01",
      examType: "cbt",
      learnerLevel: "intermediate",
      learningMode: "medicine",
    });
    expect(isOnboardingComplete(storedProfile)).toBe(true);
    expect(isOnboardingComplete({ ...storedProfile, onboardingCompletedAt: null })).toBe(false);
  });
});

function input(overrides: Partial<CourseStudyProfileInput> = {}) {
  return { ...baseInput(), ...overrides };
}

function baseInput(): CourseStudyProfileInput {
  return {
    courseId,
    learningMode: "medicine",
    examType: "cbt",
    learnerLevel: "intermediate",
    examDate: "2026-10-01",
    dailyStudyMinutes: 45,
    goal: "CBTの基礎を固める",
    generationPreference: "exam_focused",
    completeOnboarding: false,
  };
}

function profile(): CourseStudyProfile {
  const input = baseInput();
  return {
    id: "20000000-0000-4000-8000-000000000001",
    userId: "30000000-0000-4000-8000-000000000001",
    profileVersion: 1,
    onboardingCompletedAt: "2026-07-13T00:00:00.000Z",
    createdAt: "2026-07-13T00:00:00.000Z",
    updatedAt: "2026-07-13T00:00:00.000Z",
    courseId: input.courseId,
    learningMode: input.learningMode,
    examType: input.examType,
    learnerLevel: input.learnerLevel,
    examDate: input.examDate,
    dailyStudyMinutes: input.dailyStudyMinutes,
    goal: input.goal,
    generationPreference: input.generationPreference,
  };
}
