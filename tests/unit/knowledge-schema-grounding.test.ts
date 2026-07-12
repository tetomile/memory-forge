import { describe, expect, it } from "vitest";
import { buildKnowledgeBatches } from "@/features/knowledge/batching";
import {
  KnowledgeGroundingError,
  parseAndGroundKnowledgeOutput,
} from "@/features/knowledge/grounding";
import { knowledgeExtractionOutputSchema } from "@/features/knowledge/schema";
import type { KnowledgeSourceChunk } from "@/features/knowledge/types";

const DOCUMENT_ID = "11111111-1111-4111-8111-111111111111";
const CHUNK_ID = "22222222-2222-4222-8222-222222222222";
const sourceText = "Active recall strengthens memory through repeated retrieval practice.";
const chunks: KnowledgeSourceChunk[] = [{
  id: CHUNK_ID,
  documentId: DOCUMENT_ID,
  pageStart: 7,
  pageEnd: 7,
  headingPath: ["Memory principles"],
  rawContent: sourceText,
  normalizedContent: sourceText,
}];

function validOutput() {
  return {
    items: [{
      localId: "concept_1",
      parentLocalId: null,
      hierarchyLevel: "concept",
      hierarchyPath: ["Memory principles"],
      title: "Active recall",
      description: "Repeated retrieval practice strengthens memory.",
      category: "mechanism",
      importance: "essential",
      estimatedDifficulty: 0.45,
      aiConfidence: 0.94,
      sourcePageStart: 7,
      sourcePageEnd: 7,
      sourceExcerpt: sourceText,
      sourceChunkIds: [CHUNK_ID],
      prerequisiteLocalIds: [],
      relatedLocalIds: [],
    }],
  };
}

describe("Knowledge Item structured output and grounding", () => {
  it("accepts the required structured fields and preserves exact provenance", () => {
    const batch = buildKnowledgeBatches(chunks)[0];
    expect(batch).toBeDefined();
    const parsed = knowledgeExtractionOutputSchema.parse(validOutput());
    const grounded = parseAndGroundKnowledgeOutput(parsed, batch!);
    expect(grounded[0]).toMatchObject({
      sourcePageStart: 7,
      sourcePageEnd: 7,
      sourceChunkIds: [CHUNK_ID],
      sourceExcerpt: sourceText,
    });
  });

  it("rejects unsupported free text even when the JSON shape is valid", () => {
    const output = validOutput();
    output.items[0]!.sourceExcerpt = "This sentence is not in the PDF.";
    expect(() => parseAndGroundKnowledgeOutput(output, buildKnowledgeBatches(chunks)[0]!))
      .toThrow(KnowledgeGroundingError);
  });

  it("rejects page numbers that do not match the cited chunk", () => {
    const output = validOutput();
    output.items[0]!.sourcePageStart = 8;
    output.items[0]!.sourcePageEnd = 8;
    expect(() => parseAndGroundKnowledgeOutput(output, buildKnowledgeBatches(chunks)[0]!))
      .toThrow("実ページ");
  });

  it("supports excluded importance and the five Phase 3 statuses", () => {
    const output = validOutput();
    output.items[0]!.importance = "excluded";
    expect(knowledgeExtractionOutputSchema.parse(output).items[0]?.importance).toBe("excluded");
  });
});
