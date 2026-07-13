import { describe, expect, it } from "vitest";
import { dashboardPlanStatusCopy } from "@/features/dashboard/schema";
import { buildActionableDashboard, type DashboardBuildInput } from "@/features/dashboard/summary";

const now = new Date("2026-07-13T03:00:00.000Z");
const courseA = id("1");
const courseB = id("2");
const knowledgeA = id("11");
const knowledgeB = id("12");
const objectA = id("21");
const objectB = id("22");

describe("actionable dashboard summary", () => {
  it("chooses an active session before every other course signal", () => {
    const result = dashboard({
      sessions: [session({ courseId: courseA, status: "paused" })],
      states: [{ learningObjectId: objectB, dueAt: "2026-07-10T03:00:00.000Z", reviewCount: 1 }],
    });
    expect(result.selectedCourseId).toBe(courseA);
    expect(result.primaryAction).toMatchObject({ kind: "resume", courseId: courseA });
  });

  it("uses overdue work, plan status, exam date, then title as deterministic course priorities", () => {
    const overdue = dashboard({ states: [{ learningObjectId: objectB, dueAt: "2026-07-10T03:00:00.000Z", reviewCount: 1 }] });
    expect(overdue.selectedCourseId).toBe(courseB);
    const tie = dashboard({
      courses: [course(courseA, "あ教材"), course(courseB, "い教材")],
      states: [],
    });
    expect(tie.selectedCourseId).toBe(courseA);
  });

  it("offers a concrete empty-state action without pretending that a plan exists", () => {
    const result = dashboard({ learningObjects: [], knowledgeItems: [], courses: [] });
    expect(result.primaryAction).toMatchObject({ kind: "upload_pdf" });
    expect(result.coverage).toEqual([]);
    expect(result.quality).toBeNull();
  });

  it("distinguishes a course with no PDF from a course whose PDF is processing", () => {
    expect(dashboard({ courses: [{ ...course(courseA, "基礎"), documentCount: 0 }], knowledgeItems: [], learningObjects: [] }).primaryAction.kind).toBe("upload_pdf");
    expect(dashboard({ courses: [{ ...course(courseA, "基礎"), documentCount: 1, processingDocumentCount: 1 }], knowledgeItems: [], learningObjects: [] }).primaryAction.kind).toBe("view_materials");
  });

  it("counts only approved grounded objects as learnable and keeps evidence issues visible", () => {
    const result = dashboard({
      learningObjects: [
        object(objectA, knowledgeA, "approved", "grounded", "essential"),
        object(id("23"), knowledgeA, "needs_review", "weak_evidence", "standard"),
      ],
      feedback: [{ courseId: courseA, feedbackType: "wrong_answer" }],
    });
    expect(result.coverage[0]).toMatchObject({ groundedApprovedCount: 1, unlearnedCount: 1, needsReviewCount: 1 });
    expect(result.quality).toMatchObject({ approvedGroundedCount: 1, weakEvidenceCount: 1, userFeedbackCount: 1, unapprovedCount: 1 });
    expect(result.primaryAction.kind).toBe("create_plan");
  });

  it("keeps chapter progress and recent Again/Good outcomes separate from a mastery claim", () => {
    const result = dashboard({
      selectedCourseId: courseA,
      logs: [{ learningObjectId: objectA, rating: "again", reviewedAt: now.toISOString() }, { learningObjectId: objectA, rating: "good", reviewedAt: now.toISOString() }],
      states: [{ learningObjectId: objectA, dueAt: "2026-07-14T03:00:00.000Z", reviewCount: 2 }],
    });
    expect(result.coverage.find((row) => row.chapter === "基礎")).toMatchObject({ startedCount: 1, reviewScheduledCount: 1, againCount: 1, goodEasyCount: 1 });
  });

  it("uses clear Japanese status copy with a non-color status indicator", () => {
    expect(dashboardPlanStatusCopy.overloaded).toMatchObject({ label: "負荷を調整しましょう", icon: "alert" });
    expect(dashboardPlanStatusCopy.no_exam_date.description).toContain("試験日");
  });

  it("honors a valid explicit course choice and preserves a block-level partial error", () => {
    const result = dashboard({ selectedCourseId: courseB, partialErrors: [{ block: "quality", message: "品質の集計を取得できませんでした。もう一度お試しください。" }] });
    expect(result.selectedCourseId).toBe(courseB);
    expect(result.partialErrors).toHaveLength(1);
  });
});

function dashboard(overrides: Partial<DashboardBuildInput> = {}) {
  const base: DashboardBuildInput = {
    now, timezone: "Asia/Tokyo", courses: [course(courseA, "基礎"), course(courseB, "応用")],
    knowledgeItems: [knowledge(knowledgeA, courseA, "基礎"), knowledge(knowledgeB, courseB, "応用")],
    learningObjects: [object(objectA, knowledgeA, "approved", "grounded", "essential"), object(objectB, knowledgeB, "approved", "grounded", "standard")],
    states: [], logs: [], feedback: [], sessions: [], prescriptions: new Map(),
  };
  return buildActionableDashboard({ ...base, ...overrides });
}

function course(idValue: string, title: string) { return { id: idValue, title, subject: "医学", examDate: null, dailyStudyMinutes: 20 }; }
function knowledge(idValue: string, courseId: string, chapter: string) { return { id: idValue, courseId, title: chapter, hierarchyPath: [chapter], status: "approved" }; }
function object(idValue: string, knowledgeItemId: string, status: string, groundingStatus: string, importance: string) { return { id: idValue, knowledgeItemId, status, groundingStatus, importance }; }
function session(overrides: Partial<DashboardBuildInput["sessions"][number]>) { return { id: id("31"), courseId: courseA, status: "active" as const, startedAt: now.toISOString(), endedAt: null, actualMinutes: null, plannedMinutes: 5, totalItems: 2, completedItems: 1, cardsReviewed: 1, againCount: 0, hardCount: 0, goodCount: 1, easyCount: 0, ...overrides }; }
function id(value: string): string { return `00000000-0000-4000-8000-${value.padStart(12, "0")}`; }
