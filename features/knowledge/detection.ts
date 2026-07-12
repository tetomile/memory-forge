import { normalizeEvidence } from "@/features/knowledge/grounding";
import type {
  ComparableKnowledgeItem,
  KnowledgeCandidateLink,
} from "@/features/knowledge/types";

const DUPLICATE_THRESHOLD = 0.72;
const CONTRADICTION_CONTEXT_THRESHOLD = 0.58;

export interface KnowledgeCandidateDetector {
  detect(items: readonly ComparableKnowledgeItem[]): KnowledgeCandidateLink[];
}

export class LexicalKnowledgeCandidateDetector implements KnowledgeCandidateDetector {
  detect(items: readonly ComparableKnowledgeItem[]): KnowledgeCandidateLink[] {
    const links: KnowledgeCandidateLink[] = [];
    for (let leftIndex = 0; leftIndex < items.length; leftIndex += 1) {
      const left = items[leftIndex];
      if (!left || left.status === "deleted") continue;
      for (let rightIndex = leftIndex + 1; rightIndex < items.length; rightIndex += 1) {
        const right = items[rightIndex];
        if (!right || right.status === "deleted") continue;
        const titleScore = similarity(left.normalizedTitle || left.title, right.normalizedTitle || right.title);
        const evidenceScore = similarity(left.sourceExcerpt, right.sourceExcerpt);
        const semanticScore = similarity(
          `${left.title} ${left.description}`,
          `${right.title} ${right.description}`,
        );
        const combined = clamp(Math.max(titleScore, evidenceScore * 0.9, semanticScore * 0.85));
        const contradiction = combined >= CONTRADICTION_CONTEXT_THRESHOLD
          && hasContradictorySignals(left, right);
        if (contradiction) {
          links.push(toLink(left, right, "contradiction", Math.max(combined, 0.75),
            "同じ概念について数値または肯定・否定方向が異なる候補です。自動判定せず確認が必要です"));
        } else if (combined >= DUPLICATE_THRESHOLD) {
          links.push(toLink(left, right, "duplicate", combined,
            left.sourceDocumentId === right.sourceDocumentId
              ? "正規化タイトル・説明・根拠文章が類似する候補です"
              : "複数PDF間で正規化タイトル・説明・根拠文章が類似する候補です"));
        }
      }
    }
    return links;
  }
}

export function normalizeKnowledgeTitle(value: string): string {
  return normalizeEvidence(value);
}

function similarity(left: string, right: string): number {
  const normalizedLeft = normalizeEvidence(left);
  const normalizedRight = normalizeEvidence(right);
  if (!normalizedLeft || !normalizedRight) return 0;
  if (normalizedLeft === normalizedRight) return 1;
  const leftGrams = characterNgrams(normalizedLeft, 3);
  const rightGrams = characterNgrams(normalizedRight, 3);
  const intersection = [...leftGrams].filter((value) => rightGrams.has(value)).length;
  const union = new Set([...leftGrams, ...rightGrams]).size;
  return union === 0 ? 0 : intersection / union;
}

function characterNgrams(value: string, size: number): Set<string> {
  if (value.length <= size) return new Set([value]);
  const grams = new Set<string>();
  for (let index = 0; index <= value.length - size; index += 1) {
    grams.add(value.slice(index, index + size));
  }
  return grams;
}

function hasContradictorySignals(
  left: ComparableKnowledgeItem,
  right: ComparableKnowledgeItem,
): boolean {
  const leftText = `${left.title} ${left.description} ${left.sourceExcerpt}`.normalize("NFKC").toLocaleLowerCase("ja");
  const rightText = `${right.title} ${right.description} ${right.sourceExcerpt}`.normalize("NFKC").toLocaleLowerCase("ja");
  const positive = ["増加", "上昇", "促進", "必要", "推奨", "causes", "increases", "required"];
  const negative = ["減少", "低下", "抑制", "不要", "禁止", "ではない", "しない", "decreases", "does not", "prohibited"];
  const opposingPolarity = (containsAny(leftText, positive) && containsAny(rightText, negative))
    || (containsAny(leftText, negative) && containsAny(rightText, positive));
  const leftNumbers = extractNumbers(leftText);
  const rightNumbers = extractNumbers(rightText);
  const numericConflict = leftNumbers.length > 0
    && rightNumbers.length > 0
    && leftNumbers.join("|") !== rightNumbers.join("|");
  return opposingPolarity || numericConflict;
}

function extractNumbers(value: string): string[] {
  return [...value.matchAll(/\d+(?:\.\d+)?%?/gu)].map((match) => match[0] ?? "").filter(Boolean);
}

function containsAny(value: string, markers: readonly string[]): boolean {
  return markers.some((marker) => value.includes(marker));
}

function toLink(
  left: ComparableKnowledgeItem,
  right: ComparableKnowledgeItem,
  kind: KnowledgeCandidateLink["kind"],
  score: number,
  rationale: string,
): KnowledgeCandidateLink {
  const [itemAId, itemBId] = [left.id, right.id].sort();
  return {
    itemAId: itemAId ?? left.id,
    itemBId: itemBId ?? right.id,
    courseId: left.courseId,
    kind,
    similarityScore: clamp(score),
    rationale,
  };
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, Number(value.toFixed(3))));
}
