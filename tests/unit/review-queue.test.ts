import { describe, expect, it } from "vitest";
import { estimateSessionItemCount, isOverdueInTimezone, rankReviewQueue, zonedDateKey } from "@/features/review/queue";
import type { ApprovedLearningObject, StoredReviewState } from "@/features/review/types";

const now = new Date("2026-07-13T00:00:00.000Z");

describe("review queue", () => {
  it("includes only new and due cards in today mode and ranks priority without changing FSRS fields", () => {
    const essential = candidate("essential-due", "essential", state("essential-due", "2026-07-12T00:00:00.000Z", 0));
    const lapsed = candidate("standard-lapsed", "standard", state("standard-lapsed", "2026-07-12T00:00:00.000Z", 4));
    const future = candidate("future", "essential", state("future", "2026-07-20T00:00:00.000Z", 0));
    const fresh = candidate("new", "standard", null);
    const ranked = rankReviewQueue([essential, lapsed, future, fresh], "today", now);

    expect(ranked.map((item) => item.object.prompt)).toEqual(["standard-lapsed", "essential-due", "new"]);
    expect(ranked.some((item) => item.object.prompt === "future")).toBe(false);
    expect(essential.state?.difficulty).toBe(5);
    expect(essential.state?.stability).toBe(10);
  });

  it("derives 5- and 10-minute queue limits from response history", () => {
    expect(estimateSessionItemCount(5, 45_000)).toBe(6);
    expect(estimateSessionItemCount(10, 45_000)).toBe(13);
    expect(estimateSessionItemCount(5, 10_000)).toBe(20);
    expect(estimateSessionItemCount(5, null)).toBe(6);
  });

  it("uses the learner timezone when deciding whether a due card crossed a calendar day", () => {
    const due = new Date("2026-07-12T14:30:00.000Z");
    const current = new Date("2026-07-12T15:30:00.000Z");
    expect(zonedDateKey(due, "Asia/Tokyo")).toBe("2026-07-12");
    expect(zonedDateKey(current, "Asia/Tokyo")).toBe("2026-07-13");
    expect(isOverdueInTimezone(due, current, "Asia/Tokyo")).toBe(true);
    expect(isOverdueInTimezone(due, current, "America/Los_Angeles")).toBe(false);
  });
});

function candidate(prompt: string, importance: ApprovedLearningObject["importance"], reviewState: StoredReviewState | null) {
  return { object: object(prompt, importance), state: reviewState, isDue: reviewState === null || new Date(reviewState.dueAt) <= now, isOverdue: false };
}

function object(prompt: string, importance: ApprovedLearningObject["importance"]): ApprovedLearningObject {
  return {
    id: crypto.randomUUID(), courseId: "10000000-0000-4000-8000-000000000001", courseTitle: "教材",
    sourceDocumentId: "20000000-0000-4000-8000-000000000001", sourceFilename: "source.pdf", type: "atomic_qa",
    prompt, answer: "答え", acceptedAnswers: [], explanation: "解説", hint: null, misconception: null, importance,
    sourcePageStart: 1, sourcePageEnd: 1, sourceExcerpt: "根拠",
  };
}

function state(label: string, dueAt: string, lapses: number): StoredReviewState {
  return {
    id: crypto.randomUUID(), userId: "30000000-0000-4000-8000-000000000001", learningObjectId: label,
    fsrsState: "review", dueAt, stability: 10, difficulty: 5, retrievability: 0.9,
    lastReviewedAt: "2026-07-01T00:00:00.000Z", scheduledDays: 10, elapsedDays: 10, learningSteps: 0,
    reps: 5, lapses, reviewCount: 5, averageResponseTimeMs: 30_000,
  };
}
