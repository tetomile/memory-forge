import { describe, expect, it } from "vitest";
import { Rating } from "ts-fsrs";
import { cardFromReviewState, scheduleReview, toFsrsRating, toPersistedCard } from "@/features/review/fsrs";
import type { StoredReviewState } from "@/features/review/types";

const reviewedAt = new Date("2026-07-12T03:00:00.000Z");

describe("FSRS adapter", () => {
  it("maps the four explicit learner ratings to ts-fsrs grades", () => {
    expect(toFsrsRating("again")).toBe(Rating.Again);
    expect(toFsrsRating("hard")).toBe(Rating.Hard);
    expect(toFsrsRating("good")).toBe(Rating.Good);
    expect(toFsrsRating("easy")).toBe(Rating.Easy);
  });

  it("creates the first review state with a future due and all persisted FSRS fields", () => {
    const scheduled = scheduleReview(null, "good", reviewedAt);
    const persisted = toPersistedCard(scheduled.card);

    expect(new Date(persisted.dueAt).getTime()).toBeGreaterThan(reviewedAt.getTime());
    expect(persisted.reps).toBe(1);
    expect(persisted.stability).toBeGreaterThan(0);
    expect(persisted.difficulty).toBeGreaterThan(0);
    expect(persisted.lastReviewedAt).toBe(reviewedAt.toISOString());
    expect(scheduled.retrievability).toBeGreaterThanOrEqual(0);
    expect(scheduled.retrievability).toBeLessThanOrEqual(1);
  });

  it("updates a review card for each learner rating without fixed intervals", () => {
    for (const rating of ["again", "hard", "good", "easy"] as const) {
      const state = existingReviewState();
      const scheduled = scheduleReview(state, rating, reviewedAt);
      const persisted = toPersistedCard(scheduled.card);

      expect(new Date(persisted.dueAt).getTime()).toBeGreaterThan(reviewedAt.getTime());
      expect(persisted.dueAt).not.toBe(state.dueAt);
      expect(persisted.stability).toBeGreaterThan(0);
      expect(persisted.difficulty).toBeGreaterThan(0);
      expect(persisted.lastReviewedAt).toBe(reviewedAt.toISOString());
      expect(persisted.reps).toBe(state.reps + 1);
      expect(persisted.lapses).toBe(state.lapses + (rating === "again" ? 1 : 0));
      expect(persisted.scheduledDays).toBeGreaterThanOrEqual(0);
    }
  });

  it("round-trips an existing state and lets FSRS update due, lapses, and relearning", () => {
    const state = existingReviewState();
    const card = cardFromReviewState(state);
    expect(card).toMatchObject({
      stability: 10,
      difficulty: 5,
      scheduled_days: 10,
      elapsed_days: 10,
      learning_steps: 0,
      reps: 5,
      lapses: 1,
    });

    const scheduled = scheduleReview(state, "again", reviewedAt);
    const persisted = toPersistedCard(scheduled.card);
    expect(persisted.fsrsState).toBe("relearning");
    expect(persisted.lapses).toBe(2);
    expect(persisted.reps).toBe(6);
    expect(persisted.dueAt).not.toBe(state.dueAt);
    expect(new Date(persisted.dueAt).getTime()).toBeGreaterThan(reviewedAt.getTime());
  });
});

function existingReviewState(): StoredReviewState {
  return {
    id: "10000000-0000-4000-8000-000000000001",
    userId: "20000000-0000-4000-8000-000000000001",
    learningObjectId: "30000000-0000-4000-8000-000000000001",
    fsrsState: "review",
    dueAt: "2026-07-12T02:00:00.000Z",
    stability: 10,
    difficulty: 5,
    retrievability: 0.9,
    lastReviewedAt: "2026-07-02T03:00:00.000Z",
    scheduledDays: 10,
    elapsedDays: 10,
    learningSteps: 0,
    reps: 5,
    lapses: 1,
    reviewCount: 5,
    averageResponseTimeMs: 30_000,
  };
}
