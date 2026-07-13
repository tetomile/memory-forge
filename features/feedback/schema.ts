import { z } from "zod";
import { groundingStatusSchema } from "@/features/grounding/quality";
import {
  learningObjectStatusSchema,
  learningObjectTypeSchema,
} from "@/features/learning/schema";

export const learningObjectFeedbackTypeSchema = z.enum([
  "good_question",
  "exam_important",
  "too_easy",
  "too_hard",
  "too_detailed",
  "exam_unimportant",
  "ambiguous",
  "weak_evidence",
  "wrong",
  "duplicate",
]);

export const learningObjectFeedbackSourceContextSchema = z.enum([
  "review_screen",
  "learning_session",
  "answer_reveal",
  "question_detail",
  "question_list",
]);

export const feedbackOptionalCommentSchema = z.string().trim().max(1000);

export const learningObjectFeedbackSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  learningObjectId: z.uuid(),
  feedbackType: learningObjectFeedbackTypeSchema,
  optionalComment: feedbackOptionalCommentSchema,
  sourceContext: learningObjectFeedbackSourceContextSchema,
  studySessionId: z.uuid().nullable(),
  reviewLogId: z.uuid().nullable(),
  courseId: z.uuid(),
  learningObjectType: learningObjectTypeSchema,
  learningObjectStatus: learningObjectStatusSchema,
  groundingStatus: groundingStatusSchema,
  userEdited: z.boolean(),
  generationItemId: z.uuid().nullable(),
  courseStudyProfileVersion: z.number().int().positive().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type LearningObjectFeedback = z.infer<typeof learningObjectFeedbackSchema>;
export type LearningObjectFeedbackType = z.infer<typeof learningObjectFeedbackTypeSchema>;
export type LearningObjectFeedbackSourceContext = z.infer<typeof learningObjectFeedbackSourceContextSchema>;

export const learningObjectFeedbackTypeLabel: Record<LearningObjectFeedbackType, string> = {
  good_question: "良い問題",
  exam_important: "試験で重要",
  too_easy: "簡単すぎる",
  too_hard: "難しすぎる",
  too_detailed: "細かすぎる",
  exam_unimportant: "試験には不要",
  ambiguous: "曖昧",
  weak_evidence: "根拠が弱い",
  wrong: "内容に誤りがある",
  duplicate: "重複している",
};

export type LearningObjectFeedbackGroup = "positive" | "difficulty" | "quality";

export function learningObjectFeedbackGroup(type: LearningObjectFeedbackType): LearningObjectFeedbackGroup {
  if (type === "good_question" || type === "exam_important") return "positive";
  if (type === "too_easy" || type === "too_hard" || type === "too_detailed" || type === "exam_unimportant") return "difficulty";
  return "quality";
}

export function isGroundingRelatedFeedback(type: LearningObjectFeedbackType): boolean {
  return type === "weak_evidence" || type === "wrong" || type === "ambiguous" || type === "duplicate";
}

export function nextFeedbackToggleState(
  activeTypes: readonly LearningObjectFeedbackType[],
  type: LearningObjectFeedbackType,
): boolean {
  return !activeTypes.includes(type);
}

export type FeedbackMetricRecord = Pick<
  LearningObjectFeedback,
  "feedbackType" | "sourceContext" | "learningObjectType" | "learningObjectStatus" | "groundingStatus" | "userEdited"
>;

export type FeedbackMetricGrouping = {
  total: number;
  byFeedbackType: Partial<Record<LearningObjectFeedbackType, number>>;
  bySourceContext: Partial<Record<LearningObjectFeedbackSourceContext, number>>;
  byLearningObjectType: Partial<Record<z.infer<typeof learningObjectTypeSchema>, number>>;
  byGroundingStatus: Partial<Record<z.infer<typeof groundingStatusSchema>, number>>;
  byLearningObjectStatus: Partial<Record<z.infer<typeof learningObjectStatusSchema>, number>>;
  byUserEdited: { edited: number; notEdited: number };
};

export function groupFeedbackMetrics(records: readonly FeedbackMetricRecord[]): FeedbackMetricGrouping {
  const grouping: FeedbackMetricGrouping = {
    total: records.length,
    byFeedbackType: {},
    bySourceContext: {},
    byLearningObjectType: {},
    byGroundingStatus: {},
    byLearningObjectStatus: {},
    byUserEdited: { edited: 0, notEdited: 0 },
  };
  for (const record of records) {
    grouping.byFeedbackType[record.feedbackType] = (grouping.byFeedbackType[record.feedbackType] ?? 0) + 1;
    grouping.bySourceContext[record.sourceContext] = (grouping.bySourceContext[record.sourceContext] ?? 0) + 1;
    grouping.byLearningObjectType[record.learningObjectType] = (grouping.byLearningObjectType[record.learningObjectType] ?? 0) + 1;
    grouping.byGroundingStatus[record.groundingStatus] = (grouping.byGroundingStatus[record.groundingStatus] ?? 0) + 1;
    grouping.byLearningObjectStatus[record.learningObjectStatus] = (grouping.byLearningObjectStatus[record.learningObjectStatus] ?? 0) + 1;
    if (record.userEdited) grouping.byUserEdited.edited += 1;
    else grouping.byUserEdited.notEdited += 1;
  }
  return grouping;
}
