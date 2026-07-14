import {
  normalizeAcceptedAnswers,
  normalizeLearningText,
  normalizePrompt,
} from "@/features/learning/quality";
import type {
  LearningObjectStatus,
  LearningObjectType,
} from "@/features/learning/schema";
import type { KnowledgeExtractionCandidate } from "@/features/knowledge/schema";
import type { CauseEffectDirection } from "@/features/cause-effect/schema";
import type { ComparisonAxis, ComparisonDifference, ComparisonMode, ComparisonSimilarity } from "@/features/compare-contrast/schema";

export type EditableLearningObjectInput = {
  type: LearningObjectType;
  direction?: CauseEffectDirection | null;
  cause?: string | null;
  effect?: string | null;
  comparisonMode?: ComparisonMode | null;
  subjectA?: string | null;
  subjectB?: string | null;
  comparisonAxes?: readonly ComparisonAxis[];
  expectedSimilarities?: readonly ComparisonSimilarity[];
  expectedDifferences?: readonly ComparisonDifference[];
  prompt: string;
  answer: string;
  acceptedAnswers: readonly string[];
  explanation: string;
  hint: string | null;
  misconception: string | null;
  importance: KnowledgeExtractionCandidate["importance"];
  status: Exclude<LearningObjectStatus, "deleted">;
};

export function learningObjectActionUpdate(action: "approve" | "hide" | "delete") {
  if (action === "approve") return { status: "approved" as const, user_confirmed: true };
  if (action === "hide") return { status: "hidden" as const };
  return { status: "deleted" as const };
}

export function learningObjectEditUpdate(input: EditableLearningObjectInput) {
  return {
    type: input.type,
    schema_version: input.type === "cause_effect" ? "cause-effect-v1" as const
      : input.type === "compare_contrast" ? "compare-contrast-v1" as const : "learning-object-v1" as const,
    cause_effect_direction: input.type === "cause_effect" ? input.direction ?? null : null,
    cause: input.type === "cause_effect" ? input.cause?.trim() || null : null,
    effect: input.type === "cause_effect" ? input.effect?.trim() || null : null,
    comparison_mode: input.type === "compare_contrast" ? input.comparisonMode ?? null : null,
    subject_a: input.type === "compare_contrast" ? input.subjectA?.trim() || null : null,
    subject_b: input.type === "compare_contrast" ? input.subjectB?.trim() || null : null,
    comparison_axes: input.type === "compare_contrast" ? [...(input.comparisonAxes ?? [])] : [],
    expected_similarities: input.type === "compare_contrast" ? [...(input.expectedSimilarities ?? [])] : [],
    expected_differences: input.type === "compare_contrast" ? [...(input.expectedDifferences ?? [])] : [],
    prompt: input.prompt.trim(),
    normalized_prompt: normalizePrompt(input.prompt),
    answer: input.answer.trim(),
    normalized_answer: normalizeLearningText(input.answer),
    accepted_answers: normalizeAcceptedAnswers(input.answer, input.acceptedAnswers),
    explanation: input.explanation.trim(),
    hint: input.hint?.trim() || null,
    misconception: input.misconception?.trim() || null,
    importance: input.importance,
    status: "needs_review" as const,
    validation_status: "needs_review" as const,
    validation_issues: ["user_edit: ユーザー編集後の再確認が必要です"],
    user_edited: true,
    user_confirmed: false,
  };
}

export function mayReplaceGeneratedObjects(
  existing: readonly { userEdited: boolean; userConfirmed: boolean; status: LearningObjectStatus }[],
): boolean {
  return existing.every((object) => !object.userEdited && !object.userConfirmed && object.status !== "approved");
}
