import { describe, expect, it } from "vitest";
import { judgeAnswer } from "@/features/review/answer";
import { scheduleReview, toPersistedCard } from "@/features/review/fsrs";
import { rankReviewQueue } from "@/features/review/queue";
import type {
  ApprovedLearningObject,
  ReviewRating,
  StoredReviewState,
  StudySessionMode,
} from "@/features/review/types";

const userA = "10000000-0000-4000-8000-000000000001";
const userB = "10000000-0000-4000-8000-000000000002";
const now = new Date("2026-07-12T03:00:00.000Z");

describe("review session pipeline integration", () => {
  it("creates a due queue, updates FSRS state, appends logs, and completes a session", () => {
    const service = new MemoryStudyService();
    const first = learningObject("20000000-0000-4000-8000-000000000001", "カルシウム製剤", "essential");
    const future = learningObject("20000000-0000-4000-8000-000000000002", "インスリン", "important");
    service.addObject(userA, first);
    service.addObject(userA, future, reviewState(userA, future.id, "2026-07-20T03:00:00.000Z"));

    const session = service.createSession(userA, "today", now);
    expect(session.items.map((item) => item.learningObjectId)).toEqual([first.id]);

    const result = service.review({
      userId: userA,
      sessionId: session.id,
      itemId: session.items[0]?.id ?? "missing",
      rating: "good",
      userAnswer: "Ca 製剤",
      responseTimeMs: 20_000,
      idempotencyKey: "30000000-0000-4000-8000-000000000001",
      reviewedAt: now,
    });
    service.finish(userA, session.id);

    expect(result.automaticJudgement).toBe(true);
    expect(service.states.get(`${userA}:${first.id}`)).toMatchObject({ reviewCount: 1, reps: 1, averageResponseTimeMs: 20_000 });
    expect(service.logs).toHaveLength(1);
    expect(service.logs[0]).toMatchObject({ previousState: "new", rating: "good", automaticJudgement: true });
    expect(service.sessions.get(session.id)).toMatchObject({ status: "completed", completedItems: 1, cardsReviewed: 1, cardsCorrect: 1 });
  });

  it("updates an existing state, keeps logs append-only, and makes retries idempotent", () => {
    const service = new MemoryStudyService();
    const object = learningObject("20000000-0000-4000-8000-000000000011", "カルシウム製剤", "essential");
    service.addObject(userA, object, reviewState(userA, object.id, "2026-07-11T03:00:00.000Z"));
    const session = service.createSession(userA, "review", now);
    const input = {
      userId: userA,
      sessionId: session.id,
      itemId: session.items[0]?.id ?? "missing",
      rating: "again" as const,
      userAnswer: "不明",
      responseTimeMs: 40_000,
      idempotencyKey: "30000000-0000-4000-8000-000000000011",
      reviewedAt: now,
    };

    const firstResult = service.review(input);
    const retryResult = service.review(input);
    const state = service.states.get(`${userA}:${object.id}`);

    expect(retryResult).toEqual(firstResult);
    expect(service.logs).toHaveLength(1);
    expect(state).toMatchObject({ reviewCount: 4, reps: 4, lapses: 2, fsrsState: "relearning" });
    expect(state?.averageResponseTimeMs).toBe(32_500);
    expect(service.sessions.get(session.id)).toMatchObject({ completedItems: 1, cardsReviewed: 1, cardsForgotten: 1 });
  });

  it("persists independent review results for Again, Hard, Good, and Easy", () => {
    const service = new MemoryStudyService();
    const ratings = ["again", "hard", "good", "easy"] as const;

    for (const [index, rating] of ratings.entries()) {
      const object = learningObject(`20000000-0000-4000-8000-00000000010${index}`, "カルシウム製剤", "essential");
      const original = reviewState(userA, object.id, "2026-07-11T03:00:00.000Z");
      service.addObject(userA, object, original);
      const session = service.createSession(userA, "review", now);
      const item = session.items.find((candidate) => candidate.learningObjectId === object.id);
      if (!item) throw new Error("session item missing");

      const result = service.review({
        userId: userA,
        sessionId: session.id,
        itemId: item.id,
        rating,
        userAnswer: "カルシウム製剤",
        responseTimeMs: 10_000 + index,
        idempotencyKey: `30000000-0000-4000-8000-00000000010${index}`,
        reviewedAt: now,
      });
      const state = service.states.get(`${userA}:${object.id}`);
      const log = service.logs.find((entry) => entry.learningObjectId === object.id);

      expect(result.nextDueAt).not.toBe(original.dueAt);
      expect(state).toMatchObject({ reviewCount: original.reviewCount + 1, reps: original.reps + 1 });
      expect(state?.stability).toBeGreaterThan(0);
      expect(state?.difficulty).toBeGreaterThan(0);
      expect(state?.lapses).toBe(original.lapses + (rating === "again" ? 1 : 0));
      expect(log).toMatchObject({
        rating,
        previousState: original.fsrsState,
        previousDueAt: original.dueAt,
        nextDueAt: result.nextDueAt,
        responseTimeMs: 10_000 + index,
      });
    }

    expect(service.logs).toHaveLength(4);
  });

  it("rejects access to another user's objects and sessions", () => {
    const service = new MemoryStudyService();
    const object = learningObject("20000000-0000-4000-8000-000000000021", "カルシウム製剤", "essential");
    service.addObject(userA, object);
    const session = service.createSession(userA, "today", now);

    expect(() => service.createSession(userB, "today", now)).toThrow("学習対象がありません");
    expect(() => service.review({
      userId: userB,
      sessionId: session.id,
      itemId: session.items[0]?.id ?? "missing",
      rating: "good",
      userAnswer: "カルシウム製剤",
      responseTimeMs: 10_000,
      idempotencyKey: "30000000-0000-4000-8000-000000000021",
      reviewedAt: now,
    })).toThrow("セッションが見つかりません");
  });
});

