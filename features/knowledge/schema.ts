import { z } from "zod";

export const knowledgeCategorySchema = z.enum([
  "definition",
  "cause",
  "mechanism",
  "feature",
  "comparison",
  "number",
  "sequence",
  "application",
  "other",
]);

export const knowledgeImportanceSchema = z.enum([
  "essential",
  "important",
  "standard",
  "advanced",
  "excluded",
]);

export const knowledgeStatusSchema = z.enum([
  "draft",
  "needs_review",
  "approved",
  "hidden",
  "deleted",
]);

export const knowledgeHierarchyLevelSchema = z.enum([
  "chapter",
  "heading",
  "theme",
  "concept",
]);

export const knowledgeExtractionCandidateSchema = z.object({
  localId: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/),
  parentLocalId: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/).nullable(),
  hierarchyLevel: knowledgeHierarchyLevelSchema,
  hierarchyPath: z.array(z.string().min(1).max(200)).max(6),
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().min(1).max(4000),
  category: knowledgeCategorySchema,
  importance: knowledgeImportanceSchema,
  estimatedDifficulty: z.number().min(0).max(1),
  aiConfidence: z.number().min(0).max(1),
  sourcePageStart: z.number().int().positive(),
  sourcePageEnd: z.number().int().positive(),
  sourceExcerpt: z.string().trim().min(1).max(1600),
  sourceChunkIds: z.array(z.uuid()).min(1).max(12),
  prerequisiteLocalIds: z.array(z.string().min(1).max(64)).max(24),
  relatedLocalIds: z.array(z.string().min(1).max(64)).max(24),
}).superRefine((value, context) => {
  if (value.sourcePageEnd < value.sourcePageStart) {
    context.addIssue({
      code: "custom",
      path: ["sourcePageEnd"],
      message: "sourcePageEnd must be greater than or equal to sourcePageStart",
    });
  }
});

export const knowledgeExtractionOutputSchema = z.object({
  items: z.array(knowledgeExtractionCandidateSchema).max(40),
});

export const knowledgeItemSchema = z.object({
  id: z.uuid(),
  courseId: z.uuid(),
  parentId: z.uuid().nullable(),
  hierarchyLevel: knowledgeHierarchyLevelSchema,
  hierarchyPath: z.array(z.string()),
  title: z.string().min(1).max(300),
  description: z.string(),
  category: knowledgeCategorySchema,
  importance: knowledgeImportanceSchema,
  estimatedDifficulty: z.number().min(0).max(1),
  aiConfidence: z.number().min(0).max(1),
  sourceDocumentId: z.uuid(),
  sourcePageStart: z.number().int().positive(),
  sourcePageEnd: z.number().int().positive(),
  sourceExcerpt: z.string().min(1),
  sourceChunkIds: z.array(z.uuid()).min(1),
  prerequisiteIds: z.array(z.uuid()),
  relatedIds: z.array(z.uuid()),
  status: knowledgeStatusSchema,
  userConfirmed: z.boolean(),
  userEdited: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type KnowledgeExtractionCandidate = z.infer<typeof knowledgeExtractionCandidateSchema>;
export type KnowledgeExtractionOutput = z.infer<typeof knowledgeExtractionOutputSchema>;
export type KnowledgeItem = z.infer<typeof knowledgeItemSchema>;
