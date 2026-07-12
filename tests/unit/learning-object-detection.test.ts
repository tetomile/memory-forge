import { describe, expect, it } from "vitest";
import { LexicalLearningObjectDuplicateDetector } from "@/features/learning/detection";
import { normalizeLearningText } from "@/features/learning/quality";
import type { ComparableLearningObject } from "@/features/learning/types";

function object(id: string, prompt: string, answer: string): ComparableLearningObject {
  return {
    id,
    knowledgeItemId: "30000000-0000-4000-8000-000000000001",
    normalizedPrompt: normalizeLearningText(prompt),
    normalizedAnswer: normalizeLearningText(answer),
    sourceExcerpt: "高カリウム血症で心電図変化を認める場合、まずカルシウム製剤を投与する。",
    sourceChunkIds: ["20000000-0000-4000-8000-000000000001"],
    status: "draft",
    userEdited: false,
  };
}

describe("Learning Object duplicate detection", () => {
  it("detects normalized prompt/answer duplicates without deleting them", () => {
    const detector = new LexicalLearningObjectDuplicateDetector();
    const links = detector.detect([
      object("00000000-0000-4000-8000-000000000001", "高K血症で最初に投与する薬剤は何か？", "カルシウム製剤"),
      object("00000000-0000-4000-8000-000000000002", "高Ｋ血症で最初に投与する薬剤は何か。", "カルシウム製剤"),
    ]);
    expect(links).toHaveLength(1);
    expect(links[0]?.similarityScore).toBeGreaterThanOrEqual(0.78);
  });

  it("does not flag unrelated cards", () => {
    const detector = new LexicalLearningObjectDuplicateDetector();
    expect(detector.detect([
      object("00000000-0000-4000-8000-000000000001", "高K血症の治療は？", "カルシウム製剤"),
      object("00000000-0000-4000-8000-000000000002", "心房細動の所見は？", "RR間隔不整"),
    ])).toHaveLength(0);
  });
});
