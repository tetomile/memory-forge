import { describe, expect, it } from "vitest";
import {
  MAX_ADAPTIVE_RECALL_REPAIRS_PER_DAY,
  applyAdaptiveRecallRepairFollowUps,
  isDelayedEvaluationCandidate,
  scheduleAdaptiveRecallRepair,
} from "@/features/recall-repair/adaptive";
import type { DailyPrescriptionItem, PrescriptionProfile } from "@/features/prescription/schema";

const courseId = id("1");
const now = new Date("2026-07-13T03:00:00.000Z");

describe("Adaptive Grounded Recall Repair", () => {
  it("uses a 6–12 hour recheck window when the exam is within one day", () => {
    const repairId = nonDelayedRepairId();
    const schedule = scheduleAdaptiveRecallRepair({ recallRepairId: repairId, completedAt: now.toISOString(), examDate: "2026-07-14", timezone: "Asia/Tokyo" });
    expect(schedule).toMatchObject({ policy: "exam_0_2_hours", isForcedByExamPlan: false });
    expect(new Date(schedule.notBeforeAt ?? "").getTime() - now.getTime()).toBe(9 * 3_600_000);
  });

  it("uses tomorrow or a deterministic three-day check when the exam is in five days", () => {
    const nextDay = scheduleAdaptiveRecallRepair({ recallRepairId: nonDelayedRepairId(), completedAt: now.toISOString(), examDate: "2026-07-18", timezone: "Asia/Tokyo" });
    const delayed = scheduleAdaptiveRecallRepair({ recallRepairId: delayedRepairId(), completedAt: now.toISOString(), examDate: "2026-07-18", timezone: "Asia/Tokyo" });
    expect(nextDay).toMatchObject({ policy: "exam_3_7_next_day", targetDate: "2026-07-14", isForcedByExamPlan: true });
    expect(delayed).toMatchObject({ policy: "exam_3_7_day_3", targetDate: "2026-07-16", isForcedByExamPlan: true });
  });

  it("uses tomorrow or a deterministic seven-day check when the exam is far away", () => {
    const nextDay = scheduleAdaptiveRecallRepair({ recallRepairId: nonDelayedRepairId(), completedAt: now.toISOString(), examDate: "2026-08-02", timezone: "Asia/Tokyo" });
    const delayed = scheduleAdaptiveRecallRepair({ recallRepairId: delayedRepairId(), completedAt: now.toISOString(), examDate: "2026-08-02", timezone: "Asia/Tokyo" });
    expect(nextDay).toMatchObject({ policy: "exam_8_plus_next_day", targetDate: "2026-07-14" });
    expect(delayed).toMatchObject({ policy: "exam_8_plus_day_7", targetDate: "2026-07-20" });
  });

  it("defers to ordinary FSRS selection when no exam date is configured", () => {
    const schedule = scheduleAdaptiveRecallRepair({ recallRepairId: nonDelayedRepairId(), completedAt: now.toISOString(), examDate: null, timezone: "Asia/Tokyo" });
    expect(schedule).toEqual({ policy: "fsrs_due", targetDate: null, notBeforeAt: null, isForcedByExamPlan: false });
  });

  it("never displaces due work or exceeds a short time budget", () => {
    const due = item("1", { queueType: "due_review", isNew: false, estimatedSeconds: 90, reasonCodes: ["due_today"] });
    const repair = item("2", { estimatedSeconds: 60 });
    const result = apply([due], [repair], [{ recallRepairId: nonDelayedRepairId(), learningObjectId: repair.learningObjectId, completedAt: "2026-07-10T03:00:00.000Z" }], "2026-07-30");
    expect(result.items).toEqual([due]);
    expect(result.items.reduce((sum, value) => sum + value.estimatedSeconds, 0)).toBe(90);
  });

  it("replaces only equal-or-longer new-item slots and marks a follow-up separately from new learning", () => {
    const newItem = item("1", { estimatedSeconds: 90 });
    const repair = item("2", { estimatedSeconds: 75 });
    const result = apply([newItem], [repair], [{ recallRepairId: nonDelayedRepairId(), learningObjectId: repair.learningObjectId, completedAt: "2026-07-10T03:00:00.000Z" }], "2026-07-30");
    expect(result.items[0]).toMatchObject({
      learningObjectId: repair.learningObjectId,
      queueType: "recall_repair_follow_up",
      isNew: false,
      reasonCodes: ["recall_repair_follow_up"],
    });
    expect(result.items.reduce((sum, value) => sum + value.estimatedSeconds, 0)).toBeLessThanOrEqual(newItem.estimatedSeconds);
  });

  it("caps one day's repair confirmations at three even when more candidates fit", () => {
    const repairIds = nonDelayedRepairIds(MAX_ADAPTIVE_RECALL_REPAIRS_PER_DAY + 2);
    const base = repairIds.map((_, index) => item(String(index + 1), { estimatedSeconds: 90 }));
    const repairItems = repairIds.map((_, index) => item(String(index + 20), { estimatedSeconds: 60 }));
    const candidates = repairIds.map((recallRepairId, index) => ({ recallRepairId, learningObjectId: repairItems[index]?.learningObjectId ?? "", completedAt: "2026-07-10T03:00:00.000Z" }));
    const result = apply(base, repairItems, candidates, "2026-07-30");
    expect(result.scheduledCount).toBe(MAX_ADAPTIVE_RECALL_REPAIRS_PER_DAY);
    expect(result.items.filter((entry) => entry.recallRepairId)).toHaveLength(MAX_ADAPTIVE_RECALL_REPAIRS_PER_DAY);
  });

  it("does not force a new verification target immediately before the exam", () => {
    const base = [item("1", { estimatedSeconds: 90 })];
    const repair = item("2", { estimatedSeconds: 60 });
    const result = apply(base, [repair], [{ recallRepairId: nonDelayedRepairId(), learningObjectId: repair.learningObjectId, completedAt: "2026-07-13T03:00:00.000Z" }], "2026-07-14");
    expect(result.scheduledCount).toBe(0);
    expect(result.items[0]?.learningObjectId).toBe(base[0]?.learningObjectId);
  });
});

