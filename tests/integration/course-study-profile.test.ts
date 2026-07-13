import { describe, expect, it } from "vitest";
import {
  createCourseStudyProfileInputSchema,
  isOnboardingComplete,
  type CourseStudyProfile,
  type CourseStudyProfileInput,
} from "@/features/course-profile/schema";

const userId = "10000000-0000-4000-8000-000000000001";
const courseId = "20000000-0000-4000-8000-000000000001";

describe("course study profile lifecycle", () => {
  it("persists a completed onboarding profile and increments its version on owner update", () => {
    const repository = new InMemoryCourseStudyProfileRepository();
    const schema = createCourseStudyProfileInputSchema("2026-07-13");
    const created = repository.save(schema.parse(input({ completeOnboarding: true })), userId);
    const updated = repository.save(schema.parse(input({ dailyStudyMinutes: 45 })), userId);

    expect(created.profileVersion).toBe(1);
    expect(isOnboardingComplete(created)).toBe(true);
    expect(updated.profileVersion).toBe(2);
    expect(updated.dailyStudyMinutes).toBe(45);
    expect(updated.onboardingCompletedAt).toBe(created.onboardingCompletedAt);
    expect(repository.read(courseId, userId)).toEqual(updated);
    expect(repository.read(courseId, "30000000-0000-4000-8000-000000000001")).toBeNull();
  });
});

class InMemoryCourseStudyProfileRepository {
  private profile: CourseStudyProfile | null = null;

  save(input: CourseStudyProfileInput, ownerId: string): CourseStudyProfile {
    const now = "2026-07-13T00:00:00.000Z";
    const prior = this.profile;
    this.profile = {
      id: prior?.id ?? "40000000-0000-4000-8000-000000000001",
      courseId: input.courseId,
      userId: ownerId,
      profileVersion: (prior?.profileVersion ?? 0) + 1,
      learningMode: input.learningMode,
      examType: input.examType,
      learnerLevel: input.learnerLevel,
      examDate: input.examDate,
      dailyStudyMinutes: input.dailyStudyMinutes,
      goal: input.goal,
      generationPreference: input.generationPreference,
      onboardingCompletedAt: prior?.onboardingCompletedAt ?? (input.completeOnboarding ? now : null),
      createdAt: prior?.createdAt ?? now,
      updatedAt: now,
    };
    return this.profile;
  }

  read(targetCourseId: string, ownerId: string): CourseStudyProfile | null {
    return this.profile?.courseId === targetCourseId && this.profile.userId === ownerId ? this.profile : null;
  }
}

function input(overrides: Partial<CourseStudyProfileInput> = {}): CourseStudyProfileInput {
  return {
    courseId,
    learningMode: "medicine",
    examType: "cbt",
    learnerLevel: "beginner",
    examDate: "2026-12-31",
    dailyStudyMinutes: 30,
    goal: "試験対策",
    generationPreference: "exam_focused",
    completeOnboarding: false,
    ...overrides,
  };
}
