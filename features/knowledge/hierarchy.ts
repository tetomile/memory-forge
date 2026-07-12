import { normalizeKnowledgeTitle } from "@/features/knowledge/detection";
import type { ComparableKnowledgeItem } from "@/features/knowledge/types";

export type KnowledgeParentUpdate = { itemId: string; parentId: string | null };

export function resolveHierarchyParents(
  items: readonly ComparableKnowledgeItem[],
): KnowledgeParentUpdate[] {
  const byTitle = new Map<string, ComparableKnowledgeItem[]>();
  for (const item of items) {
    const key = normalizeKnowledgeTitle(item.title);
    const existing = byTitle.get(key) ?? [];
    existing.push(item);
    byTitle.set(key, existing);
  }

  const updates: KnowledgeParentUpdate[] = [];
  for (const item of items) {
    if (item.userConfirmed || item.userEdited || item.status === "deleted") continue;
    const expectedParentTitle = item.hierarchyPath.at(-1);
    if (!expectedParentTitle) {
      if (item.parentId !== null) updates.push({ itemId: item.id, parentId: null });
      continue;
    }
    const candidates = byTitle.get(normalizeKnowledgeTitle(expectedParentTitle)) ?? [];
    const parent = candidates.find((candidate) =>
      candidate.id !== item.id
      && candidate.courseId === item.courseId
      && hierarchyRank(candidate.hierarchyLevel) < hierarchyRank(item.hierarchyLevel),
    );
    if (parent && item.parentId !== parent.id) {
      updates.push({ itemId: item.id, parentId: parent.id });
    }
  }
  return updates;
}

function hierarchyRank(level: ComparableKnowledgeItem["hierarchyLevel"]): number {
  return { chapter: 0, heading: 1, theme: 2, concept: 3 }[level];
}
