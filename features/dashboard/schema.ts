import { z } from "zod";
import { dailyPrescriptionPlanStatusSchema, dailyPrescriptionSchema } from "@/features/prescription/schema";

export const dashboardBlockSchema = z.enum(["courses", "plan", "coverage", "quality", "sessions"]);
export type DashboardBlock = z.infer<typeof dashboardBlockSchema>;

export const dashboardPlanStatusCopy: Record<z.infer<typeof dailyPrescriptionPlanStatusSchema>, { label: string; description: string; icon: string }> = {
  on_track: { label: "予定どおり", description: "今日の利用可能時間に収まる学習量です。", icon: "check" },
  at_risk: { label: "少し調整が必要", description: "試験日や未消化の復習を考えると、計画の確認が必要です。", icon: "alert" },
  overloaded: { label: "負荷を調整しましょう", description: "今日の利用可能時間を超える見込みです。持ち越しを確認してください。", icon: "alert" },
  no_exam_date: { label: "通常復習モード", description: "試験日が未設定のため、復習期限を優先して提案しています。", icon: "clock" },
  completed: { label: "導入は完了しています", description: "今日の処方に含まれる問題は完了しています。", icon: "check" },
};

export const dashboardCourseSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  subject: z.string(),
  examDate: z.iso.date().nullable(),
  daysUntilExam: z.number().int().nullable(),
  dueCount: z.number().int().nonnegative(),
  overdueCount: z.number().int().nonnegative(),
  newCount: z.number().int().nonnegative(),
  essentialUnlearnedCount: z.number().int().nonnegative(),
  estimatedMinutes: z.number().int().nonnegative().nullable(),
  planStatus: dailyPrescriptionPlanStatusSchema.nullable(),
  hasPrescription: z.boolean(),
  isRecommended: z.boolean(),
});

export const dashboardCoverageSchema = z.object({
  courseId: z.uuid(),
  chapter: z.string().min(1),
  knowledgeItemCount: z.number().int().nonnegative(),
  learningObjectCount: z.number().int().nonnegative(),
  groundedApprovedCount: z.number().int().nonnegative(),
  unlearnedCount: z.number().int().nonnegative(),
  startedCount: z.number().int().nonnegative(),
  reviewScheduledCount: z.number().int().nonnegative(),
  overdueCount: z.number().int().nonnegative(),
  needsReviewCount: z.number().int().nonnegative(),
  noLearningObjectCount: z.number().int().nonnegative(),
  goodEasyCount: z.number().int().nonnegative(),
  againCount: z.number().int().nonnegative(),
});

export const dashboardQualitySchema = z.object({
  courseId: z.uuid(),
  totalLearningObjects: z.number().int().nonnegative(),
  approvedGroundedCount: z.number().int().nonnegative(),
  needsReviewCount: z.number().int().nonnegative(),
  weakEvidenceCount: z.number().int().nonnegative(),
  ambiguousAnswerCount: z.number().int().nonnegative(),
  pageMismatchCount: z.number().int().nonnegative(),
  missingSourceCount: z.number().int().nonnegative(),
  duplicateCandidateCount: z.number().int().nonnegative(),
  answerLeakCount: z.number().int().nonnegative(),
  userFeedbackCount: z.number().int().nonnegative(),
  wrongFeedbackCount: z.number().int().nonnegative(),
  duplicateFeedbackCount: z.number().int().nonnegative(),
  ambiguousFeedbackCount: z.number().int().nonnegative(),
  unapprovedCount: z.number().int().nonnegative(),
});

export const dashboardSessionSchema = z.object({
  id: z.uuid(),
  courseId: z.uuid().nullable(),
  courseTitle: z.string().nullable(),
  status: z.enum(["active", "paused", "completed", "abandoned"]),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  actualMinutes: z.number().int().nullable(),
  plannedMinutes: z.number().int(),
  totalItems: z.number().int(),
  completedItems: z.number().int(),
  cardsReviewed: z.number().int(),
  againCount: z.number().int(),
  hardCount: z.number().int(),
  goodCount: z.number().int(),
  easyCount: z.number().int(),
  nextReviewAt: z.string().nullable(),
});

export const dashboardPrimaryActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("resume"), courseId: z.uuid().nullable(), sessionId: z.uuid(), title: z.string(), description: z.string() }),
  z.object({ kind: z.literal("start_prescription"), courseId: z.uuid(), prescriptionId: z.uuid(), title: z.string(), description: z.string() }),
  z.object({ kind: z.literal("create_plan"), courseId: z.uuid(), title: z.string(), description: z.string() }),
  z.object({ kind: z.literal("approve_questions"), courseId: z.uuid(), title: z.string(), description: z.string() }),
  z.object({ kind: z.literal("view_materials"), courseId: z.uuid(), title: z.string(), description: z.string() }),
  z.object({ kind: z.literal("generate_questions"), courseId: z.uuid(), title: z.string(), description: z.string() }),
  z.object({ kind: z.literal("upload_pdf"), title: z.string(), description: z.string() }),
]);

export const actionableDashboardSchema = z.object({
  timezone: z.string().min(1),
  generatedAt: z.string(),
  selectedCourseId: z.uuid().nullable(),
  courses: z.array(dashboardCourseSchema),
  primaryAction: dashboardPrimaryActionSchema,
  prescription: dailyPrescriptionSchema.nullable(),
  coverage: z.array(dashboardCoverageSchema),
  quality: dashboardQualitySchema.nullable(),
  recentSessions: z.array(dashboardSessionSchema).max(12),
  partialErrors: z.array(z.object({ block: dashboardBlockSchema, message: z.string().min(1) })),
});

export type ActionableDashboard = z.infer<typeof actionableDashboardSchema>;
