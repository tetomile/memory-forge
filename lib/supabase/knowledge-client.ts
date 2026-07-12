"use client";

import { z } from "zod";

const processingResultSchema = z.object({
  documentId: z.uuid(),
  jobId: z.uuid(),
  status: z.enum(["processing", "completed", "needs_review"]),
  progress: z.number().int().min(0).max(100),
  completedBatches: z.number().int().nonnegative(),
  totalBatches: z.number().int().positive(),
  processedBatchIndex: z.number().int().nonnegative().nullable(),
});

export type KnowledgeProcessingClientResult = z.infer<typeof processingResultSchema>;

export async function processKnowledgeDocumentFully(
  documentId: string,
  onProgress?: (result: KnowledgeProcessingClientResult) => void,
): Promise<KnowledgeProcessingClientResult> {
  for (let requestCount = 0; requestCount < 1_000; requestCount += 1) {
    const response = await fetch("/api/knowledge/process", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ documentId }),
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const errorBody = z.object({ error: z.string() }).safeParse(body);
      throw new Error(errorBody.success ? errorBody.data.error : "Knowledge Item処理に失敗しました");
    }
    const result = processingResultSchema.safeParse(body);
    if (!result.success) throw new Error("Knowledge Item処理結果の形式が不正です");
    onProgress?.(result.data);
    if (result.data.status !== "processing") return result.data;
  }
  throw new Error("Knowledge Itemのbatch数が上限を超えました");
}

export async function updateKnowledgeItem(
  itemId: string,
  action: "approve" | "hide" | "delete",
): Promise<void> {
  const response = await fetch("/api/knowledge/items", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ itemId, action }),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const errorBody = z.object({ error: z.string() }).safeParse(body);
    throw new Error(errorBody.success ? errorBody.data.error : "Knowledge Item操作に失敗しました");
  }
}
