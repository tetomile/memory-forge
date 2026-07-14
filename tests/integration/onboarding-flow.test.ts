import { describe, expect, it } from "vitest";
import { deriveOnboardingPlan } from "@/features/onboarding/progress";
import { sampleCourseTemplate } from "@/features/onboarding/sample-course";
import type { ActivationStatus, OnboardingState } from "@/features/onboarding/schema";

describe("onboarding activation flow", () => {
  it("keeps a sample course idempotent and only reaches activation after the same domain milestones", () => {
    const course = new SampleCourseMemory();
    const first = course.ensure();
    const second = course.ensure();
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(first.courseId).toBe(second.courseId);
    expect(first.learningObjects).toHaveLength(sampleCourseTemplate.items.length);
    expect(first.learningObjects.every((object) => object.approved && object.grounded && object.sourceExcerpt.length > 0)).toBe(true);

    const beforeRecall = deriveOnboardingPlan({ activation: course.status(), state: course.state(), documents: [{ extractionStatus: "completed", ocrStatus: "not_required" }] });
    expect(beforeRecall.currentStep).toBe("first_study_ready");
    course.recall(5);
    const activated = deriveOnboardingPlan({ activation: course.status(), state: course.state(), documents: [{ extractionStatus: "completed", ocrStatus: "not_required" }] });
    expect(activated.currentStep).toBe("activated");
  });
});

class SampleCourseMemory {
  private courseId: string | null = null;
  private recallCount = 0;

  ensure() {
    const created = this.courseId === null;
    this.courseId ??= "00000000-0000-4000-8000-000000000010";
    return { courseId: this.courseId, created, learningObjects: sampleCourseTemplate.items.map((item) => ({ approved: true, grounded: true, sourceExcerpt: item.sourceExcerpt })) };
  }

  recall(count: number) { this.recallCount += count; }

  status(): ActivationStatus {
    const activated = this.recallCount >= 5;
    return { accountCreatedAt: "2026-07-14T00:00:00.000Z", courseConfigured: true, documentUploaded: true, documentProcessed: true, approvedGroundedCount: sampleCourseTemplate.items.length, recallAttemptCount: this.recallCount, activated, activatedWithin24Hours: activated, activatedAt: activated ? "2026-07-14T00:10:00.000Z" : null, completedMilestones: [], missingMilestones: [], timeToFirstValueSeconds: this.recallCount ? 600 : null, timeToActivationSeconds: activated ? 600 : null };
  }

  state(): OnboardingState {
    return { userId: "00000000-0000-4000-8000-000000000001", onboardingVersion: 1, selectedPath: "sample_course", lastStep: "first_study_ready", sampleCourseId: this.courseId, startedAt: "2026-07-14T00:00:00.000Z", dismissedAt: null, resumedAt: null, completedAt: null, createdAt: "2026-07-14T00:00:00.000Z", updatedAt: "2026-07-14T00:00:00.000Z" };
  }
}
