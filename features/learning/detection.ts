import { LEARNING_OBJECT_QUALITY_CONFIG, normalizeLearningText } from "@/features/learning/quality";
import type {
  ComparableLearningObject,
  LearningObjectDuplicateLink,
} from "@/features/learning/types";

export interface LearningObjectDuplicateDetector {
  detect(items: readonly ComparableLearningObject[]): LearningObjectDuplicateLink[];
}

export class LexicalLearningObjectDuplicateDetector implements LearningObjectDuplicateDetector {
  detect(items: readonly ComparableLearningObject[]): LearningObjectDuplicateLink[] {
    const visible = items.filter((item) => item.status !== "deleted");
    const links: LearningObjectDuplicateLink[] = [];
    for (let leftIndex = 0; leftIndex < visible.length; leftIndex += 1) {
      const left = visible[leftIndex];
      if (!left) continue;
      for (let rightIndex = leftIndex + 1; rightIndex < visible.length; rightIndex += 1) {
        const right = visible[rightIndex];
        if (!right) continue;
        const sameKnowledge = left.knowledgeItemId === right.knowledgeItemId;
        const sameEvidence = normalizeLearningText(left.sourceExcerpt) === normalizeLearningText(right.sourceExcerpt)
          || sameSet(left.sourceChunkIds, right.sourceChunkIds);
        const promptSimilarity = trigramJaccard(left.normalizedPrompt, right.normalizedPrompt);
        const answerSimilarity = trigramJaccard(left.normalizedAnswer, right.normalizedAnswer);
        const similarity = clamp(
          promptSimilarity * 0.62 + answerSimilarity * 0.28 + (sameKnowledge ? 0.06 : 0) + (sameEvidence ? 0.04 : 0),
        );
        if (similarity < LEARNING_OBJECT_QUALITY_CONFIG.duplicateSimilarityThreshold
          && !(sameKnowledge && sameEvidence && similarity >= LEARNING_OBJECT_QUALITY_CONFIG.nearDuplicateSimilarityThreshold)) {
          continue;
        }
        const [objectAId, objectBId] = left.id < right.id
          ? [left.id, right.id]
          : [right.id, left.id];
        links.push({
          objectAId,
          objectBId,
          similarityScore: Number(similarity.toFixed(3)),
          rationale: sameKnowledge && sameEvidence
            ? "同一Knowledge Item・同一根拠でprompt/answerが近似しています"
            : "正規化したpromptとanswerが近似しています",
        });
      }
    }
    return links;
  }
}

function trigramJaccard(left: string, right: string): number {
  if (!left || !right) return 0;
  if (left === right) return 1;
  const leftSet = ngrams(left, 3);
  const rightSet = ngrams(right, 3);
  const intersection = [...leftSet].filter((value) => rightSet.has(value)).length;
  const union = new Set([...leftSet, ...rightSet]).size;
  return union === 0 ? 0 : intersection / union;
}

function ngrams(value: string, size: number): Set<string> {
  if (value.length <= size) return new Set([value]);
  const result = new Set<string>();
  for (let index = 0; index <= value.length - size; index += 1) {
    result.add(value.slice(index, index + size));
  }
  return result;
}

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  const a = new Set(left);
  const b = new Set(right);
  return a.size === b.size && [...a].every((value) => b.has(value));
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}
