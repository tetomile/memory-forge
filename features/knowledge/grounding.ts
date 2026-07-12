import {
  knowledgeExtractionOutputSchema,
  type KnowledgeExtractionCandidate,
} from "@/features/knowledge/schema";
import type { KnowledgeBatch } from "@/features/knowledge/types";

export const LOW_CONFIDENCE_THRESHOLD = 0.7;

export class KnowledgeGroundingError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "KnowledgeGroundingError";
  }
}

export function parseAndGroundKnowledgeOutput(
  output: unknown,
  batch: KnowledgeBatch,
): KnowledgeExtractionCandidate[] {
  const parsed = knowledgeExtractionOutputSchema.safeParse(output);
  if (!parsed.success) {
    throw new KnowledgeGroundingError("LLMの構造化出力がKnowledge Itemスキーマに一致しません", {
      cause: parsed.error,
    });
  }

  const ids = new Set(parsed.data.items.map((item) => item.localId));
  if (ids.size !== parsed.data.items.length) {
    throw new KnowledgeGroundingError("LLM出力内でKnowledge Item IDが重複しています");
  }

  const uniqueEvidence = new Set<string>();
  for (const item of parsed.data.items) {
    validateReferences(item, ids);
    validateEvidence(item, batch);
    const evidenceKey = `${normalizeEvidence(item.title)}|${normalizeEvidence(item.sourceExcerpt)}`;
    if (uniqueEvidence.has(evidenceKey)) {
      throw new KnowledgeGroundingError("同じ根拠から重複したKnowledge Itemが生成されました");
    }
    uniqueEvidence.add(evidenceKey);
  }
  validateParentCycles(parsed.data.items);
  return parsed.data.items;
}

export function normalizeEvidence(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("ja")
    .replace(/\s+/gu, "")
    .replace(/[\p{P}\p{S}]/gu, "");
}

function validateReferences(item: KnowledgeExtractionCandidate, ids: ReadonlySet<string>): void {
  if (item.parentLocalId && !ids.has(item.parentLocalId)) {
    throw new KnowledgeGroundingError(`parentLocalId ${item.parentLocalId} が同じbatch内にありません`);
  }
  if (item.parentLocalId === item.localId) {
    throw new KnowledgeGroundingError("Knowledge Itemは自分自身をparentにできません");
  }
  for (const relationId of [...item.prerequisiteLocalIds, ...item.relatedLocalIds]) {
    if (!ids.has(relationId)) {
      throw new KnowledgeGroundingError(`関連ID ${relationId} が同じbatch内にありません`);
    }
    if (relationId === item.localId) {
      throw new KnowledgeGroundingError("Knowledge Itemは自分自身を関連項目にできません");
    }
  }
}

function validateEvidence(item: KnowledgeExtractionCandidate, batch: KnowledgeBatch): void {
  const selected = batch.segments.filter((segment) => item.sourceChunkIds.includes(segment.chunkId));
  const selectedChunkIds = new Set(selected.map((segment) => segment.chunkId));
  if (selectedChunkIds.size !== new Set(item.sourceChunkIds).size) {
    throw new KnowledgeGroundingError("sourceChunkIdsに現在のbatch外のchunkが含まれています");
  }
  const pageStart = Math.min(...selected.map((segment) => segment.pageStart));
  const pageEnd = Math.max(...selected.map((segment) => segment.pageEnd));
  if (item.sourcePageStart !== pageStart || item.sourcePageEnd !== pageEnd) {
    throw new KnowledgeGroundingError("LLM出力のページ範囲が根拠chunkの実ページと一致しません");
  }
  const source = normalizeEvidence(selected.map((segment) => segment.content).join("\n"));
  const excerpt = normalizeEvidence(item.sourceExcerpt);
  if (!excerpt || !source.includes(excerpt)) {
    throw new KnowledgeGroundingError("sourceExcerptが指定されたdocument_chunks内に存在しません");
  }
}

function validateParentCycles(items: readonly KnowledgeExtractionCandidate[]): void {
  const parentById = new Map(items.map((item) => [item.localId, item.parentLocalId]));
  for (const item of items) {
    const visited = new Set<string>();
    let current: string | null = item.localId;
    while (current) {
      if (visited.has(current)) {
        throw new KnowledgeGroundingError("Knowledge Item階層に循環があります");
      }
      visited.add(current);
      current = parentById.get(current) ?? null;
    }
  }
}
