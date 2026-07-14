import { describe, expect, it } from "vitest";
import { deriveOnboardingPlan } from "@/features/onboarding/progress";
import { onboardingSelectedPathSchema, onboardingStepCopy, onboardingStepSchema, type ActivationStatus } from "@/features/onboarding/schema";

const base: ActivationStatus = {
  accountCreatedAt: "2026-07-14T00:00:00.000Z", courseConfigured: false, documentUploaded: false,
  documentProcessed: false, approvedGroundedCount: 0, recallAttemptCount: 0, activated: false,
  activatedWithin24Hours: false, activatedAt: null, completedMilestones: [],
  missingMilestones: ["course_configured"], timeToFirstValueSeconds: null, timeToActivationSeconds: null,
};

describe("activation onboarding progress", () => {
  it("keeps path and step schemas closed and Japanese labels available", () => {
    expect(onboardingSelectedPathSchema.safeParse("own_document").success).toBe(true);
    expect(onboardingSelectedPathSchema.safeParse("shared_course").success).toBe(false);
    expect(onboardingStepSchema.safeParse("recall_in_progress").success).toBe(true);
    expect(onboardingStepSchema.safeParse("internal_admin_step").success).toBe(false);
    expect(onboardingStepCopy.activated.label).toBe("最初の学習セット完了");
  });

  it("derives path, processing, OCR, approval, recall, and activation from domain status", () => {
    expect(plan({}).currentStep).toBe("path_selection");
    expect(plan({ state: "own_document" }).currentStep).toBe("profile_setup");
    expect(plan({ state: "sample_course" }).currentStep).toBe("course_ready");
    expect(plan({ state: "own_document", activation: { courseConfigured: true, documentUploaded: true }, documents: [{ extractionStatus: "processing", ocrStatus: "pending" }] }).currentStep).toBe("document_processing");
    const ocr = plan({ state: "own_document", activation: { courseConfigured: true, documentUploaded: true }, documents: [{ extractionStatus: "needs_review", ocrStatus: "required" }] });
    expect(ocr.currentStep).toBe("document_processing");
    expect(ocr.ocrRequired).toBe(true);
    expect(plan({ state: "own_document", activation: { courseConfigured: true, documentUploaded: true, documentProcessed: true, approvedGroundedCount: 9 } }).currentStep).toBe("verified_objects_ready");
    expect(plan({ state: "own_document", activation: { courseConfigured: true, documentUploaded: true, documentProcessed: true, approvedGroundedCount: 10 } }).currentStep).toBe("first_study_ready");
    expect(plan({ state: "own_document", activation: { courseConfigured: true, documentUploaded: true, documentProcessed: true, approvedGroundedCount: 10, recallAttemptCount: 4 } }).currentStep).toBe("recall_in_progress");
    const activated = plan({ state: "sample_course", activation: { courseConfigured: true, documentUploaded: true, documentProcessed: true, approvedGroundedCount: 10, recallAttemptCount: 5, activated: true } });
    expect(activated.currentStep).toBe("activated");
    expect(activated.completedSteps).toContain("activated");
  });

  it("does not treat a dismissed UX state as activation completion", () => {
    const result = plan({ state: "sample_course", dismissed: true });
    expect(result.currentStep).toBe("course_ready");
    expect(result.progressPercent).toBe(0);
  });
});

function plan(input: {
  state?: "own_document" | "sample_course";
  dismissed?: boolean;
  activation?: Partial<ActivationStatus>;
  documents?: Array<{ extractionStatus: "pending" | "processing" | "completed" | "failed" | "needs_review" | "cancelled"; ocrStatus: "not_required" | "required" | "pending" | "completed" | "failed" }>;
}) {
  return deriveOnboardingPlan({
    activation: { ...base, ...input.activation },
    state: input.state ? {
      userId: "00000000-0000-4000-8000-000000000001", onboardingVersion: 1, selectedPath: input.state,
      lastStep: "welcome", sampleCourseId: null, startedAt: "2026-07-14T00:00:00.000Z",
      dismissedAt: input.dismissed ? "2026-07-14T01:00:00.000Z" : null, resumedAt: null, completedAt: null,
      createdAt: "2026-07-14T00:00:00.000Z", updatedAt: "2026-07-14T00:00:00.000Z",
    } : null,
    documents: input.documents ?? [],
  });
}
