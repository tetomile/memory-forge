import { describe, expect, it } from "vitest";
import { resolveHierarchyParents } from "@/features/knowledge/hierarchy";
import type { ComparableKnowledgeItem } from "@/features/knowledge/types";

const base: ComparableKnowledgeItem = {
  id: "11111111-1111-4111-8111-111111111111",
  courseId: "22222222-2222-4222-8222-222222222222",
  parentId: null,
  hierarchyLevel: "chapter",
  hierarchyPath: [],
  title: "Memory",
  normalizedTitle: "memory",
  description: "Memory chapter",
  sourceDocumentId: "33333333-3333-4333-8333-333333333333",
  sourceExcerpt: "Memory",
  status: "draft",
  userConfirmed: false,
  userEdited: false,
};

describe("Knowledge Item hierarchy", () => {
  it("links a theme to its chapter across batches using the grounded hierarchy path", () => {
    const theme: ComparableKnowledgeItem = {
      ...base,
      id: "44444444-4444-4444-8444-444444444444",
      hierarchyLevel: "theme",
      hierarchyPath: ["Memory"],
      title: "Retrieval",
      normalizedTitle: "retrieval",
    };
    expect(resolveHierarchyParents([base, theme])).toContainEqual({
      itemId: theme.id,
      parentId: base.id,
    });
  });

  it("never overwrites a user-edited hierarchy", () => {
    const protectedTheme: ComparableKnowledgeItem = {
      ...base,
      id: "44444444-4444-4444-8444-444444444444",
      hierarchyLevel: "theme",
      hierarchyPath: ["Memory"],
      title: "Retrieval",
      normalizedTitle: "retrieval",
      userEdited: true,
    };
    expect(resolveHierarchyParents([base, protectedTheme])).toEqual([]);
  });
});
