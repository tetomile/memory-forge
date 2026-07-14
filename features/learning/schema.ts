import { z } from "zod";
import { knowledgeImportanceSchema } from "@/features/knowledge/schema";
import {
  CAUSE_EFFECT_SCHEMA_VERSION,
  causeEffectDirectionSchema,
  generationProvenanceSchema,
} from "@/features/cause-effect/schema";
import {
  COMPARE_CONTRAST_SCHEMA_VERSION,
  compareContrastFieldsSchema,
  comparisonAxisSchema,
  comparisonDifferenceSchema,
  comparisonModeSchema,
  comparisonSimilaritySchema,
} from "@/features/compare-contrast/schema";

export const learningObjectTypeSchema = z.enum(["atomic_qa", "cloze", "cause_effect", "compare_contrast"]);
export const learningObjectValidationStatusSchema = z.enum([
  "pending",
  "valid",
  "needs_review",
  "rejected",
]);
export const learningObjectStatusSchema = z.enum([
  "draft",
  "needs_review",
  "approved",
  "hidden",
  "deleted",
]);
export const regenerationScopeSchema = z.enum([
  "full",
  "knowledge_item",
  "force_atomic_qa",
  "force_cloze",
  "force_cause_effect",
  "force_compare_contrast",
  "prompt_only",
  "explanation_only",
]);

export const learningObjectCandidateSchema = z.object({
  localId: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/),
  type: learningObjectTypeSchema,
  schemaVersion: z.enum(["learning-object-v1", CAUSE_EFFECT_SCHEMA_VERSION, COMPARE_CONTRAST_SCHEMA_VERSION]).default("learning-object-v1"),
  direction: causeEffectDirectionSchema.nullable().default(null),
  cause: z.string().trim().min(1).max(1000).nullable().default(null),
  effect: z.string().trim().min(1).max(1000).nullable().default(null),
  comparisonMode: comparisonModeSchema.nullable().default(null),
  subjectA: z.string().trim().min(1).max(300).nullable().default(null),
  subjectB: z.string().trim().min(1).max(300).nullable().default(null),
  comparisonAxes: z.array(comparisonAxisSchema).max(4).default([]),
  expectedSimilarities: z.array(comparisonSimilaritySchema).max(4).default([]),
  expectedDifferences: z.array(comparisonDifferenceSchema).max(4).default([]),
  prompt: z.string().trim().min(1).max(2000),
  answer: z.string().trim().min(1).max(1000),
  acceptedAnswers: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  explanation: z.string().trim().min(1).max(4000),
  hint: z.string().trim().min(1).max(1000).nullable(),
  misconception: z.string().trim().min(1).max(2000).nullable(),
  importance: knowledgeImportanceSchema,
  estimatedDifficulty: z.number().min(0).max(1),
  aiConfidence: z.number().min(0).max(1),
  sourceDocumentId: z.uuid(),
  sourcePageStart: z.number().int().positive(),
  sourcePageEnd: z.number().int().positive(),
  sourceExcerpt: z.string().trim().min(1).max(2000),
  sourceChunkIds: z.array(z.uuid()).min(1).max(24),
}).superRefine((value, context) => {
  if (value.sourcePageEnd < value.sourcePageStart) {
    context.addIssue({
      code: "custom",
      path: ["sourcePageEnd"],
      message: "sourcePageEnd must be greater than or equal to sourcePageStart",
    });
  }
  const blankCount = value.prompt.split("{{blank}}").length - 1;
  if (value.type === "cloze" && blankCount !== 1) {
    context.addIssue({
      code: "custom",
      path: ["prompt"],
      message: "Cloze prompt must contain exactly one {{blank}} placeholder",
    });
  }
  if (value.type === "atomic_qa" && blankCount !== 0) {
    context.addIssue({
      code: "custom",
      path: ["prompt"],
      message: "Atomic Q&A prompt cannot contain a {{blank}} placeholder",
    });
  }
  if (value.type === "cause_effect") {
    if (value.schemaVersion !== CAUSE_EFFECT_SCHEMA_VERSION) {
      context.addIssue({ code: "custom", path: ["schemaVersion"], message: "Cause/Effect must use cause-effect-v1" });
    }
    if (!value.direction || !value.cause || !value.effect) {
      context.addIssue({ code: "custom", path: ["direction"], message: "Cause/Effect requires direction, cause, and effect" });
    }
    if (blankCount !== 0) context.addIssue({ code: "custom", path: ["prompt"], message: "Cause/Effect prompt cannot contain {{blank}}" });
    if (value.comparisonMode !== null || value.subjectA !== null || value.subjectB !== null
      || value.comparisonAxes.length > 0 || value.expectedSimilarities.length > 0 || value.expectedDifferences.length > 0) {
      context.addIssue({ code: "custom", path: ["comparisonMode"], message: "Cause/Effect cannot contain Compare/Contrast fields" });
    }
  } else if (value.type === "compare_contrast") {
    const comparison = compareContrastFieldsSchema.safeParse({
      schemaVersion: value.schemaVersion,
      comparisonMode: value.comparisonMode,
      subjectA: value.subjectA,
      subjectB: value.subjectB,
      comparisonAxes: value.comparisonAxes,
      expectedSimilarities: value.expectedSimilarities,
      expectedDifferences: value.expectedDifferences,
    });
    if (!comparison.success) {
      for (const issue of comparison.error.issues) {
        context.addIssue({ code: "custom", path: issue.path, message: issue.message });
      }
    }
    if (blankCount !== 0) context.addIssue({ code: "custom", path: ["prompt"], message: "Compare/Contrast prompt cannot contain {{blank}}" });
    if (value.direction !== null || value.cause !== null || value.effect !== null) {
      context.addIssue({ code: "custom", path: ["direction"], message: "Compare/Contrast cannot contain Cause/Effect fields" });
    }
  } else if (value.schemaVersion !== "learning-object-v1" || value.direction !== null || value.cause !== null || value.effect !== null
    || value.comparisonMode !== null || value.subjectA !== null || value.subjectB !== null
    || value.comparisonAxes.length > 0 || value.expectedSimilarities.length > 0 || value.expectedDifferences.length > 0) {
    context.addIssue({ code: "custom", path: ["schemaVersion"], message: "Atomic Q&A and Cloze cannot contain structured Cause/Effect or Compare/Contrast fields" });
  }
});

