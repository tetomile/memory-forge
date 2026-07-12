import { describe, expect, it } from "vitest";
import { LexicalKnowledgeCandidateDetector } from "@/features/knowledge/detection";
import type { ComparableKnowledgeItem } from "@/features/knowledge/types";

function item(overrides: Partial<ComparableKnowledgeItem>): ComparableKnowledgeItem {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    courseId: "22222222-2222-4222-8222-222222222222",
    parentId: null,
    hierarchyLevel: "concept",
    hierarchyPath: ["Memory"],
    title: "Spaced repetition",
    normalizedTitle: "spacedrepetition",
    description: "Review intervals increase over time.",
    sourceDocumentId: "33333333-3333-4333-8333-333333333333",
    sourceExcerpt: "Review intervals increase over time.",
    status: "draft",
    userConfirmed: false,
    userEdited: false,
    ...overrides,
  };
}

describe("cross-PDF duplicate and contradiction candidates", () => {
  it("detects normalized semantic-like duplicate candidates across PDFs", () => {
    const links = new LexicalKnowledgeCandidateDetector().detect([
      item({}),
      item({
        id: "44444444-4444-4444-8444-444444444444",
        sourceDocumentId: "55555555-5555-4555-8555-555555555555",
        title: "Spaced-repetition",
        normalizedTitle: "spacedrepetition",
        sourceExcerpt: "Review intervals increase over time.",
      }),
    ]);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ kind: "duplicate", similarityScore: 1 });
  });

  it("detects numeric contradictions without deciding which source is correct", () => {
    const links = new LexicalKnowledgeCandidateDetector().detect([
      item({ title: "Retention target", normalizedTitle: "retentiontarget", description: "The target is 80%.", sourceExcerpt: "The target is 80%." }),
      item({
        id: "44444444-4444-4444-8444-444444444444",
        sourceDocumentId: "55555555-5555-4555-8555-555555555555",
        title: "Retention target",
        normalizedTitle: "retentiontarget",
        description: "The target is 90%.",
        sourceExcerpt: "The target is 90%.",
      }),
    ]);
    expect(links[0]?.kind).toBe("contradiction");
    expect(links[0]?.rationale).toContain("自動判定せず");
  });
});
