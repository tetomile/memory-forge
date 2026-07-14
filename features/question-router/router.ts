import type { LearningObjectType } from "@/features/learning/schema";
import { MEDICAL_TAXONOMY_VERSION } from "@/features/medical-taxonomy/definitions";
import {
  QUESTION_ROUTER_VERSION,
  questionRouteInputSchema,
  questionRouteResultSchema,
  type DuplicateControlAction,
  type QuestionRouteInput,
  type QuestionRouteReasonCode,
  type QuestionRouteResult,
} from "@/features/question-router/schema";

const CLOZE_KINDS = new Set([
  "definition", "anatomy_structure", "symptom_sign", "diagnostic_criteria",
  "severity_classification", "numeric_threshold", "contraindication", "adverse_effect",
]);
const ATOMIC_KINDS = new Set([
  "physiology_relationship", "mechanism_pathophysiology", "differential_diagnosis",
  "test_selection", "test_interpretation", "treatment_principle", "initial_management",
  "complication", "prognosis",
]);
const ATOMIC_TASKS = new Set([
  "explain_mechanism", "interpret_data", "build_differential", "choose_next_test",
  "choose_management", "assess_safety",
]);
const FUTURE_KINDS = new Set(["etiology_risk_factor", "first_line_treatment", "procedure", "emergency_action"]);
const FUTURE_TASKS = new Set(["recognize_pattern"]);

const REASON_ORDER: readonly QuestionRouteReasonCode[] = [
  "user_preference", "numeric_recall", "definition_recall", "exact_fact_recall",
  "short_answer_expected", "mechanism_explanation", "interpretation_required",
  "explanation_required", "unsupported_future_type", "duplicate_type_avoided",
  "taxonomy_missing", "generic_mode_fallback",
];

export function routeQuestionType(rawInput: QuestionRouteInput): QuestionRouteResult {
  const input = questionRouteInputSchema.parse(rawInput);
  const effective = effectiveTaxonomy(input.taxonomyAssignments);
  const reasons = new Set<QuestionRouteReasonCode>();
  const longOrMultiPoint = input.hasMultiplePoints || input.descriptionLength > 320 || input.sourceExcerptLength > 480;
  let selected: LearningObjectType = "atomic_qa";
  let usedFallback = false;

  if (input.manualOverride) {
    selected = input.manualOverride;
    reasons.add("user_preference");
  } else if (input.generationPreference === "recall_focused") {
    selected = longOrMultiPoint ? "atomic_qa" : "cloze";
    reasons.add("user_preference");
    reasons.add(longOrMultiPoint ? "explanation_required" : "exact_fact_recall");
  } else if (input.generationPreference === "understanding_focused") {
    selected = "atomic_qa";
    reasons.add("user_preference");
    reasons.add("explanation_required");
  } else if (effective.codes.size > 0) {
    const kind = effective.byDimension.get("knowledge_kind") ?? [];
    const task = effective.byDimension.get("clinical_task") ?? [];
    const asksFutureType = kind.some((code) => FUTURE_KINDS.has(code)) || task.some((code) => FUTURE_TASKS.has(code));
    const asksAtomic = kind.some((code) => ATOMIC_KINDS.has(code)) || task.some((code) => ATOMIC_TASKS.has(code));
    const asksCloze = kind.some((code) => CLOZE_KINDS.has(code)) || task.includes("recall_fact");
    if (asksFutureType) {
      selected = "atomic_qa";
      reasons.add("unsupported_future_type");
      reasons.add("explanation_required");
    } else if (asksAtomic || longOrMultiPoint) {
      selected = "atomic_qa";
      if (kind.includes("mechanism_pathophysiology") || task.includes("explain_mechanism")) reasons.add("mechanism_explanation");
      else if (kind.includes("test_interpretation") || task.includes("interpret_data")) reasons.add("interpretation_required");
      else reasons.add("explanation_required");
    } else if (asksCloze) {
      selected = "cloze";
      if (kind.includes("numeric_threshold")) reasons.add("numeric_recall");
      else if (kind.includes("definition")) reasons.add("definition_recall");
      else reasons.add("exact_fact_recall");
    } else {
      selected = "atomic_qa";
      reasons.add("explanation_required");
    }
  } else {
    usedFallback = true;
    reasons.add("taxonomy_missing");
    selected = routeLegacyCategory(input.category, longOrMultiPoint, reasons);
    if (input.learningMode !== "medicine" || input.category === "other") reasons.add("generic_mode_fallback");
  }

  if (input.generationPreference === "exam_focused") {
    if (["cbt", "japanese_national_exam", "usmle"].includes(input.examType)) reasons.add("interpretation_required");
    else reasons.add("short_answer_expected");
  }

  const duplicate = resolveDuplicateControl(selected, input.existingObjects);
  if (duplicate.action === "generate_alternative") reasons.add("duplicate_type_avoided");

  return questionRouteResultSchema.parse({
    routerVersion: QUESTION_ROUTER_VERSION,
    selectedQuestionType: duplicate.selectedQuestionType,
    alternativeQuestionTypes: [duplicate.selectedQuestionType === "atomic_qa" ? "cloze" : "atomic_qa"],
    reasonCodes: REASON_ORDER.filter((reason) => reasons.has(reason)),
    taxonomyVersion: effective.codes.size > 0 ? MEDICAL_TAXONOMY_VERSION : null,
    usedTaxonomy: effective.codes.size > 0,
    usedFallback,
    requiresHumanReview: effective.ignoredSuggested || reasons.has("unsupported_future_type"),
    generationPreferenceSnapshot: input.generationPreference,
    examTypeSnapshot: input.examType,
    duplicateAction: duplicate.action,
    existingLearningObjectId: duplicate.existingLearningObjectId,
    manualOverride: input.manualOverride,
  });
}