export const learningObjectGenerationOutputSchema = z.object({
  objects: z.array(learningObjectCandidateSchema).min(1).max(4),
});

export const learningObjectValidationResultSchema = z.object({
  localId: z.string().min(1).max(64),
  verdict: z.enum(["valid", "needs_review", "rejected"]),
  issues: z.array(z.string().trim().min(1).max(300)).max(20),
});

export const learningObjectValidationOutputSchema = z.object({
  results: z.array(learningObjectValidationResultSchema).min(1).max(4),
});

export const learningObjectSchema = z.object({
  id: z.uuid(),
  knowledgeItemId: z.uuid(),
  type: learningObjectTypeSchema,
  schemaVersion: z.enum(["learning-object-v1", CAUSE_EFFECT_SCHEMA_VERSION, COMPARE_CONTRAST_SCHEMA_VERSION]).default("learning-object-v1"),
  direction: causeEffectDirectionSchema.nullable().default(null),
  cause: z.string().nullable().default(null),
  effect: z.string().nullable().default(null),
  comparisonMode: comparisonModeSchema.nullable().default(null),
  subjectA: z.string().nullable().default(null),
  subjectB: z.string().nullable().default(null),
  comparisonAxes: z.array(comparisonAxisSchema).default([]),
  expectedSimilarities: z.array(comparisonSimilaritySchema).default([]),
  expectedDifferences: z.array(comparisonDifferenceSchema).default([]),
  generationProvenance: generationProvenanceSchema.default({
    schemaVersion: "generation-provenance-v1",
    providerId: "legacy",
    modelId: "legacy",
    promptVersion: "learning-object-v1",
    routerVersion: null,
    routeDecisionId: null,
  }),
  prompt: z.string().min(1),
  answer: z.string().min(1),
  acceptedAnswers: z.array(z.string()),
  explanation: z.string().min(1),
  hint: z.string().nullable(),
  misconception: z.string().nullable(),
  importance: knowledgeImportanceSchema,
  estimatedDifficulty: z.number().min(0).max(1),
  aiConfidence: z.number().min(0).max(1),
  validationStatus: learningObjectValidationStatusSchema,
  validationIssues: z.array(z.string()),
  sourceDocumentId: z.uuid(),
  sourcePageStart: z.number().int().positive(),
  sourcePageEnd: z.number().int().positive(),
  sourceExcerpt: z.string().min(1),
  sourceChunkIds: z.array(z.uuid()).min(1),
  status: learningObjectStatusSchema,
  userEdited: z.boolean(),
  generatedAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type LearningObjectCandidate = z.infer<typeof learningObjectCandidateSchema>;
export type LearningObjectGenerationOutput = z.infer<typeof learningObjectGenerationOutputSchema>;
export type LearningObjectValidationOutput = z.infer<typeof learningObjectValidationOutputSchema>;
export type LearningObject = z.infer<typeof learningObjectSchema>;
export type LearningObjectType = z.infer<typeof learningObjectTypeSchema>;
export type LearningObjectValidationStatus = z.infer<typeof learningObjectValidationStatusSchema>;
export type LearningObjectStatus = z.infer<typeof learningObjectStatusSchema>;
export type RegenerationScope = z.infer<typeof regenerationScopeSchema>;
