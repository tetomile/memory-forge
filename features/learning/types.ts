import type { KnowledgeExtractionCandidate } from "@/features/knowledge/schema";
import type {
  LearningObjectCandidate,
  LearningObjectStatus,
  LearningObjectType,
  LearningObjectValidationStatus,
  RegenerationScope,
} from "@/features/learning/schema";
import type { CauseEffectDirection } from "@/features/cause-effect/schema";
import type { GenerationProvenance } from "@/features/generation-versioning/schema";
import type {
  ComparisonAxis,
  ComparisonDifference,
  ComparisonMode,
  ComparisonSimilarity,
} from "@/features/compare-contrast/schema";

export type LearningKnowledgeSource = {
  id: string;
  courseId: string;
  courseTitle: string;
  title: string;
  description: string;
  category: KnowledgeExtractionCandidate["category"];
  importance: KnowledgeExtractionCandidate["importance"];
  estimatedDifficulty: number;
  aiConfidence: number;
  status: "draft" | "needs_review" | "approved" | "hidden" | "deleted";
  sourceDocumentId: string;
  sourceFilename: string;
  sourceStoragePath: string;
  sourcePageStart: number;
  sourcePageEnd: number;
  sourceExcerpt: string;
  sourceChunkIds: string[];
  updatedAt: string;
};

export type LearningObjectGenerationInput = {
  source: LearningKnowledgeSource;
  forceType?: LearningObjectType;
  causeEffectDirection?: CauseEffectDirection;
  comparisonMode?: ComparisonMode;
  purpose: "initial" | "knowledge_item_regeneration";
};

export type LearningObjectValidationInput = {
  source: LearningKnowledgeSource;
  candidates: readonly LearningObjectCandidate[];
};

export type ExistingLearningObject = {
  id: string;
  knowledgeItemId: string;
  type: LearningObjectType;
  schemaVersion?: "learning-object-v1" | "cause-effect-v1" | "compare-contrast-v1";
  direction?: CauseEffectDirection | null;
  cause?: string | null;
  effect?: string | null;
  comparisonMode?: ComparisonMode | null;
  subjectA?: string | null;
  subjectB?: string | null;
  comparisonAxes?: ComparisonAxis[];
  expectedSimilarities?: ComparisonSimilarity[];
  expectedDifferences?: ComparisonDifference[];
  generationProvenance?: GenerationProvenance;
  prompt: string;
  answer: string;
  acceptedAnswers: string[];
  explanation: string;
  hint: string | null;
  misconception: string | null;
  importance: KnowledgeExtractionCandidate["importance"];
  estimatedDifficulty: number;
  aiConfidence: number;
  sourceDocumentId: string;
  sourcePageStart: number;
  sourcePageEnd: number;
  sourceExcerpt: string;
  sourceChunkIds: string[];
  userEdited: boolean;
  status: LearningObjectStatus;
};

export type LearningObjectRegenerationInput = {
  source: LearningKnowledgeSource;
  existing: ExistingLearningObject;
  scope: Exclude<RegenerationScope, "knowledge_item">;
  forceType?: LearningObjectType;
  comparisonMode?: ComparisonMode;
};

export type PersistableLearningObject = {
  id: string;
  knowledgeItemId: string;
  generationItemId: string | null;
  providerItemKey: string;
  type: LearningObjectType;
  schemaVersion: "learning-object-v1" | "cause-effect-v1" | "compare-contrast-v1";
  direction: CauseEffectDirection | null;
  cause: string | null;
  effect: string | null;
  comparisonMode: ComparisonMode | null;
  subjectA: string | null;
  subjectB: string | null;
  comparisonAxes: ComparisonAxis[];
  expectedSimilarities: ComparisonSimilarity[];
  expectedDifferences: ComparisonDifference[];
  generationProvenance: GenerationProvenance;
  prompt: string;
  normalizedPrompt: string;
  answer: string;
  normalizedAnswer: string;
  acceptedAnswers: string[];
  explanation: string;
  hint: string | null;
  misconception: string | null;
  importance: KnowledgeExtractionCandidate["importance"];
  estimatedDifficulty: number;
  aiConfidence: number;
  validationStatus: LearningObjectValidationStatus;
  validationIssues: string[];
  sourceDocumentId: string;
  sourcePageStart: number;
  sourcePageEnd: number;
  sourceExcerpt: string;
  sourceChunkIds: string[];
  status: LearningObjectStatus;
  userEdited: false;
  regenerationOfId: string | null;
  regenerationScope: RegenerationScope | null;
  isRegenerationCandidate: boolean;
  generatedAt: string;
};

export type ComparableLearningObject = {
  id: string;
  knowledgeItemId: string;
  normalizedPrompt: string;
  normalizedAnswer: string;
  sourceExcerpt: string;
  sourceChunkIds: string[];
  status: LearningObjectStatus;
  userEdited: boolean;
};

export type LearningObjectDuplicateLink = {
  objectAId: string;
  objectBId: string;
  similarityScore: number;
  rationale: string;
};

export type LearningGenerationJob = {
  id: string;
  documentId: string;
  status: "pending" | "processing" | "completed" | "failed" | "needs_review";
  currentStep: string;
  progress: number;
  totalItems: number;
  processedItems: number;
  failedItems: number;
  attemptCount: number;
  errorMessage: string | null;
};

export type LearningGenerationCheckpoint = {
  id: string;
  jobId: string;
  knowledgeItemId: string;
  inputHash: string;
  status: "pending" | "processing" | "completed" | "failed" | "needs_review";
  attemptCount: number;
  errorMessage: string | null;
};
