import { z } from "zod";
import {
  learningObjectStatusSchema,
  learningObjectTypeSchema,
  regenerationScopeSchema,
} from "@/features/learning/schema";
import { knowledgeImportanceSchema } from "@/features/knowledge/schema";
import {
  questionRouteApiResultSchema,
  type QuestionRouteApiResult,
} from "@/features/question-router/schema";
import { causeEffectDirectionSchema } from "@/features/cause-effect/schema";
import { comparisonModeSchema } from "@/features/compare-contrast/schema";
import type { ComparisonAxis, ComparisonDifference, ComparisonSimilarity } from "@/features/compare-contrast/schema";

const processResultSchema = z.object({
  knowledgeItemId: z.uuid(),
  jobId: z.uuid(),
  checkpointId: z.uuid(),
  status: z.enum(["completed", "needs_review"]),
  progress: z.number().min(0).max(100),
  generatedCount: z.number().int().nonnegative(),
  learningObjectIds: z.array(z.uuid()).optional(),
  route: questionRouteApiResultSchema.optional(),
  outcome: z.enum(["generated", "duplicate_skipped"]).optional(),
});

const errorSchema = z.object({ error: z.string() });

export async function processLearningObject(
  knowledgeItemId: string,
  options: { manualOverride?: z.infer<typeof learningObjectTypeSchema> | null; manualDirection?: z.infer<typeof causeEffectDirectionSchema> | null; manualComparisonMode?: z.infer<typeof comparisonModeSchema> | null; explicitRegeneration?: boolean } = {},
) {
  const response = await fetch("/api/learning-objects/process", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      knowledgeItemId,
      manualOverride: options.manualOverride ?? null,
      manualDirection: options.manualDirection ?? null,
      manualComparisonMode: options.manualComparisonMode ?? null,
      explicitRegeneration: options.explicitRegeneration ?? false,
    }),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "問題生成に失敗しました");
  const parsed = processResultSchema.safeParse(body);
  if (!parsed.success) throw new Error("問題生成結果の形式が不正です");
  return parsed.data;
}

export async function previewQuestionRoute(
  knowledgeItemId: string,
  manualOverride: z.infer<typeof learningObjectTypeSchema> | null = null,
  originalQuestionType: z.infer<typeof learningObjectTypeSchema> | null = null,
  manualDirection: z.infer<typeof causeEffectDirectionSchema> | null = null,
  manualComparisonMode: z.infer<typeof comparisonModeSchema> | null = null,
): Promise<QuestionRouteApiResult> {
  const response = await fetch("/api/learning-objects/route", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ knowledgeItemId, manualOverride, originalQuestionType, manualDirection, manualComparisonMode }),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "問題形式を判定できませんでした");
  const parsed = questionRouteApiResultSchema.safeParse(body);
  if (!parsed.success) throw new Error("問題形式の判定結果が不正です");
  return parsed.data;
}

export async function actOnLearningObjects(
  objectIds: readonly string[],
  action: "approve" | "hide" | "delete",
): Promise<void> {
  const response = await fetch("/api/learning-objects/items", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ objectIds, action }),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "問題操作に失敗しました");
}

export type LearningObjectEdit = {
  objectId: string;
  type: z.infer<typeof learningObjectTypeSchema>;
  direction: z.infer<typeof causeEffectDirectionSchema> | null;
  cause: string | null;
  effect: string | null;
  comparisonMode: z.infer<typeof comparisonModeSchema> | null;
  subjectA: string | null;
  subjectB: string | null;
  comparisonAxes: ComparisonAxis[];
  expectedSimilarities: ComparisonSimilarity[];
  expectedDifferences: ComparisonDifference[];
  prompt: string;
  answer: string;
  acceptedAnswers: string[];
  explanation: string;
  hint: string | null;
  misconception: string | null;
  importance: z.infer<typeof knowledgeImportanceSchema>;
  status: Exclude<z.infer<typeof learningObjectStatusSchema>, "deleted">;
};

export async function editLearningObject(input: LearningObjectEdit): Promise<void> {
  const response = await fetch("/api/learning-objects/items", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "問題編集に失敗しました");
}

export async function regenerateLearningObject(input:
  | { target: "object"; objectId: string; scope: z.infer<typeof regenerationScopeSchema> }
  | { target: "knowledge_item"; knowledgeItemId: string; forceType: z.infer<typeof learningObjectTypeSchema> | null }
): Promise<string[]> {
  const response = await fetch("/api/learning-objects/regenerate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "再生成に失敗しました");
  const parsed = z.object({ ok: z.literal(true), candidateIds: z.array(z.uuid()) }).safeParse(body);
  if (!parsed.success) throw new Error("再生成結果の形式が不正です");
  return parsed.data.candidateIds;
}

export async function openLearningObjectSource(objectId: string): Promise<void> {
  const response = await fetch(`/api/learning-objects/source?objectId=${encodeURIComponent(objectId)}`);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "PDF根拠を開けませんでした");
  const parsed = z.object({ url: z.url(), expiresInSeconds: z.number() }).safeParse(body);
  if (!parsed.success) throw new Error("PDF根拠URLの形式が不正です");
  window.open(parsed.data.url, "_blank", "noopener,noreferrer");
}

export async function revalidateLearningObjectGrounding(objectId: string): Promise<void> {
  const response = await fetch("/api/learning-objects/grounding", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ objectId }),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "根拠を再検証できませんでした");
}