function effectiveTaxonomy(assignments: QuestionRouteInput["taxonomyAssignments"]) {
  const usable = assignments.filter((assignment) => assignment.reviewStatus === "confirmed"
    || (assignment.reviewStatus === "suggested" && assignment.assignmentSource === "deterministic_backfill"));
  const confirmedDimensions = new Set(usable.filter((assignment) => assignment.reviewStatus === "confirmed").map((assignment) => assignment.dimension));
  const effective = usable.filter((assignment) => assignment.reviewStatus === "confirmed" || !confirmedDimensions.has(assignment.dimension))
    .sort((a, b) => a.dimension.localeCompare(b.dimension) || a.assignmentRole.localeCompare(b.assignmentRole) || a.code.localeCompare(b.code));
  const byDimension = new Map<string, string[]>();
  for (const assignment of effective) byDimension.set(assignment.dimension, [...(byDimension.get(assignment.dimension) ?? []), assignment.code]);
  return {
    codes: new Set(effective.map((assignment) => assignment.code)),
    byDimension,
    ignoredSuggested: assignments.some((assignment) => assignment.reviewStatus === "suggested" && assignment.assignmentSource !== "deterministic_backfill"),
  };
}

function routeLegacyCategory(category: QuestionRouteInput["category"], longOrMultiPoint: boolean, reasons: Set<QuestionRouteReasonCode>): LearningObjectType {
  if (!longOrMultiPoint && (category === "definition" || category === "feature")) {
    reasons.add(category === "definition" ? "definition_recall" : "exact_fact_recall");
    return "cloze";
  }
  if (!longOrMultiPoint && category === "number") {
    reasons.add("numeric_recall");
    return "cloze";
  }
  if (["cause", "comparison", "sequence"].includes(category)) reasons.add("unsupported_future_type");
  reasons.add(category === "mechanism" ? "mechanism_explanation" : "explanation_required");
  return "atomic_qa";
}

function resolveDuplicateControl(
  selectedQuestionType: LearningObjectType,
  objects: QuestionRouteInput["existingObjects"],
): { action: DuplicateControlAction | null; selectedQuestionType: LearningObjectType; existingLearningObjectId: string | null } {
  const active = objects.filter((object) => object.status !== "deleted" && object.status !== "hidden");
  const same = active.find((object) => object.type === selectedQuestionType);
  if (!same) {
    return {
      action: active.length > 0 ? "generate_alternative" : null,
      selectedQuestionType,
      existingLearningObjectId: active[0]?.id ?? null,
    };
  }
  if (same.status === "approved" || same.userEdited || same.userConfirmed || same.hasReviewHistory) {
    return { action: "explicit_regeneration_required", selectedQuestionType, existingLearningObjectId: same.id };
  }
  return { action: active.length > 1 ? "skip_duplicate" : "reuse_existing", selectedQuestionType, existingLearningObjectId: same.id };
}

export const questionRouteReasonLabelsJa: Record<QuestionRouteReasonCode, string> = {
  user_preference: "学習設定または今回の指定を優先",
  exact_fact_recall: "短い事実の想起に適する",
  numeric_recall: "数値・閾値の想起に適する",
  definition_recall: "定義の想起に適する",
  short_answer_expected: "短答形式を補助的に考慮",
  explanation_required: "説明を含む回答が必要",
  mechanism_explanation: "機序の説明が必要",
  interpretation_required: "解釈を含む回答が必要",
  taxonomy_missing: "利用可能な確認済み分類がない",
  generic_mode_fallback: "汎用ルールへフォールバック",
  unsupported_future_type: "将来形式が適切なため現時点ではAtomic Q&Aを使用",
  duplicate_type_avoided: "同形式の重複を避け別形式を選択",
};

export function duplicateControlLabelJa(action: DuplicateControlAction | null): string {
  if (action === null) return "同じKnowledge Itemの既存問題なし";
  return {
    reuse_existing: "既存問題を再利用",
    skip_duplicate: "重複生成をスキップ",
    generate_alternative: "既存形式を避け別形式を生成",
    explicit_regeneration_required: "保護対象のため明示的な再生成が必要",
  }[action];
}
