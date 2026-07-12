import { createEmptyCard, fsrs, Rating, State, type Card, type Grade } from "ts-fsrs";
import type { FsrsState, ReviewRating, StoredReviewState } from "@/features/review/types";

const scheduler = fsrs({ enable_fuzz: false });

const ratingMap: Readonly<Record<ReviewRating, Grade>> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

const stateMap: Readonly<Record<FsrsState, State>> = {
  new: State.New,
  learning: State.Learning,
  review: State.Review,
  relearning: State.Relearning,
};

const persistedStateMap: Readonly<Record<State, FsrsState>> = {
  [State.New]: "new",
  [State.Learning]: "learning",
  [State.Review]: "review",
  [State.Relearning]: "relearning",
};

export function toFsrsRating(rating: ReviewRating): Grade {
  return ratingMap[rating];
}

export type ScheduledReview = {
  card: Card;
  fsrsState: FsrsState;
  retrievability: number;
};

export function scheduleReview(
  state: StoredReviewState | null,
  rating: ReviewRating,
  reviewedAt: Date,
): ScheduledReview {
  const card = state ? cardFromReviewState(state) : createEmptyCard(reviewedAt);
  const next = scheduler.next(card, reviewedAt, toFsrsRating(rating)).card;
  return {
    card: next,
    fsrsState: persistedStateMap[next.state],
    retrievability: scheduler.get_retrievability(next, reviewedAt, false),
  };
}

export function cardFromReviewState(state: StoredReviewState): Card {
  return {
    due: new Date(state.dueAt),
    stability: state.stability,
    difficulty: state.difficulty,
    elapsed_days: state.elapsedDays,
    scheduled_days: state.scheduledDays,
    learning_steps: state.learningSteps,
    reps: state.reps,
    lapses: state.lapses,
    state: stateMap[state.fsrsState],
    ...(state.lastReviewedAt ? { last_review: new Date(state.lastReviewedAt) } : {}),
  };
}

export function toPersistedCard(card: Card): {
  fsrsState: FsrsState;
  dueAt: string;
  stability: number;
  difficulty: number;
  lastReviewedAt: string | null;
  scheduledDays: number;
  elapsedDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
} {
  return {
    fsrsState: persistedStateMap[card.state],
    dueAt: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    lastReviewedAt: card.last_review?.toISOString() ?? null,
    scheduledDays: card.scheduled_days,
    elapsedDays: card.elapsed_days,
    learningSteps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
  };
}
