import { describe, expect, it } from "vitest";
import {
  DAILY_PRESCRIPTION_ALGORITHM_VERSION,
  type PrescriptionCandidate,
  type PrescriptionProfile,
} from "@/features/prescription/schema";
import { createDailyPrescription, DAILY_PRESCRIPTION_DEFAULTS, estimateSecondsByCandidate, resolveTimezone } from "@/features/prescription/algorithm";

const now = new Date("2026-07-13T03:00:00.000Z");
const courseId = "10000000-0000-4000-8000-000000000001";

describe("daily learning prescription", () => {
  it("turns dailyStudyMinutes into a bounded time budget", () => {
    const plan = prescribe([candidate("1", { state: state("2026-07-12T03:00:00.000Z", 55_000) })], { dailyStudyMinutes: 5 });
    expect(plan.estimatedTotalAvailableMinutes).toBe(5);
    expect(plan.estimatedMinutes).toBeLessThanOrEqual(5);
  });

  it("uses an object's observed response time before other estimates", () => {
    const values = estimateSecondsByCandidate([candidate("1", { state: state("2026-07-14T03:00:00.000Z", 91_000) })]);
    expect(values.get(id("1"))).toBe(91);
  });

  it("falls back to a same-type average and then a safe type default", () => {
    const values = estimateSecondsByCandidate([
      candidate("1", { type: "cloze", state: state("2026-07-14T03:00:00.000Z", 72_000) }),
      candidate("2", { type: "cloze" }),
      candidate("3", { type: "atomic_qa" }),
    ]);
    expect(values.get(id("2"))).toBe(72);
    expect(values.get(id("3"))).toBe(72);
    expect(estimateSecondsByCandidate([candidate("4", { type: "cloze" })]).get(id("4"))).toBe(65);
  });

  it("places overdue reviews before due and new objects", () => {
    const plan = prescribe([
      candidate("1"),
      candidate("2", { state: state("2026-07-13T04:00:00.000Z") }),
      candidate("3", { state: state("2026-07-11T03:00:00.000Z") }),
    ], { dailyStudyMinutes: 2 });
    expect(plan.items.slice(0, 2).map((item) => item.learningObjectId)).toEqual([id("3"), id("2")]);
  });

  it("adds new objects only after all selected overdue and due reviews", () => {
    const plan = prescribe([
      candidate("1", { state: state("2026-07-13T04:00:00.000Z") }),
      candidate("2", { importance: "essential" }),
    ], { dailyStudyMinutes: 5 });
    expect(plan.items[0]?.queueType).toBe("due_review");
    expect(plan.items[1]?.queueType).toBe("new_learning");
  });

  it("does not exceed the budget and exposes deferred due work", () => {
    const plan = prescribe([
      candidate("1", { state: state("2026-07-11T03:00:00.000Z", 180_000) }),
      candidate("2", { state: state("2026-07-11T03:00:00.000Z", 180_000) }),
    ], { dailyStudyMinutes: 5, examDate: "2026-07-20" });
    expect(plan.items).toHaveLength(1);
    expect(plan.deferredDueCount).toBe(1);
    expect(plan.newCount).toBe(0);
    expect(plan.planStatus).toBe("overloaded");
  });

  it("prioritizes importance within the same queue", () => {
    const plan = prescribe([
      candidate("1", { importance: "standard", state: state("2026-07-11T03:00:00.000Z") }),
      candidate("2", { importance: "essential", state: state("2026-07-11T03:00:00.000Z") }),
    ]);
    expect(plan.items[0]?.learningObjectId).toBe(id("2"));
  });

  it("prioritizes Again history and lapse count", () => {
    const plan = prescribe([
      candidate("1", { state: state("2026-07-11T03:00:00.000Z"), history: { againCount: 0, hardCount: 0, hintCount: 0 } }),
      candidate("2", { state: { ...state("2026-07-11T03:00:00.000Z"), lapses: 3 }, history: { againCount: 2, hardCount: 0, hintCount: 1 } }),
    ]);
    expect(plan.items[0]?.learningObjectId).toBe(id("2"));
    expect(plan.items[0]?.reasonCodes).toEqual(expect.arrayContaining(["repeated_again", "high_lapse_count"]));
  });

  it("uses exam type category weights without adding outside-domain content", () => {
    const candidates = [candidate("1", { category: "definition" }), candidate("2", { category: "mechanism" })];
    const cbt = prescribe(candidates, { examType: "cbt", examDate: "2026-08-01", dailyStudyMinutes: 2 });
    expect(cbt.items[0]?.learningObjectId).toBe(id("2"));
  });

  it("prioritizes new material from a chapter with more remaining coverage", () => {
    const plan = prescribe([
      candidate("1", { chapter: "A" }), candidate("2", { chapter: "B" }), candidate("3", { chapter: "B" }), candidate("4", { chapter: "B" }),
    ], { dailyStudyMinutes: 2 });
    expect(plan.items[0]?.chapter).toBe("B");
    expect(plan.items[0]?.reasonCodes).toContain("chapter_undercovered");
  });

  it("returns typed, user-displayable selection reason codes", () => {
    const plan = prescribe([candidate("1", {
      importance: "essential", isPrerequisite: true, state: { ...state("2026-07-11T03:00:00.000Z", 70_000), retrievability: 0.5, lapses: 2 }, history: { againCount: 2, hardCount: 0, hintCount: 0 },
    })], { examDate: "2026-07-20" });
    expect(plan.items[0]?.reasonCodes).toEqual(expect.arrayContaining(["overdue", "essential", "repeated_again", "high_lapse_count", "slow_response", "low_retrievability", "exam_soon", "prerequisite"]));
  });

  it("marks an exam plan on track when capacity covers the required important introductions", () => {
    const plan = prescribe([candidate("1", { importance: "essential" }), candidate("2", { importance: "important" })], { examDate: "2026-07-20", dailyStudyMinutes: 10 });
    expect(plan.planStatus).toBe("on_track");
  });

  it("marks an exam plan at risk when required introductions exceed capacity", () => {
    const plan = prescribe(Array.from({ length: 12 }, (_, index) => candidate(String(index + 1), { importance: "essential" })), { examDate: "2026-07-14", dailyStudyMinutes: 5 });
    expect(plan.planStatus).toBe("at_risk");
  });

  it("marks a plan completed when essential and important material has been introduced", () => {
    const plan = prescribe([candidate("1", { importance: "standard", state: state("2026-07-14T03:00:00.000Z") })], { examDate: "2026-08-01" });
    expect(plan.planStatus).toBe("completed");
  });

  it("uses no_exam_date for the normal review mode", () => {
    expect(prescribe([candidate("1")]).planStatus).toBe("no_exam_date");
  });

  it("creates a seven-day forecast and marks expected new work as approximate", () => {
    const plan = prescribe([candidate("1", { state: state("2026-07-14T03:00:00.000Z") }), candidate("2")], { examDate: "2026-07-20" });
    expect(plan.sevenDayForecast).toHaveLength(7);
    expect(plan.sevenDayForecast[1]).toMatchObject({ dueReviewCount: 1 });
    expect(plan.sevenDayForecast.some((day) => day.isApproximation)).toBe(true);
  });

  it("is deterministic for the same input and algorithm version", () => {
    const candidates = [candidate("2"), candidate("1")];
    const first = prescribe(candidates, { examDate: "2026-07-20" });
    const second = prescribe(candidates, { examDate: "2026-07-20" });
    expect(first.items).toEqual(second.items);
    expect(first.algorithmVersion).toBe(DAILY_PRESCRIPTION_ALGORITHM_VERSION);
  });

  it("uses the profile timezone at date boundaries and falls back safely for invalid values", () => {
    const nearMidnight = new Date("2026-07-13T14:59:00.000Z");
    const plan = createDailyPrescription({ now: nearMidnight, profile: profile({ timezone: "Asia/Tokyo" }), candidates: [candidate("1")] });
    expect(plan.prescriptionDate).toBe("2026-07-13");
    expect(resolveTimezone("America/New_York")).toBe("America/New_York");
    expect(resolveTimezone("not/a-timezone")).toBe(DAILY_PRESCRIPTION_DEFAULTS.timezone);
  });

  it("handles DST, exam day, and the day after the exam without changing FSRS data", () => {
    const dst = createDailyPrescription({ now: new Date("2026-11-01T05:30:00.000Z"), profile: profile({ timezone: "America/New_York", examDate: "2026-11-01" }), candidates: [candidate("1")] });
    const after = prescribe([candidate("1", { importance: "essential" })], { examDate: "2026-07-12" });
    expect(dst.daysUntilExam).toBe(0);
    expect(after.planStatus).toBe("overloaded");
  });

  it("uses safe defaults when an unfinished profile provides no usable values", () => {
    const plan = createDailyPrescription({ now, profile: profile({ dailyStudyMinutes: 0, timezone: "" }), candidates: [candidate("1")] });
    expect(plan.dailyStudyMinutes).toBe(DAILY_PRESCRIPTION_DEFAULTS.dailyStudyMinutes);
    expect(plan.timezone).toBe(DAILY_PRESCRIPTION_DEFAULTS.timezone);
  });

  it("selects grounded candidates only and excludes invalid evidence or excluded importance", () => {
    const plan = prescribe([
      candidate("1", { groundingStatus: "weak_evidence" }),
      candidate("2", { importance: "excluded" }),
      candidate("3", { importance: "essential" }),
    ]);
    expect(plan.items.map((item) => item.learningObjectId)).toEqual([id("3")]);
  });

  it("uses profile learner level, preference, goal, and prerequisites as deterministic new-item signals", () => {
    const plan = prescribe([
      candidate("1", { chapter: "救急", importance: "important" }),
      candidate("2", { chapter: "一般", importance: "important", isPrerequisite: true }),
    ], { learnerLevel: "advanced", generationPreference: "understanding_focused", goal: "一般" });
    expect(plan.items[0]?.learningObjectId).toBe(id("2"));
    expect(plan.items[0]?.reasonCodes).toContain("prerequisite");
  });
});

