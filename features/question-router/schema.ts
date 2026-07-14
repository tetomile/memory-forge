import { z } from "zod";
import {
  generationPreferenceSchema,
  learnerLevelSchema,
  learningModeSchema,
  medicalExamTypeSchema,
} from "@/features/course-profile/schema";
import { learningObjectTypeSchema } from "@/features/learning/schema";
import { knowledgeCategorySchema, knowledgeImportanceSchema } from "@/features/knowledge/schema";
import {
  MEDICAL_TAXONOMY_VERSION,
  medicalTaxonomyDimensionSchema,
} from "@/features/medical-taxonomy/definitions";
import {
  medicalTaxonomyAssignmentSourceSchema,
  medicalTaxonomyReviewStatusSchema,
} from "@/features/medical-taxonomy/schema";
import { causeEffectDirectionSchema } from "@/features/cause-effect/schema";
import { causalEvidenceStatusValues } from "@/features/cause-effect/validation";
import { comparisonAxisSchema, comparisonModeSchema } from "@/features/compare-contrast/schema";
import { comparisonEvidenceStatusValues } from "@/features/compare-contrast/validation";

export const QUESTION_ROUTER_VERSION = "question-router-v3" as const;

export const questionRouteReasonCodeSchema = z.enum([
  "user_preference",
  "exact_fact_recall",
  "numeric_recall",
  "definition_recall",
  "short_answer_expected",
  "explanation_required",
  "mechanism_explanation",
  "interpretation_required",
  "taxonomy_missing",
  "generic_mode_fallback",
  "unsupported_future_type",
  "duplicate_type_avoided",
  "causal_relationship_supported",
  "mechanism_relationship",
  "cause_to_effect_preferred",
  "effect_to_cause_preferred",
  "causal_evidence_missing",
  "causal_direction_ambiguous",
  "association_only",
  "cause_effect_fallback_to_atomic",
  "explicit_comparison_supported",
  "differential_comparison",
  "distinguishing_feature_required",
  "shared_axes_supported",
  "comparison_evidence_missing",
  "comparison_subject_missing",
  "comparison_axis_mismatch",
  "insufficient_difference",
  "compare_contrast_fallback_to_atomic",
]);

export const duplicateControlActionSchema = z.enum([
  "reuse_existing",
  "skip_duplicate",
  "generate_alternative",
  "explicit_regeneration_required",
]);

export const questionRouteDecisionStatusSchema = z.enum([
  "previewed",
  "generation_started",
  "generation_completed",
  "generation_failed",
  "grounding_failed",
  "duplicate_skipped",
]);

export const routerTaxonomyAssignmentSchema = z.object({
  dimension: medicalTaxonomyDimensionSchema,
  code: z.string().min(1).max(80),
  assignmentRole: z.enum(["primary", "secondary"]),
  assignmentSource: medicalTaxonomyAssignmentSourceSchema,
  reviewStatus: medicalTaxonomyReviewStatusSchema,
});

export const routerExistingObjectSchema = z.object({
  id: z.uuid(),
  type: learningObjectTypeSchema,
  status: z.enum(["draft", "needs_review", "approved", "hidden", "deleted"]),
  userEdited: z.boolean(),
  userConfirmed: z.boolean(),
  hasReviewHistory: z.boolean(),
});

export const questionRouteInputSchema = z.object({
  learningMode: learningModeSchema,
  examType: medicalExamTypeSchema,
  learnerLevel: learnerLevelSchema,
  generationPreference: generationPreferenceSchema,
  category: knowledgeCategorySchema,
  importance: knowledgeImportanceSchema,
  descriptionLength: z.number().int().nonnegative(),
  sourceExcerptLength: z.number().int().nonnegative(),
  hasMultiplePoints: z.boolean(),
  taxonomyAssignments: z.array(routerTaxonomyAssignmentSchema),
  existingObjects: z.array(routerExistingObjectSchema),
  manualOverride: learningObjectTypeSchema.nullable().default(null),
  manualDirection: causeEffectDirectionSchema.nullable().default(null),
  manualComparisonMode: comparisonModeSchema.nullable().default(null),
  causalEvidence: z.object({
    status: z.enum(causalEvidenceStatusValues),
    direction: causeEffectDirectionSchema.nullable(),
  }).default({ status: "missing", direction: null }),
  comparisonEvidence: z.object({
    status: z.enum(comparisonEvidenceStatusValues),
    subjectA: z.string().nullable(),
    subjectB: z.string().nullable(),
    axes: z.array(comparisonAxisSchema).max(10),
    recommendedMode: comparisonModeSchema.nullable(),
  }).default({ status: "missing_subject", subjectA: null, subjectB: null, axes: [], recommendedMode: null }),
});

export const questionRouteResultSchema = z.object({
  routerVersion: z.literal(QUESTION_ROUTER_VERSION),
  selectedQuestionType: learningObjectTypeSchema,
  alternativeQuestionTypes: z.array(learningObjectTypeSchema),
  reasonCodes: z.array(questionRouteReasonCodeSchema).min(1),
  taxonomyVersion: z.literal(MEDICAL_TAXONOMY_VERSION).nullable(),
  usedTaxonomy: z.boolean(),
  usedFallback: z.boolean(),
  requiresHumanReview: z.boolean(),
  generationPreferenceSnapshot: generationPreferenceSchema,
  examTypeSnapshot: medicalExamTypeSchema,
  duplicateAction: duplicateControlActionSchema.nullable(),
  existingLearningObjectId: z.uuid().nullable(),
  manualOverride: learningObjectTypeSchema.nullable(),
  causeEffectDirection: causeEffectDirectionSchema.nullable(),
  comparisonMode: comparisonModeSchema.nullable(),
  comparisonSubjects: z.object({ subjectA: z.string(), subjectB: z.string() }).nullable(),
  comparisonAxes: z.array(comparisonAxisSchema),
});

export const questionRouteRequestSchema = z.object({
  knowledgeItemId: z.uuid(),
  manualOverride: learningObjectTypeSchema.nullable().default(null),
  originalQuestionType: learningObjectTypeSchema.nullable().default(null),
  manualDirection: causeEffectDirectionSchema.nullable().default(null),
  manualComparisonMode: comparisonModeSchema.nullable().default(null),
});

export const questionGenerationRequestSchema = questionRouteRequestSchema.extend({
  explicitRegeneration: z.boolean().default(false),
});

export const questionRouteApiResultSchema = questionRouteResultSchema.extend({
  decisionId: z.uuid(),
});

export type QuestionRouteReasonCode = z.infer<typeof questionRouteReasonCodeSchema>;
export type DuplicateControlAction = z.infer<typeof duplicateControlActionSchema>;
export type QuestionRouteInput = z.input<typeof questionRouteInputSchema>;
export type QuestionRouteResult = z.infer<typeof questionRouteResultSchema>;
export type QuestionRouteApiResult = z.infer<typeof questionRouteApiResultSchema>;
