import { z } from "zod";

export const ONBOARDING_VERSION = 1;

export const onboardingSelectedPathSchema = z.enum(["own_document", "sample_course"]);
export type OnboardingSelectedPath = z.infer<typeof onboardingSelectedPathSchema>;

export const onboardingStepSchema = z.enum([
  "welcome",
  "path_selection",
  "profile_setup",
  "course_ready",
  "document_uploaded",
  "document_processing",
  "document_processed",
  "verified_objects_ready",
  "first_study_ready",
  "recall_in_progress",
  "activated",
]);
export type OnboardingStep = z.infer<typeof onboardingStepSchema>;

export const onboardingStepCopy: Record<OnboardingStep, { label: string; summary: string }> = {
  welcome: { label: "はじめに", summary: "最初の学習を始める準備をします。" },
  path_selection: { label: "始め方を選ぶ", summary: "自分のPDFか準備済みデモ教材を選べます。" },
  profile_setup: { label: "学習条件を設定", summary: "学習目的、試験日、学習時間を設定します。" },
  course_ready: { label: "教材を用意", summary: "学習する教材を準備します。" },
  document_uploaded: { label: "PDFを追加", summary: "PDFは非公開の個人用Storageに保存されます。" },
  document_processing: { label: "PDFを確認中", summary: "ページ番号を保ったまま処理状況を確認します。" },
  document_processed: { label: "問題を準備", summary: "抽出済みの内容から問題を作成します。" },
  verified_objects_ready: { label: "問題を確認", summary: "根拠付きの問題を10件以上確認・承認します。" },
  first_study_ready: { label: "最初の学習", summary: "5分間の学習を始めます。" },
  recall_in_progress: { label: "想起を続ける", summary: "有効な想起を5回完了します。" },
  activated: { label: "最初の学習セット完了", summary: "復習スケジュールが開始されました。" },
};

export const activationStatusSchema = z.object({
  accountCreatedAt: z.string(),
  courseConfigured: z.boolean(),
  documentUploaded: z.boolean(),
  documentProcessed: z.boolean(),
  approvedGroundedCount: z.number().int().nonnegative(),
  recallAttemptCount: z.number().int().nonnegative(),
  activated: z.boolean(),
  activatedWithin24Hours: z.boolean(),
  activatedAt: z.string().nullable(),
  completedMilestones: z.array(z.string()),
  missingMilestones: z.array(z.string()),
  timeToFirstValueSeconds: z.number().int().nullable(),
  timeToActivationSeconds: z.number().int().nullable(),
});
export type ActivationStatus = z.infer<typeof activationStatusSchema>;

export const onboardingStateSchema = z.object({
  userId: z.uuid(),
  onboardingVersion: z.number().int().positive(),
  selectedPath: onboardingSelectedPathSchema.nullable(),
  lastStep: onboardingStepSchema,
  sampleCourseId: z.uuid().nullable(),
  startedAt: z.string().nullable(),
  dismissedAt: z.string().nullable(),
  resumedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type OnboardingState = z.infer<typeof onboardingStateSchema>;

export const onboardingActionSchema = z.enum(["start", "select_path", "view_step", "dismiss", "resume", "progress"]);
export const onboardingMutationSchema = z.object({
  action: onboardingActionSchema,
  selectedPath: onboardingSelectedPathSchema.nullable().optional(),
  lastStep: onboardingStepSchema.optional(),
  sampleCourseId: z.uuid().nullable().optional(),
}).strict().superRefine((value, context) => {
  if (value.lastStep === "activated") {
    context.addIssue({ code: "custom", path: ["lastStep"], message: "Activationは進捗データからのみ確定します" });
  }
  if (value.selectedPath === "own_document" && value.sampleCourseId) {
    context.addIssue({ code: "custom", path: ["sampleCourseId"], message: "自分のPDF経路にはサンプル教材を設定できません" });
  }
});

export const onboardingDocumentStatusSchema = z.object({
  extractionStatus: z.enum(["pending", "processing", "completed", "failed", "needs_review", "cancelled"]),
  ocrStatus: z.enum(["not_required", "required", "pending", "completed", "failed"]),
});
export type OnboardingDocumentStatus = z.infer<typeof onboardingDocumentStatusSchema>;

export const onboardingPlanSchema = z.object({
  currentStep: onboardingStepSchema,
  completedSteps: z.array(onboardingStepSchema),
  title: z.string().min(1),
  description: z.string().min(1),
  primaryAction: z.object({ label: z.string().min(1), href: z.string().startsWith("/") }),
  estimatedMinutes: z.number().int().positive(),
  progressPercent: z.number().int().min(0).max(100),
  ocrRequired: z.boolean(),
});
export type OnboardingPlan = z.infer<typeof onboardingPlanSchema>;