function prescribe(candidates: readonly PrescriptionCandidate[], overrides: Partial<PrescriptionProfile> = {}) {
  return createDailyPrescription({ now, profile: profile(overrides), candidates });
}

function profile(overrides: Partial<PrescriptionProfile> = {}): PrescriptionProfile {
  return {
    courseId, profileVersion: 1, learningMode: "medicine", examType: "custom", learnerLevel: "intermediate", examDate: null,
    dailyStudyMinutes: 10, goal: "", generationPreference: "balanced", timezone: "Asia/Tokyo", ...overrides,
  };
}

function candidate(value: string, overrides: Partial<PrescriptionCandidate> = {}): PrescriptionCandidate {
  return {
    learningObjectId: id(value), knowledgeItemId: id(`9${value}`), type: "atomic_qa", importance: "standard", category: "other", chapter: "基礎",
    groundingStatus: "grounded", isPrerequisite: false, state: null, history: { againCount: 0, hardCount: 0, hintCount: 0 }, ...overrides,
  };
}

function state(dueAt: string, averageResponseTimeMs = 45_000): NonNullable<PrescriptionCandidate["state"]> {
  return { dueAt, retrievability: 0.9, difficulty: 5, stability: 2, lapses: 0, reviewCount: 1, lastReviewedAt: "2026-07-10T03:00:00.000Z", averageResponseTimeMs };
}

function id(value: string): string {
  return `00000000-0000-4000-8000-${value.padStart(12, "0")}`;
}
