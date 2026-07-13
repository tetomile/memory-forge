import { describe, expect, it } from "vitest";
import {
  deriveActivationStatus,
  firstValidRecallAt,
  isRetentionDayActive,
  isValidRecallAttempt,
  isWeeklyVerifiedRetainedRecall,
  median,
  weeklyVerifiedRetainedRecallMetrics,
} from "@/features/product-events/metrics";

const accountCreatedAt = "2026-07-01T14:30:00.000Z";

describe("Product Event source-of-truth metrics", () => {
  it("records activation only after all five domain milestones and distinguishes the 24-hour gate", () => {
    const status = deriveActivationStatus({ accountCreatedAt, now: accountCreatedAt, courseConfigured: true, documentUploaded: true, documentProcessed: true, approvedGroundedCount: 10, recallAttemptCount: 5, firstValidRecallAt: "2026-07-01T15:00:00.000Z", activatedAt: "2026-07-02T14:29:59.000Z" });
    expect(status.activated).toBe(true);
    expect(status.activatedWithin24Hours).toBe(true);
    expect(status.timeToFirstValueSeconds).toBe(1800);
    expect(status.missingMilestones).toEqual([]);
    expect(deriveActivationStatus({ ...status, now: accountCreatedAt, approvedGroundedCount: 9, activatedAt: null, firstValidRecallAt: null }).activated).toBe(false);
  });

  it("defines Time to First Value as the first valid recall, not an upload or display", () => {
    const invalid = { reviewedAt: "2026-07-01T15:00:00.000Z", approved: true, grounded: true, answerSubmittedBeforeReveal: false, reviewLogPersisted: true, studySessionLinked: true, isTestData: false };
    const valid = { ...invalid, reviewedAt: "2026-07-01T15:01:00.000Z", answerSubmittedBeforeReveal: true };
    expect(isValidRecallAttempt(invalid)).toBe(false);
    expect(firstValidRecallAt([valid, invalid])).toBe(valid.reviewedAt);
  });

  it("uses user timezone calendar dates for D1 and D7", () => {
    expect(isRetentionDayActive({ accountCreatedAt, targetDay: 1, timezone: "Asia/Tokyo", validRecallAt: ["2026-07-02T14:59:00.000Z"], completedSessionAt: [] })).toBe(true);
    expect(isRetentionDayActive({ accountCreatedAt, targetDay: 7, timezone: "Asia/Tokyo", validRecallAt: [], completedSessionAt: ["2026-07-08T14:00:00.000Z"] })).toBe(true);
    expect(isRetentionDayActive({ accountCreatedAt, targetDay: 1, timezone: "Asia/Tokyo", validRecallAt: ["2026-07-01T14:00:00.000Z"], completedSessionAt: [] })).toBe(false);
  });

  it("counts WVRR only when the 24-hour, rating, grounding, and relearning rules all hold", () => {
    const now = new Date("2026-07-15T00:00:00.000Z");
    const qualified = { reviewedAt: "2026-07-14T00:00:00.000Z", courseId: "course-a", questionType: "atomic_qa" as const, rating: "good" as const, approved: true, grounded: true, answerSubmittedBeforeReveal: true, reviewLogPersisted: true, isTestData: false, previousExposureAt: "2026-07-12T23:59:59.000Z", immediateRelearning: false };
    expect(isWeeklyVerifiedRetainedRecall(qualified, now)).toBe(true);
    expect(isWeeklyVerifiedRetainedRecall({ ...qualified, previousExposureAt: "2026-07-13T12:00:00.000Z" }, now)).toBe(false);
    expect(isWeeklyVerifiedRetainedRecall({ ...qualified, immediateRelearning: true }, now)).toBe(false);
    expect(weeklyVerifiedRetainedRecallMetrics([qualified], now)).toMatchObject({ currentWeekCount: 1, previousWeekCount: 0, weekOverWeekChange: null, courseBreakdown: [{ courseId: "course-a", count: 1 }] });
  });

  it("handles empty aggregates and zero division safely", () => {
    expect(median([])).toBeNull();
    expect(weeklyVerifiedRetainedRecallMetrics([], new Date()).weekOverWeekChange).toBeNull();
  });
});
