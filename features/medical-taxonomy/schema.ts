import { z } from "zod";
import {
  MEDICAL_TAXONOMY_VERSION,
  medicalTaxonomyCodeSchema,
  medicalTaxonomyDimensionSchema,
} from "@/features/medical-taxonomy/definitions";

export const medicalTaxonomyAssignmentRoleSchema = z.enum(["primary", "secondary"]);
export const medicalTaxonomyAssignmentSourceSchema = z.enum([
  "deterministic_backfill",
  "generation",
  "user",
  "sample_template",
]);
export const medicalTaxonomyReviewStatusSchema = z.enum(["suggested", "confirmed", "rejected"]);

export const medicalTaxonomyTermSchema = z.object({
  id: z.uuid(),
  taxonomyVersion: z.literal(MEDICAL_TAXONOMY_VERSION),
  dimension: medicalTaxonomyDimensionSchema,
  code: medicalTaxonomyCodeSchema,
  parentTermId: z.uuid().nullable(),
  labelJa: z.string().min(1),
  labelEn: z.string().min(1),
  description: z.string(),
  sortOrder: z.number().int().positive(),
  isActive: z.boolean(),
});

export const knowledgeItemTaxonomyAssignmentSchema = z.object({
  id: z.uuid(),
  knowledgeItemId: z.uuid(),
  taxonomyTermId: z.uuid(),
  assignmentRole: medicalTaxonomyAssignmentRoleSchema,
  assignmentSource: medicalTaxonomyAssignmentSourceSchema,
  reviewStatus: medicalTaxonomyReviewStatusSchema,
  confidence: z.number().min(0).max(1).nullable(),
  classifierVersion: z.string().max(120).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  term: medicalTaxonomyTermSchema,
});

export const medicalTaxonomyFilterSchema = z.object({
  organSystem: z.array(z.string()).default([]),
  knowledgeKind: z.array(z.string()).default([]),
  clinicalTask: z.array(z.string()).default([]),
  reviewStatus: z.array(medicalTaxonomyReviewStatusSchema).default([]),
  unclassified: z.boolean().default(false),
});

export const medicalTaxonomyMutationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add"),
    knowledgeItemId: z.uuid(),
    taxonomyTermId: z.uuid(),
    assignmentRole: medicalTaxonomyAssignmentRoleSchema,
    replacePrimary: z.boolean().default(false),
  }),
  z.object({ action: z.literal("confirm"), assignmentId: z.uuid() }),
  z.object({ action: z.literal("reject"), assignmentId: z.uuid() }),
  z.object({ action: z.literal("delete"), assignmentId: z.uuid() }),
  z.object({ action: z.literal("backfill") }),
]);

export type MedicalTaxonomyTerm = z.infer<typeof medicalTaxonomyTermSchema>;
export type KnowledgeItemTaxonomyAssignment = z.infer<typeof knowledgeItemTaxonomyAssignmentSchema>;
export type MedicalTaxonomyFilter = z.infer<typeof medicalTaxonomyFilterSchema>;
