import type { LearningObjectType } from "@/features/learning/schema";

export const RECALL_REPAIR_ROUTER_VERSION = "grounded-recall-repair-v1" as const;

export const recallRepairReasons = [
  "knowledge_gap",
  "confusion",
  "causal_gap",
  "question_issue",
  "skip",
] as const;

export type RecallRepairReason = (typeof recallRepairReasons)[number];

export const recallRepairReasonLabels: Record<RecallRepairReason, string> = {
  knowledge_gap: "知識を覚えていなかった",
  confusion: "似た概念と混同した",
  causal_gap: "因果関係を説明できなかった",
  question_issue: "問題文・解答に問題がある",
  skip: "今回は回答しない",
};

export const recallRepairTypePreference: Record<RecallRepairReason, readonly LearningObjectType[]> = {
  knowledge_gap: ["cloze", "atomic_qa"],
  confusion: ["compare_contrast"],
  causal_gap: ["cause_effect"],
  question_issue: [],
  skip: [],
};

export function canStartRecallRepair(reason: RecallRepairReason): boolean {
  return recallRepairTypePreference[reason].length > 0;
}
