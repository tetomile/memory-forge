import type { ActivationStatus, OnboardingDocumentStatus, OnboardingPlan, OnboardingSelectedPath, OnboardingState, OnboardingStep } from "@/features/onboarding/schema";
import { onboardingStepCopy } from "@/features/onboarding/schema";

const orderedSteps: readonly OnboardingStep[] = [
  "welcome", "path_selection", "profile_setup", "course_ready", "document_uploaded",
  "document_processing", "document_processed", "verified_objects_ready", "first_study_ready",
  "recall_in_progress", "activated",
];

export function deriveOnboardingPlan(input: {
  activation: ActivationStatus;
  state: OnboardingState | null;
  documents: readonly OnboardingDocumentStatus[];
}): OnboardingPlan {
  const { activation, state, documents } = input;
  const selectedPath = state?.selectedPath ?? null;
  const ocrRequired = documents.some((document) => document.ocrStatus === "required");
  const processing = documents.some((document) => document.extractionStatus === "pending" || document.extractionStatus === "processing");
  const failed = documents.some((document) => document.extractionStatus === "failed" || document.ocrStatus === "failed");
  const currentStep = deriveCurrentStep({ activation, selectedPath, documents, ocrRequired, processing, failed });
  const completedSteps = deriveCompletedSteps({ activation, selectedPath, currentStep });
  const copy = onboardingStepCopy[currentStep];
  const primaryAction = primaryActionFor({ currentStep, selectedPath, ocrRequired, activation });
  return {
    currentStep,
    completedSteps,
    title: copy.label,
    description: ocrRequired
      ? "このPDFはOCRが必要です。通常のテキスト処理は続行しません。"
      : copy.summary,
    primaryAction,
    estimatedMinutes: estimatedMinutesFor(currentStep),
    progressPercent: progressPercentFor(activation),
    ocrRequired,
  };
}

function deriveCurrentStep(input: {
  activation: ActivationStatus;
  selectedPath: OnboardingSelectedPath | null;
  documents: readonly OnboardingDocumentStatus[];
  ocrRequired: boolean;
  processing: boolean;
  failed: boolean;
}): OnboardingStep {
  const { activation, selectedPath, ocrRequired, processing, failed } = input;
  if (activation.activated) return "activated";
  if (!selectedPath) return "path_selection";
  if (selectedPath === "own_document" && !activation.courseConfigured) return "profile_setup";
  if (!activation.courseConfigured) return "course_ready";
  if (!activation.documentUploaded) return "course_ready";
  if (ocrRequired || processing || failed) return "document_processing";
  if (!activation.documentProcessed) return "document_uploaded";
  if (activation.approvedGroundedCount < 10) return "verified_objects_ready";
  if (activation.recallAttemptCount === 0) return "first_study_ready";
  return "recall_in_progress";
}

function deriveCompletedSteps(input: {
  activation: ActivationStatus;
  selectedPath: OnboardingSelectedPath | null;
  currentStep: OnboardingStep;
}): OnboardingStep[] {
  const { activation, selectedPath, currentStep } = input;
  if (currentStep === "activated") return [...orderedSteps];
  const currentIndex = orderedSteps.indexOf(currentStep);
  const candidates = orderedSteps.slice(0, Math.max(currentIndex, 0));
  return candidates.filter((step) => {
    if (step === "profile_setup") return selectedPath === "sample_course" || activation.courseConfigured;
    if (step === "course_ready") return activation.courseConfigured;
    if (step === "document_uploaded") return activation.documentUploaded;
    if (step === "document_processing" || step === "document_processed") return activation.documentProcessed;
    if (step === "verified_objects_ready") return activation.approvedGroundedCount >= 10;
    if (step === "first_study_ready") return activation.recallAttemptCount > 0;
    return true;
  });
}

function primaryActionFor(input: {
  currentStep: OnboardingStep;
  selectedPath: OnboardingSelectedPath | null;
  ocrRequired: boolean;
  activation: ActivationStatus;
}): OnboardingPlan["primaryAction"] {
  const { currentStep, selectedPath, ocrRequired, activation } = input;
  if (currentStep === "activated") return { label: "Dashboardへ進む", href: "/dashboard" };
  if (currentStep === "path_selection") return { label: "始め方を選ぶ", href: "/onboarding#paths" };
  if (currentStep === "profile_setup") return { label: "PDFを追加して学習条件を設定する", href: "/upload" };
  if (currentStep === "course_ready") return selectedPath === "sample_course"
    ? { label: "デモ教材を用意する", href: "/onboarding#sample" }
    : { label: "PDFをアップロードする", href: "/upload" };
  if (currentStep === "document_uploaded" || currentStep === "document_processing") {
    return ocrRequired
      ? { label: "教材の状態を確認する", href: "/materials" }
      : { label: "PDF処理を確認する", href: "/materials" };
  }
  if (currentStep === "verified_objects_ready") return { label: `問題を${Math.max(0, 10 - activation.approvedGroundedCount)}件確認する`, href: "/questions" };
  if (currentStep === "first_study_ready" || currentStep === "recall_in_progress") return { label: `5分学習を始める（あと${Math.max(0, 5 - activation.recallAttemptCount)}回）`, href: "/dashboard" };
  return { label: "オンボーディングを開く", href: "/onboarding" };
}

function progressPercentFor(status: ActivationStatus): number {
  const milestones = [status.courseConfigured, status.documentUploaded, status.documentProcessed, status.approvedGroundedCount >= 10, status.recallAttemptCount >= 5];
  return Math.round((milestones.filter(Boolean).length / milestones.length) * 100);
}

function estimatedMinutesFor(step: OnboardingStep): number {
  const minutes: Record<OnboardingStep, number> = {
    welcome: 1, path_selection: 1, profile_setup: 2, course_ready: 2, document_uploaded: 3,
    document_processing: 1, document_processed: 3, verified_objects_ready: 5,
    first_study_ready: 5, recall_in_progress: 5, activated: 1,
  };
  return minutes[step];
}
