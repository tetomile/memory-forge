import type { LearningObjectType } from "@/features/learning/schema";
import type { KnowledgeImportance } from "@/features/knowledge/types";
import type { GroundingQualityFlag, GroundingStatus } from "@/features/grounding/quality";
import type { CauseEffectDirection } from "@/features/cause-effect/schema";
import type { ComparisonAxis, ComparisonDifference, ComparisonMode, ComparisonSimilarity } from "@/features/compare-contrast/schema";

export type ReviewRating = "again" | "hard" | "good" | "easy";
export type FsrsState = "new" | "learning" | "review" | "relearning";
export type StudySessionMode = "today" | "new" | "review" | "course" | "minutes_5" | "minutes_10";
export type StudySessionStatus = "active" | "paused" | "completed" | "abandoned";

export type StoredReviewState = {
  id: string;
  userId: string;
  learningObjectId: string;
  fsrsState: FsrsState;
  dueAt: string;
  stability: number;
  difficulty: number;
  retrievability: number;
  lastReviewedAt: string | null;
  scheduledDays: number;
  elapsedDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  reviewCount: number;
  averageResponseTimeMs: number;
};

export type ApprovedLearningObject = {
  id: string;
  /** Present when an object is rendered outside the normal session snapshot. */
  knowledgeItemId?: string;
  courseId: string;
  courseTitle: string;
  chapter?: string;
  sourceDocumentId: string;
  sourceFilename: string;
  type: LearningObjectType;
  causeEffectDirection?: CauseEffectDirection | null;
  cause?: string | null;
  effect?: string | null;
  comparisonMode?: ComparisonMode | null;
  subjectA?: string | null;
  subjectB?: string | null;
  comparisonAxes?: ComparisonAxis[];
  expectedSimilarities?: ComparisonSimilarity[];
  expectedDifferences?: ComparisonDifference[];
  prompt: string;
  answer: string;
  acceptedAnswers: string[];
  explanation: string;
  hint: string | null;
  misconception: string | null;
  importance: KnowledgeImportance;
  sourcePageStart: number;
  sourcePageEnd: number;
  sourceExcerpt: string;
  groundingStatus?: GroundingStatus;
  groundingFlags?: GroundingQualityFlag[];
  groundingCheckedAt?: string | null;
};

export type ReviewQueueItem = {
  object: ApprovedLearningObject;
  state: StoredReviewState | null;
  isDue: boolean;
  isOverdue: boolean;
  score: number;
};

export type StudySessionItem = ReviewQueueItem & {
  id: string;
  position: number;
  completedAt: string | null;
};

export type StudySession = {
  id: string;
  courseId: string | null;
  mode: StudySessionMode;
  status: StudySessionStatus;
  timezone: string;
  plannedMinutes: number;
  totalItems: number;
  completedItems: number;
  startedAt: string;
  endedAt: string | null;
  againCount: number;
  hardCount: number;
  goodCount: number;
  easyCount: number;
  cardsReviewed: number;
  cardsCorrect: number;
  cardsForgotten: number;
};

export type AnswerJudgement = {
  correct: boolean;
  matchedAnswer: string | null;
  normalizedUserAnswer: string;
};

export type ReviewSubmission = {
  sessionId: string;
  sessionItemId: string;
  learningObjectId: string;
  rating: ReviewRating;
  userAnswer: string;
  userCorrectedJudgement: boolean | null;
  responseTimeMs: number;
  confidenceLevel: number | null;
  hintUsed: boolean;
  idempotencyKey: string;
};
