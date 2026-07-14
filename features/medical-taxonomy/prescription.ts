import type { MedicalTaxonomyAssignmentSource, MedicalTaxonomyReviewStatus } from "@/features/medical-taxonomy/types";
import type { PrescriptionProfile } from "@/features/prescription/schema";

export type MedicalTaxonomyPrescriptionSignal = {
  taxonomyVersion: string;
  dimension: "discipline" | "organ_system" | "knowledge_kind" | "clinical_task" | "exam_relevance";
  code: string;
  assignmentSource: MedicalTaxonomyAssignmentSource;
  reviewStatus: MedicalTaxonomyReviewStatus;
};

const priorityCodes: Record<PrescriptionProfile["examType"], ReadonlySet<string>> = {
  cbt: new Set(["definition", "mechanism_pathophysiology", "physiology_relationship", "numeric_threshold"]),
  japanese_national_exam: new Set(["diagnostic_criteria", "test_interpretation", "initial_management", "first_line_treatment", "contraindication", "emergency_action"]),
  in_school_exam: new Set(["definition", "mechanism_pathophysiology", "physiology_relationship"]),
  usmle: new Set(["mechanism_pathophysiology", "interpret_data", "choose_next_test", "choose_management"]),
  general_medicine: new Set(["definition", "mechanism_pathophysiology", "initial_management"]),
  custom: new Set(),
};

export function medicalTaxonomyPriorityWeight(
  signals: readonly MedicalTaxonomyPrescriptionSignal[],
  profile: Pick<PrescriptionProfile, "learningMode" | "examType">,
): { hasEffectiveTaxonomy: boolean; weight: number } {
  if (profile.learningMode !== "medicine") return { hasEffectiveTaxonomy: false, weight: 0 };
  const effective = signals.filter((signal) => signal.reviewStatus === "confirmed"
    || (signal.reviewStatus === "suggested" && signal.assignmentSource === "deterministic_backfill"));
  if (effective.length === 0) return { hasEffectiveTaxonomy: false, weight: 0 };
  const matches = effective.filter((signal) => priorityCodes[profile.examType].has(signal.code)).length;
  return { hasEffectiveTaxonomy: true, weight: Math.min(24, matches * 12) };
}
