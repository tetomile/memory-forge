import { describe, expect, it } from "vitest";
import { routeQuestionType } from "@/features/question-router/router";
import { QUESTION_ROUTER_VERSION, type QuestionRouteInput } from "@/features/question-router/schema";

describe("question-router-v3", () => {
  it("routes definitions and numeric thresholds to Cloze with versioned reasons", () => {
    const definition = routeQuestionType(input({ taxonomyAssignments: [taxonomy("knowledge_kind", "definition")] }));
    const numeric = routeQuestionType(input({ taxonomyAssignments: [taxonomy("knowledge_kind", "numeric_threshold")] }));
    expect(definition).toMatchObject({ routerVersion: QUESTION_ROUTER_VERSION, selectedQuestionType: "cloze", reasonCodes: ["definition_recall"], usedTaxonomy: true });
    expect(numeric).toMatchObject({ selectedQuestionType: "cloze", reasonCodes: ["numeric_recall"] });
  });

  it("routes mechanism, interpretation, management, and long content to Atomic Q&A", () => {
    expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("knowledge_kind", "mechanism_pathophysiology")] }))).toMatchObject({ selectedQuestionType: "atomic_qa", reasonCodes: ["causal_evidence_missing", "cause_effect_fallback_to_atomic"] });
    expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("clinical_task", "interpret_data")] }))).toMatchObject({ selectedQuestionType: "atomic_qa", reasonCodes: ["comparison_subject_missing", "compare_contrast_fallback_to_atomic"] });
    expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("clinical_task", "choose_management")] }))).toMatchObject({ selectedQuestionType: "atomic_qa" });
    expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("knowledge_kind", "definition")], hasMultiplePoints: true }))).toMatchObject({ selectedQuestionType: "atomic_qa", reasonCodes: ["explanation_required"] });
  });

  it("routes explicit single causal evidence to Cause/Effect and preserves the direction", () => {
    expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("knowledge_kind", "physiology_relationship")], causalEvidence: { status: "supported", direction: "cause_to_effect" } }))).toMatchObject({ selectedQuestionType: "cause_effect", causeEffectDirection: "cause_to_effect", reasonCodes: ["causal_relationship_supported", "mechanism_relationship", "cause_to_effect_preferred"] });
    expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("clinical_task", "explain_mechanism")], causalEvidence: { status: "supported", direction: "effect_to_cause" } }))).toMatchObject({ selectedQuestionType: "cause_effect", causeEffectDirection: "effect_to_cause" });
  });

  it("falls back to Atomic for missing, ambiguous, association-only, or multiple causal evidence", () => {
    for (const status of ["missing", "ambiguous", "association_only", "multiple"] as const) {
      const route = routeQuestionType(input({ manualOverride: "cause_effect", causalEvidence: { status, direction: null } }));
      expect(route.selectedQuestionType).toBe("atomic_qa");
      expect(route.reasonCodes).toContain("cause_effect_fallback_to_atomic");
    }
  });

  it("allows manual Cause/Effect in generic mode only with explicit causal evidence", () => {
    expect(routeQuestionType(input({ learningMode: "general", manualOverride: "cause_effect", manualDirection: "effect_to_cause", causalEvidence: { status: "supported", direction: "cause_to_effect" } }))).toMatchObject({ selectedQuestionType: "cause_effect", causeEffectDirection: "effect_to_cause" });
  });

  it("routes explicit supported comparisons and snapshots mode, subjects, and axes", () => {
    const comparisonEvidence: NonNullable<QuestionRouteInput["comparisonEvidence"]> = { status: "supported", subjectA: "喘息", subjectB: "COPD", axes: ["symptoms", "treatment"], recommendedMode: "differences_only" };
    expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("knowledge_kind", "differential_diagnosis")], comparisonEvidence }))).toMatchObject({
      selectedQuestionType: "compare_contrast", comparisonMode: "differences_only",
      comparisonSubjects: { subjectA: "喘息", subjectB: "COPD" }, comparisonAxes: ["symptoms", "treatment"],
      reasonCodes: ["explicit_comparison_supported", "differential_comparison", "shared_axes_supported"],
    });
  });

  it("falls back to Atomic for every unsupported comparison evidence state", () => {
    for (const status of ["missing_subject", "missing_axis", "axis_mismatch", "insufficient_difference", "excessive_scope"] as const) {
      const route = routeQuestionType(input({ manualOverride: "compare_contrast", comparisonEvidence: { status, subjectA: null, subjectB: null, axes: [], recommendedMode: null } }));
      expect(route.selectedQuestionType).toBe("atomic_qa");
      expect(route.reasonCodes).toContain("compare_contrast_fallback_to_atomic");
    }
  });

  it("allows manual Compare/Contrast in generic mode only with explicit evidence and selected mode", () => {
    const evidence: NonNullable<QuestionRouteInput["comparisonEvidence"]> = { status: "supported", subjectA: "A", subjectB: "B", axes: ["tests", "treatment"], recommendedMode: "differences_only" };
    expect(routeQuestionType(input({ learningMode: "general", manualOverride: "compare_contrast", manualComparisonMode: "choose_distinguishing_feature", comparisonEvidence: evidence }))).toMatchObject({ selectedQuestionType: "compare_contrast", comparisonMode: "choose_distinguishing_feature" });
  });

  it("prioritizes confirmed assignments over deterministic suggestions and ignores rejected taxonomy", () => {
    const confirmed = taxonomy("knowledge_kind", "mechanism_pathophysiology", { reviewStatus: "confirmed", assignmentSource: "user" });
    const suggested = taxonomy("knowledge_kind", "definition", { reviewStatus: "suggested", assignmentSource: "deterministic_backfill" });
    expect(routeQuestionType(input({ taxonomyAssignments: [suggested, confirmed] })).selectedQuestionType).toBe("atomic_qa");
    const rejected = taxonomy("knowledge_kind", "definition", { reviewStatus: "rejected", assignmentSource: "user" });
    expect(routeQuestionType(input({ taxonomyAssignments: [rejected], category: "mechanism" }))).toMatchObject({ selectedQuestionType: "atomic_qa", usedTaxonomy: false, usedFallback: true });
  });

  it("uses safe deterministic suggestions but flags other suggestions for review", () => {
    expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("knowledge_kind", "definition", { reviewStatus: "suggested", assignmentSource: "deterministic_backfill" })] }))).toMatchObject({ selectedQuestionType: "cloze", usedTaxonomy: true, requiresHumanReview: false });
    expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("knowledge_kind", "definition", { reviewStatus: "suggested", assignmentSource: "generation" })] }))).toMatchObject({ usedTaxonomy: false, usedFallback: true, requiresHumanReview: true });
  });

  it("keeps generic and legacy category fallbacks deterministic", () => {
    expect(routeQuestionType(input({ learningMode: "general", category: "other" }))).toMatchObject({ selectedQuestionType: "atomic_qa", reasonCodes: ["explanation_required", "taxonomy_missing", "generic_mode_fallback"], usedFallback: true });
    expect(routeQuestionType(input({ category: "number" }))).toMatchObject({ selectedQuestionType: "cloze", reasonCodes: ["numeric_recall", "taxonomy_missing"] });
  });

  it("applies explicit and profile preferences before taxonomy", () => {
    const assignments = [taxonomy("knowledge_kind", "mechanism_pathophysiology")];
    expect(routeQuestionType(input({ taxonomyAssignments: assignments, generationPreference: "recall_focused" }))).toMatchObject({ selectedQuestionType: "cloze", reasonCodes: ["user_preference", "exact_fact_recall"], usedTaxonomy: true });
    expect(routeQuestionType(input({ taxonomyAssignments: assignments, manualOverride: "cloze" }))).toMatchObject({ selectedQuestionType: "cloze", reasonCodes: ["user_preference"], manualOverride: "cloze", taxonomyVersion: "medical-v1" });
  });

  it("uses exam type only as an auxiliary reason", () => {
    const route = routeQuestionType(input({ examType: "cbt", generationPreference: "exam_focused", taxonomyAssignments: [taxonomy("knowledge_kind", "definition")] }));
    expect(route.selectedQuestionType).toBe("cloze");
    expect(route.reasonCodes).toContain("interpretation_required");
  });

  it("falls back future comparison candidates to Atomic without inventing evidence", () => {
    expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("clinical_task", "recognize_pattern")] }))).toMatchObject({ selectedQuestionType: "atomic_qa", reasonCodes: ["comparison_subject_missing", "compare_contrast_fallback_to_atomic"] });
  });

  it("keeps ordering stable across taxonomy input order", () => {
    const a = taxonomy("clinical_task", "explain_mechanism");
    const b = taxonomy("knowledge_kind", "mechanism_pathophysiology");
    expect(routeQuestionType(input({ taxonomyAssignments: [a, b] }))).toEqual(routeQuestionType(input({ taxonomyAssignments: [b, a] })));
  });

  it("avoids duplicate types and protects approved, edited, confirmed, and reviewed objects", () => {
    const draft = existing("cloze", { status: "draft" });
    expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("knowledge_kind", "definition")], existingObjects: [draft] }))).toMatchObject({ selectedQuestionType: "cloze", duplicateAction: "reuse_existing", reasonCodes: ["definition_recall"] });
    expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("knowledge_kind", "definition")], existingObjects: [existing("atomic_qa")] }))).toMatchObject({ selectedQuestionType: "cloze", duplicateAction: "generate_alternative", reasonCodes: ["definition_recall", "duplicate_type_avoided"] });
    for (const protectedObject of [existing("cloze", { status: "approved" }), existing("cloze", { userEdited: true }), existing("cloze", { userConfirmed: true }), existing("cloze", { hasReviewHistory: true })]) {
      expect(routeQuestionType(input({ taxonomyAssignments: [taxonomy("knowledge_kind", "definition")], existingObjects: [protectedObject] }))).toMatchObject({ selectedQuestionType: "cloze", duplicateAction: "explicit_regeneration_required" });
    }
  });
});

function input(overrides: Partial<QuestionRouteInput> = {}): QuestionRouteInput {
  return { learningMode: "medicine", examType: "custom", learnerLevel: "intermediate", generationPreference: "balanced", category: "other", importance: "standard", descriptionLength: 40, sourceExcerptLength: 80, hasMultiplePoints: false, taxonomyAssignments: [], existingObjects: [], manualOverride: null, ...overrides };
}

function taxonomy(dimension: "knowledge_kind" | "clinical_task", code: string, overrides: Partial<QuestionRouteInput["taxonomyAssignments"][number]> = {}) {
  return { dimension, code, assignmentRole: "primary" as const, assignmentSource: "user" as const, reviewStatus: "confirmed" as const, ...overrides };
}

function existing(type: "atomic_qa" | "cloze" | "cause_effect" | "compare_contrast", overrides: Partial<QuestionRouteInput["existingObjects"][number]> = {}) {
  return { id: type === "cloze" ? "00000000-0000-4000-8000-000000000001" : "00000000-0000-4000-8000-000000000002", type, status: "draft" as const, userEdited: false, userConfirmed: false, hasReviewHistory: false, ...overrides };
}