type SessionItem = { id: string; learningObjectId: string; completed: boolean };
type MemorySession = {
  id: string;
  ownerId: string;
  status: "active" | "completed";
  items: SessionItem[];
  completedItems: number;
  cardsReviewed: number;
  cardsCorrect: number;
  cardsForgotten: number;
};
type MemoryLog = {
  userId: string;
  idempotencyKey: string;
  learningObjectId: string;
  rating: ReviewRating;
  automaticJudgement: boolean;
  previousState: StoredReviewState["fsrsState"];
  previousDueAt: string;
  nextState: StoredReviewState["fsrsState"];
  nextDueAt: string;
  scheduledDays: number;
  responseTimeMs: number;
};

class MemoryStudyService {
  readonly objects = new Map<string, { ownerId: string; object: ApprovedLearningObject }>();
  readonly states = new Map<string, StoredReviewState>();
  readonly sessions = new Map<string, MemorySession>();
  readonly logs: MemoryLog[] = [];

  addObject(ownerId: string, object: ApprovedLearningObject, state?: StoredReviewState) {
    this.objects.set(object.id, { ownerId, object });
    if (state) this.states.set(`${ownerId}:${object.id}`, state);
  }

  createSession(userId: string, mode: StudySessionMode, at: Date): MemorySession {
    const candidates = [...this.objects.values()].filter((entry) => entry.ownerId === userId).map(({ object }) => {
      const state = this.states.get(`${userId}:${object.id}`) ?? null;
      return { object, state, isDue: state === null || new Date(state.dueAt) <= at, isOverdue: false };
    });
    const ranked = rankReviewQueue(candidates, mode, at);
    if (ranked.length === 0) throw new Error("学習対象がありません");
    const session: MemorySession = {
      id: crypto.randomUUID(), ownerId: userId, status: "active",
      items: ranked.map((item) => ({ id: crypto.randomUUID(), learningObjectId: item.object.id, completed: false })),
      completedItems: 0, cardsReviewed: 0, cardsCorrect: 0, cardsForgotten: 0,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  review(input: {
    userId: string;
    sessionId: string;
    itemId: string;
    rating: ReviewRating;
    userAnswer: string;
    responseTimeMs: number;
    idempotencyKey: string;
    reviewedAt: Date;
  }) {
    const existing = this.logs.find((log) => log.userId === input.userId && log.idempotencyKey === input.idempotencyKey);
    if (existing) return resultFromLog(existing);
    const session = this.sessions.get(input.sessionId);
    if (!session || session.ownerId !== input.userId) throw new Error("セッションが見つかりません");
    const item = session.items.find((candidate) => candidate.id === input.itemId && !candidate.completed);
    const owned = item ? this.objects.get(item.learningObjectId) : undefined;
    if (!item || !owned || owned.ownerId !== input.userId) throw new Error("問題が見つかりません");
    const previous = this.states.get(`${input.userId}:${owned.object.id}`) ?? null;
    const automatic = judgeAnswer(input.userAnswer, owned.object.answer, owned.object.acceptedAnswers);
    const scheduled = scheduleReview(previous, input.rating, input.reviewedAt);
    const card = toPersistedCard(scheduled.card);
    const previousCount = previous?.reviewCount ?? 0;
    const averageResponseTimeMs = Math.round(
      (((previous?.averageResponseTimeMs ?? 0) * previousCount) + input.responseTimeMs) / (previousCount + 1),
    );
    this.states.set(`${input.userId}:${owned.object.id}`, {
      id: previous?.id ?? crypto.randomUUID(), userId: input.userId, learningObjectId: owned.object.id,
      ...card, retrievability: scheduled.retrievability, reviewCount: previousCount + 1, averageResponseTimeMs,
    });
    const log: MemoryLog = {
      userId: input.userId, idempotencyKey: input.idempotencyKey, learningObjectId: owned.object.id,
      rating: input.rating, automaticJudgement: automatic.correct, previousState: previous?.fsrsState ?? "new",
      previousDueAt: previous?.dueAt ?? input.reviewedAt.toISOString(), nextState: card.fsrsState,
      nextDueAt: card.dueAt, scheduledDays: card.scheduledDays, responseTimeMs: input.responseTimeMs,
    };
    this.logs.push(log);
    item.completed = true;
    session.completedItems += 1;
    session.cardsReviewed += 1;
    session.cardsCorrect += automatic.correct ? 1 : 0;
    session.cardsForgotten += input.rating === "again" ? 1 : 0;
    return resultFromLog(log);
  }

  finish(userId: string, sessionId: string) {
    const session = this.sessions.get(sessionId);
    if (!session || session.ownerId !== userId) throw new Error("セッションが見つかりません");
    if (session.completedItems !== session.items.length) throw new Error("未回答の問題があります");
    session.status = "completed";
  }
}

function resultFromLog(log: MemoryLog) {
  return {
    automaticJudgement: log.automaticJudgement,
    nextDueAt: log.nextDueAt,
    nextState: log.nextState,
    scheduledDays: log.scheduledDays,
  };
}

function learningObject(id: string, answer: string, importance: ApprovedLearningObject["importance"]): ApprovedLearningObject {
  return {
    id, courseId: "40000000-0000-4000-8000-000000000001", courseTitle: "救急医学",
    sourceDocumentId: "50000000-0000-4000-8000-000000000001", sourceFilename: "emergency.pdf", type: "atomic_qa",
    prompt: `${answer}を答える`, answer, acceptedAnswers: answer === "カルシウム製剤" ? ["Ca製剤"] : [],
    explanation: "PDF根拠に基づく解説", hint: null, misconception: null, importance,
    sourcePageStart: 8, sourcePageEnd: 8, sourceExcerpt: `まず${answer}を投与する。`,
  };
}

function reviewState(userId: string, learningObjectId: string, dueAt: string): StoredReviewState {
  return {
    id: crypto.randomUUID(), userId, learningObjectId, fsrsState: "review", dueAt,
    stability: 10, difficulty: 5, retrievability: 0.9, lastReviewedAt: "2026-07-02T03:00:00.000Z",
    scheduledDays: 10, elapsedDays: 10, learningSteps: 0, reps: 3, lapses: 1,
    reviewCount: 3, averageResponseTimeMs: 30_000,
  };
}
