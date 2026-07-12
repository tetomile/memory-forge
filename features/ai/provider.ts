import type { KnowledgeBatch } from "@/features/knowledge/types";
import type {
  LearningObjectGenerationInput,
  LearningObjectRegenerationInput,
  LearningObjectValidationInput,
} from "@/features/learning/types";

export type KnowledgeExtractionInput = {
  documentId: string;
  filename: string;
  courseTitle: string;
  subject: string;
  batch: KnowledgeBatch;
};

export interface LearningContentProvider {
  extractKnowledgeItems(input: KnowledgeExtractionInput): Promise<unknown>;
  generateLearningObjects(input: LearningObjectGenerationInput): Promise<unknown>;
  validateLearningObjects(input: LearningObjectValidationInput): Promise<unknown>;
  regenerateLearningObject(input: LearningObjectRegenerationInput): Promise<unknown>;
}
