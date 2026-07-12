import type {
  KnowledgeBatch,
  KnowledgeChunkSegment,
  KnowledgeSourceChunk,
} from "@/features/knowledge/types";

export const KNOWLEDGE_BATCH_MAX_CHARACTERS = 12_000;
export const KNOWLEDGE_SEGMENT_MAX_CHARACTERS = 6_000;
const SEGMENT_OVERLAP_CHARACTERS = 300;
const MAX_SEGMENTS_PER_BATCH = 4;

export function buildKnowledgeBatches(
  chunks: readonly KnowledgeSourceChunk[],
): KnowledgeBatch[] {
  const segments = chunks
    .flatMap(toSegments)
    .filter((segment) => segment.content.trim().length > 0);
  const batches: KnowledgeBatch[] = [];
  let current: KnowledgeChunkSegment[] = [];
  let characterCount = 0;

  const flush = () => {
    if (current.length === 0) return;
    const chunkIds = [...new Set(current.map((segment) => segment.chunkId))];
    const pageStart = Math.min(...current.map((segment) => segment.pageStart));
    const pageEnd = Math.max(...current.map((segment) => segment.pageEnd));
    const headingCandidates = inferHeadingCandidates(current);
    batches.push({
      batchIndex: batches.length,
      inputHash: stableInputHash(current),
      pageStart,
      pageEnd,
      chunkIds,
      segments: current,
      headingCandidates,
    });
    current = [];
    characterCount = 0;
  };

  for (const segment of segments) {
    const exceedsCharacters = characterCount + segment.content.length > KNOWLEDGE_BATCH_MAX_CHARACTERS;
    const exceedsSegments = current.length >= MAX_SEGMENTS_PER_BATCH;
    if (current.length > 0 && (exceedsCharacters || exceedsSegments)) flush();
    current.push(segment);
    characterCount += segment.content.length;
  }
  flush();
  return batches;
}

function toSegments(chunk: KnowledgeSourceChunk): KnowledgeChunkSegment[] {
  const content = (chunk.normalizedContent || chunk.rawContent).trim();
  if (!content) return [];
  if (content.length <= KNOWLEDGE_SEGMENT_MAX_CHARACTERS) {
    return [{
      segmentId: `${chunk.id}:0`,
      chunkId: chunk.id,
      pageStart: chunk.pageStart,
      pageEnd: chunk.pageEnd,
      headingPath: chunk.headingPath,
      content,
    }];
  }

  const segments: KnowledgeChunkSegment[] = [];
  const step = KNOWLEDGE_SEGMENT_MAX_CHARACTERS - SEGMENT_OVERLAP_CHARACTERS;
  for (let offset = 0; offset < content.length; offset += step) {
    segments.push({
      segmentId: `${chunk.id}:${offset}`,
      chunkId: chunk.id,
      pageStart: chunk.pageStart,
      pageEnd: chunk.pageEnd,
      headingPath: chunk.headingPath,
      content: content.slice(offset, offset + KNOWLEDGE_SEGMENT_MAX_CHARACTERS),
    });
    if (offset + KNOWLEDGE_SEGMENT_MAX_CHARACTERS >= content.length) break;
  }
  return segments;
}

export function inferHeadingCandidates(
  segments: readonly KnowledgeChunkSegment[],
): string[] {
  const candidates = new Set<string>();
  for (const segment of segments) {
    for (const heading of segment.headingPath) {
      const normalized = heading.trim();
      if (normalized) candidates.add(normalized);
    }
    for (const line of segment.content.split(/\r?\n/u)) {
      const value = line.trim();
      if (value.length < 2 || value.length > 100) continue;
      const numbered = /^(?:第.{1,12}[章節]|chapter\s+\d+|section\s+\d+|\d+(?:\.\d+){0,4}[.)]?\s+\S)/iu.test(value);
      const shortHeading = value.length <= 48 && !/[。.!?！？]$/u.test(value);
      if (numbered || shortHeading) candidates.add(value);
      if (candidates.size >= 16) return [...candidates];
    }
  }
  return [...candidates];
}

function stableInputHash(segments: readonly KnowledgeChunkSegment[]): string {
  let hash = 2_166_136_261;
  const input = segments
    .map((segment) => `${segment.segmentId}|${segment.pageStart}|${segment.pageEnd}|${segment.content}`)
    .join("\n");
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
