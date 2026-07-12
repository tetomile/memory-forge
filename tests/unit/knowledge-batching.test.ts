import { describe, expect, it } from "vitest";
import {
  KNOWLEDGE_BATCH_MAX_CHARACTERS,
  buildKnowledgeBatches,
} from "@/features/knowledge/batching";

describe("Knowledge chunk batching", () => {
  it("splits large pages without losing the source chunk or physical page", () => {
    const content = `第1章 記憶\n${"retrieval practice ".repeat(900)}`;
    const batches = buildKnowledgeBatches([{
      id: "11111111-1111-4111-8111-111111111111",
      documentId: "22222222-2222-4222-8222-222222222222",
      pageStart: 12,
      pageEnd: 12,
      headingPath: [],
      rawContent: content,
      normalizedContent: content,
    }]);
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.every((batch) => batch.pageStart === 12 && batch.pageEnd === 12)).toBe(true);
    expect(batches.every((batch) => batch.chunkIds[0] === "11111111-1111-4111-8111-111111111111")).toBe(true);
    expect(batches.every((batch) => batch.segments.reduce((sum, segment) => sum + segment.content.length, 0) <= KNOWLEDGE_BATCH_MAX_CHARACTERS)).toBe(true);
    expect(batches[0]?.headingCandidates).toContain("第1章 記憶");
  });
});
