import { z } from "zod";
import { medicalExamTypeSchema, learnerLevelSchema, learningModeSchema, generationPreferenceSchema } from "@/features/course-profile/schema";
import { groundingStatusSchema } from "@/features/grounding/quality";
import { learningObjectTypeSchema } from "@/features/learning/schema";
import { knowledgeCategorySchema, knowledgeImportanceSchema } from "@/features/knowledge/schema";
import type { MedicalTaxonomyPrescriptionSignal } from "@/features/medical-taxonomy/prescription";
import type { AdaptiveRecallRepairCandidate } from "@/features/recall-repair/adaptive";

export const DAILY_PRESCRIPTION_ALGORITHM_VERSION = "p6-p1-01-v2-adaptive-recall-repair";

export const dailyPrescriptionPlanStatusSchema = z.enum([
  "on_track",
  "at_risk",
  "overloaded",
  "no_exam_date",
  "completed",
]);

export const dailyPrescriptionQueueTypeSchema = z.enum([
  "overdue_review",
  "due_review",
  "new_learning",
  "recall_repair_follow_up",
]);

export const dailyPrescriptionReasonCodeSchema = z.enum([
  "overdue",
  "due_today",
  "essential",
  "important",
  "repeated_again",
  "high_lapse_count",
  "slow_response",
  "low_retrievability",
  "exam_soon",
  "chapter_undercovered",
  "new_item_needed",
  "prerequisite",
  "carryover_from_previous_plan",
  "recall_repair_follow_up",
]);

export const dailyPrescriptionReasonLabel: Record<z.infer<typeof dailyPrescriptionReasonCodeSchema>, string> = {
  overdue: "復習期限を過ぎています",
  due_today: "今日が復習予定です",
  essential: "重要度が必須です",
  important: "重要度が高いです",
  repeated_again: "過去のAgainが多いです",
  high_lapse_count: "忘却回数が多いです",
  slow_response: "回答に時間がかかっています",
  low_retrievability: "想起しにくい状態です",
  exam_soon: "試験日が近づいています",
  chapter_undercovered: "この章の未学習率が高いです",
  new_item_needed: "今日の残り時間で導入できます",
  prerequisite: "前提となる知識です",
  carryover_from_previous_plan: "前回の計画から持ち越しです",
  recall_repair_follow_up: "誤答を補強した内容を再確認します",
};

export const adaptiveRecallRepairFollowUpPolicySchema = z.enum([
  "exam_0_2_hours",
  "exam_0_2_next_day",
  "exam_3_7_next_day",
  "exam_3_7_day_3",
  "exam_8_plus_next_day",
  "exam_8_plus_day_7",
  "fsrs_due",
]);

export const dailyPrescriptionItemSchema = z.object({
  learningObjectId: z.uuid(),
  queueType: dailyPrescriptionQueueTypeSchema,
  order: z.number().int().positive(),
  estimatedSeconds: z.number().int().positive(),
  reasonCodes: z.array(dailyPrescriptionReasonCodeSchema).min(1),
  dueAt: z.string().nullable(),
  overdueSeconds: z.number().int().nonnegative(),
  importance: knowledgeImportanceSchema,
  knowledgeItemId: z.uuid(),
  chapter: z.string(),
  isNew: z.boolean(),
  recallRepairId: z.uuid().nullable().optional(),
  recallRepairTargetDate: z.iso.date().nullable().optional(),
  recallRepairNotBeforeAt: z.string().datetime().nullable().optional(),
  recallRepairPolicy: adaptiveRecallRepairFollowUpPolicySchema.nullable().optional(),
  completedAt: z.string().nullable().optional(),
});

export const dailyPrescriptionForecastSchema = z.object({
  date: z.iso.date(),
  dueReviewCount: z.number().int().nonnegative(),
  estimatedReviewMinutes: z.number().int().nonnegative(),
  expectedNewCount: z.number().int().nonnegative(),
  expectedTotalMinutes: z.number().int().nonnegative(),
  isApproximation: z.boolean(),
});

