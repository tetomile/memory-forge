import { describe, expect, it } from "vitest";
import { buildActionableDashboard, type DashboardBuildInput } from "@/features/dashboard/summary";

const now = new Date("2026-07-13T03:00:00.000Z");
const ownerCourse = id("1");
const otherCourse = id("2");
const ownerKnowledge = id("11");
const otherKnowledge = id("12");
const ownerObject = id("21");
const otherObject = id("22");

describe("actionable dashboard integration boundaries", () => {
  it("aggregates only the caller-scoped source rows supplied by RLS", () => {
    const owner = build(ownedInput());
    const other = build(otherInput());
    expect(owner.courses.map((course) => course.id)).toEqual([ownerCourse]);
    expect(other.courses.map((course) => course.id)).toEqual([otherCourse]);
    expect(owner.quality?.courseId).toBe(ownerCourse);
    expect(other.quality?.courseId).toBe(otherCourse);
  });

  it("does not put unapproved or weak-evidence questions in a new learning action", () => {
    const output = build({ ...ownedInput(), learningObjects: [learningObject(ownerObject, ownerKnowledge, "needs_review", "weak_evidence")] });
    expect(output.primaryAction).toMatchObject({ kind: "approve_questions", courseId: ownerCourse });
    expect(output.coverage[0]?.groundedApprovedCount).toBe(0);
  });

  it("keeps a completed session outcome, scheduled due date, and quality counts independently displayable", () => {
    const output = build({
      ...ownedInput(),
      sessions: [{ id: id("31"), courseId: ownerCourse, status: "completed", startedAt: "2026-07-13T02:00:00.000Z", endedAt: "2026-07-13T02:05:00.000Z", actualMinutes: 5, plannedMinutes: 5, totalItems: 2, completedItems: 2, cardsReviewed: 2, againCount: 1, hardCount: 0, goodCount: 1, easyCount: 0 }],
      states: [{ learningObjectId: ownerObject, dueAt: "2026-07-14T03:00:00.000Z", reviewCount: 1 }],
      logs: [{ learningObjectId: ownerObject, rating: "again", reviewedAt: now.toISOString() }],
      feedback: [{ courseId: ownerCourse, feedbackType: "ambiguous_question" }],
    });
    expect(output.recentSessions[0]).toMatchObject({ cardsReviewed: 2, againCount: 1, nextReviewAt: "2026-07-14T03:00:00.000Z" });
    expect(output.coverage[0]).toMatchObject({ againCount: 1, reviewScheduledCount: 1 });
    expect(output.quality?.userFeedbackCount).toBe(1);
  });
});

function build(input: DashboardBuildInput) { return buildActionableDashboard(input); }
function ownedInput(): DashboardBuildInput { return input(ownerCourse, ownerKnowledge, ownerObject, "所有者教材"); }
function otherInput(): DashboardBuildInput { return input(otherCourse, otherKnowledge, otherObject, "他ユーザー教材"); }
function input(courseId: string, knowledgeId: string, objectId: string, title: string): DashboardBuildInput { return { now, timezone: "Asia/Tokyo", courses: [{ id: courseId, title, subject: "医学", examDate: null, dailyStudyMinutes: 20 }], knowledgeItems: [{ id: knowledgeId, courseId, title: "章", hierarchyPath: ["章"], status: "approved" }], learningObjects: [learningObject(objectId, knowledgeId, "approved", "grounded")], states: [], logs: [], feedback: [], sessions: [], prescriptions: new Map() }; }
function learningObject(idValue: string, knowledgeItemId: string, status: string, groundingStatus: string) { return { id: idValue, knowledgeItemId, status, groundingStatus, importance: "essential" }; }
function id(value: string): string { return `00000000-0000-4000-8000-${value.padStart(12, "0")}`; }