function apply(
  items: DailyPrescriptionItem[],
  candidateItems: DailyPrescriptionItem[],
  candidates: { recallRepairId: string; learningObjectId: string; completedAt: string }[],
  examDate: string,
) {
  return applyAdaptiveRecallRepairFollowUps({
    items,
    allCandidateItems: new Map(candidateItems.map((value) => [value.learningObjectId, value])),
    candidates,
    profile: profile(examDate),
    now,
    prescriptionDate: "2026-07-13",
    daysUntilExam: Math.round((Date.parse(`${examDate}T00:00:00.000Z`) - Date.parse("2026-07-13T00:00:00.000Z")) / 86_400_000),
  });
}

function profile(examDate: string): PrescriptionProfile {
  return {
    courseId,
    profileVersion: 1,
    learningMode: "medicine",
    examType: "cbt",
    learnerLevel: "intermediate",
    examDate,
    dailyStudyMinutes: 10,
    goal: "",
    generationPreference: "balanced",
    timezone: "Asia/Tokyo",
  };
}

function item(value: string, overrides: Partial<DailyPrescriptionItem> = {}): DailyPrescriptionItem {
  return {
    learningObjectId: id(value),
    queueType: "new_learning",
    order: Number(value),
    estimatedSeconds: 60,
    reasonCodes: ["new_item_needed"],
    dueAt: null,
    overdueSeconds: 0,
    importance: "important",
    knowledgeItemId: id(`9${value}`),
    chapter: "循環生理",
    isNew: true,
    ...overrides,
  };
}

function nonDelayedRepairId(): string {
  return nonDelayedRepairIds(1)[0] ?? "";
}

function nonDelayedRepairIds(count: number): string[] {
  const values: string[] = [];
  for (let index = 1; values.length < count; index += 1) {
    const value = id(`7${index}`);
    if (!isDelayedEvaluationCandidate(value)) values.push(value);
  }
  return values;
}

function delayedRepairId(): string {
  for (let index = 1; ; index += 1) {
    const value = id(`8${index}`);
    if (isDelayedEvaluationCandidate(value)) return value;
  }
}

function id(value: string): string {
  return `00000000-0000-4000-8000-${value.padStart(12, "0")}`;
}