export const dailyPrescriptionPriorityTopicSchema = z.object({
  chapter: z.string(),
  itemCount: z.number().int().positive(),
});

export const dailyPrescriptionOverloadSchema = z.object({
  deferredDueCount: z.number().int().nonnegative(),
  additionalMinutesSuggested: z.number().int().nonnegative(),
  essentialImportantNewCount: z.number().int().nonnegative(),
  message: z.string(),
}).nullable();

export const dailyPrescriptionSchema = z.object({
  id: z.uuid().optional(),
  prescriptionDate: z.iso.date(),
  timezone: z.string().min(1).max(80),
  courseId: z.uuid(),
  profileVersion: z.number().int().nonnegative(),
  examDate: z.iso.date().nullable(),
  daysUntilExam: z.number().int().nullable(),
  dailyStudyMinutes: z.number().int().min(1).max(720),
  planStatus: dailyPrescriptionPlanStatusSchema,
  dueCount: z.number().int().nonnegative(),
  overdueCount: z.number().int().nonnegative(),
  newCount: z.number().int().nonnegative(),
  deferredDueCount: z.number().int().nonnegative(),
  estimatedMinutes: z.number().int().nonnegative(),
  estimatedTotalAvailableMinutes: z.number().int().min(1).max(720),
  priorityTopics: z.array(dailyPrescriptionPriorityTopicSchema),
  sevenDayForecast: z.array(dailyPrescriptionForecastSchema).length(7),
  items: z.array(dailyPrescriptionItemSchema),
  generatedAt: z.string(),
  algorithmVersion: z.string().min(1).max(80),
  completedItemCount: z.number().int().nonnegative().optional(),
  completionRate: z.number().min(0).max(1).optional(),
  overload: dailyPrescriptionOverloadSchema,
});

export type DailyPrescription = z.infer<typeof dailyPrescriptionSchema>;
export type DailyPrescriptionItem = z.infer<typeof dailyPrescriptionItemSchema>;
export type DailyPrescriptionPlanStatus = z.infer<typeof dailyPrescriptionPlanStatusSchema>;
export type DailyPrescriptionReasonCode = z.infer<typeof dailyPrescriptionReasonCodeSchema>;
export type DailyPrescriptionQueueType = z.infer<typeof dailyPrescriptionQueueTypeSchema>;

export type PrescriptionProfile = {
  courseId: string;
  profileVersion: number;
  learningMode: z.infer<typeof learningModeSchema>;
  examType: z.infer<typeof medicalExamTypeSchema>;
  learnerLevel: z.infer<typeof learnerLevelSchema>;
  examDate: string | null;
  dailyStudyMinutes: number;
  goal: string;
  generationPreference: z.infer<typeof generationPreferenceSchema>;
  timezone: string;
};

export type PrescriptionReviewState = {
  dueAt: string;
  retrievability: number;
  difficulty: number;
  stability: number;
  lapses: number;
  reviewCount: number;
  lastReviewedAt: string | null;
  averageResponseTimeMs: number;
};

export type PrescriptionHistory = {
  againCount: number;
  hardCount: number;
  hintCount: number;
};

export type PrescriptionCandidate = {
  learningObjectId: string;
  knowledgeItemId: string;
  type: z.infer<typeof learningObjectTypeSchema>;
  importance: z.infer<typeof knowledgeImportanceSchema>;
  category: z.infer<typeof knowledgeCategorySchema>;
  chapter: string;
  groundingStatus: z.infer<typeof groundingStatusSchema>;
  isPrerequisite: boolean;
  state: PrescriptionReviewState | null;
  history: PrescriptionHistory;
  medicalTaxonomy?: readonly MedicalTaxonomyPrescriptionSignal[];
};

export type DailyPrescriptionInput = {
  now: Date;
  profile: PrescriptionProfile;
  candidates: readonly PrescriptionCandidate[];
  previousDeferredObjectIds?: readonly string[];
  adaptiveRecallRepairCandidates?: readonly AdaptiveRecallRepairCandidate[];
};

export const prescriptionRequestSchema = z.object({
  courseId: z.uuid(),
});
