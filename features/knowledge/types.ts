import type { z } from "zod";
import type {
  knowledgeCategorySchema,
  knowledgeHierarchyLevelSchema,
  knowledgeImportanceSchema,
  knowledgeStatusSchema,
} from "@/features/knowledge/schema";

export type KnowledgeCategory = z.infer<typeof knowledgeCategorySchema>;
export type KnowledgeImportance = z.infer<typeof knowledgeImportanceSchema>;
export type KnowledgeStatus = z.infer<typeof knowledgeStatusSchema>;
export type KnowledgeHierarchyLevel = z.infer<typeof knowledgeHierarchyLevelSchema>;

export type KnowledgeSourceChunk = {
  id: string;
  documentId: string;
  pageStart: number;
  pageEnd: number;
  headingPath: readonly string[];
  rawContent: string;
  normalizedContent: string;
};

export type KnowledgeChunkSegment = {
  segmentId: string;
  chunkId: string;
  pageStart: number;
  pageEnd: number;
  headingPath: readonly string[];
  content: string;
};

export type KnowledgeBatch = {
  batchIndex: number;
  inputHash: string;
  pageStart: number;
  pageEnd: number;
  chunkIds: readonly string[];
  segments: readonly KnowledgeChunkSegment[];
  headingCandidates: readonly string[];
};

export type PersistableKnowledgeItem = {
  id: string;
  providerItemKey: string;
  generationBatchId: string;
  courseId: string;
  parentId: string | null;
  hierarchyLevel: KnowledgeHierarchyLevel;
  hierarchyPath: readonly string[];
  title: string;
  normalizedTitle: string;
  description: string;
  category: KnowledgeCategory;
  importance: KnowledgeImportance;
  estimatedDifficulty: number;
  aiConfidence: number;
  sourceDocumentId: string;
  sourcePageStart: number;
  sourcePageEnd: number;
  sourceExcerpt: string;
  sourceChunkIds: readonly string[];
  prerequisiteIds: readonly string[];
  relatedIds: readonly string[];
  status: KnowledgeStatus;
};

export type ComparableKnowledgeItem = {
  id: string;
  courseId: string;
  parentId: string | null;
  hierarchyLevel: KnowledgeHierarchyLevel;
  hierarchyPath: readonly string[];
  title: string;
  normalizedTitle: string;
  description: string;
  sourceDocumentId: string;
  sourceExcerpt: string;
  status: KnowledgeStatus;
  userConfirmed: boolean;
  userEdited: boolean;
};

export type KnowledgeCandidateKind = "duplicate" | "contradiction";

export type KnowledgeCandidateLink = {
  itemAId: string;
  itemBId: string;
  courseId: string;
  kind: KnowledgeCandidateKind;
  similarityScore: number;
  rationale: string;
};

export type KnowledgeJobStatus = "pending" | "processing" | "completed" | "failed" | "needs_review";

export type KnowledgeBatchSnapshot = {
  id: string;
  jobId: string;
  batchIndex: number;
  inputHash: string;
  status: KnowledgeJobStatus;
  attemptCount: number;
  errorMessage: string | null;
};

export type KnowledgeJobSnapshot = {
  id: string;
  documentId: string;
  status: KnowledgeJobStatus;
  currentStep: string;
  progress: number;
  attemptCount: number;
  errorMessage: string | null;
};
