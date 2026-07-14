import {
  learningObjectGenerationOutputSchema,
  learningObjectValidationOutputSchema,
  type LearningObjectCandidate,
  type LearningObjectValidationOutput,
} from "@/features/learning/schema";
import {
  normalizeAcceptedAnswers,
  normalizeLearningText,
} from "@/features/learning/quality";
import type { LearningKnowledgeSource } from "@/features/learning/types";

export class LearningObjectGroundingError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "LearningObjectGroundingError";
  }
}

export function parseAndGroundLearningObjects(
  raw: unknown,
  source: LearningKnowledgeSource,
): LearningObjectCandidate[] {
  const parsed = learningObjectGenerationOutputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new LearningObjectGroundingError("Learning Objectの構造化出力がZodスキーマに一致しません", {
      cause: parsed.error,
    });
  }
  const localIds = new Set<string>();
  const semanticKeys = new Set<string>();
  if (parsed.data.objects.filter((candidate) => candidate.type === "cause_effect").length > 1) {
    throw new LearningObjectGroundingError("1つのKnowledge Itemから生成できるCause/Effect候補は1件です");
  }
  if (parsed.data.objects.filter((candidate) => candidate.type === "compare_contrast").length > 1) {
    throw new LearningObjectGroundingError("1つのKnowledge Itemから生成できるCompare/Contrast候補は1件です");
  }
  return parsed.data.objects.map((candidate) => {
    if (localIds.has(candidate.localId)) {
      throw new LearningObjectGroundingError(`localId ${candidate.localId} が重複しています`);
    }
    localIds.add(candidate.localId);
    const normalized = {
      ...candidate,
      acceptedAnswers: normalizeAcceptedAnswers(candidate.answer, candidate.acceptedAnswers),
      hint: candidate.hint?.trim() || null,
      misconception: candidate.misconception?.trim() || null,
      sourceChunkIds: [...new Set(candidate.sourceChunkIds)],
    };
    assertExactProvenance(normalized, source);
    const semanticKey = `${normalized.type}:${normalizeLearningText(normalized.prompt)}:${normalizeLearningText(normalized.answer)}`;
    if (semanticKeys.has(semanticKey)) {
      throw new LearningObjectGroundingError("同じ学習目的のLearning Objectが同一出力内で重複しています");
    }
    semanticKeys.add(semanticKey);
    return normalized;
  });
}

export function parseLearningObjectValidation(
  raw: unknown,
  candidates: readonly LearningObjectCandidate[],
): LearningObjectValidationOutput {
  const parsed = learningObjectValidationOutputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new LearningObjectGroundingError("品質検証出力がZodスキーマに一致しません", { cause: parsed.error });
  }
  const expected = new Set(candidates.map((candidate) => candidate.localId));
  const actual = new Set(parsed.data.results.map((result) => result.localId));
  if (expected.size !== actual.size || [...expected].some((id) => !actual.has(id))) {
    throw new LearningObjectGroundingError("品質検証結果が生成候補と一対一で対応していません");
  }
  return parsed.data;
}

function assertExactProvenance(
  candidate: LearningObjectCandidate,
  source: LearningKnowledgeSource,
): void {
  if (candidate.sourceDocumentId !== source.sourceDocumentId) {
    throw new LearningObjectGroundingError("sourceDocumentIdがKnowledge Itemと一致しません");
  }
  if (candidate.sourcePageStart !== source.sourcePageStart
    || candidate.sourcePageEnd !== source.sourcePageEnd) {
    throw new LearningObjectGroundingError("source page rangeがKnowledge Itemと一致しません");
  }
  if (!sameSet(candidate.sourceChunkIds, source.sourceChunkIds)) {
    throw new LearningObjectGroundingError("sourceChunkIdsがKnowledge Itemと一致しません");
  }
  if (normalizeLearningText(candidate.sourceExcerpt) !== normalizeLearningText(source.sourceExcerpt)) {
    throw new LearningObjectGroundingError("sourceExcerptがKnowledge Itemの根拠文章と一致しません");
  }
}

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  const a = new Set(left);
  const b = new Set(right);
  return a.size === b.size && [...a].every((value) => b.has(value));
}
