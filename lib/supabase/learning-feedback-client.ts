import { z } from "zod";
import {
  feedbackOptionalCommentSchema,
  learningObjectFeedbackSchema,
  learningObjectFeedbackSourceContextSchema,
  learningObjectFeedbackTypeSchema,
} from "@/features/feedback/schema";

const errorSchema = z.object({ error: z.string() });
const listResponseSchema = z.object({ feedback: z.array(learningObjectFeedbackSchema) });
const toggleResponseSchema = z.object({
  active: z.boolean(),
  feedbackId: z.uuid().optional(),
  feedback: learningObjectFeedbackSchema.optional(),
});

export async function listLearningObjectFeedback(objectId: string) {
  const response = await fetch(`/api/learning-objects/feedback?objectId=${encodeURIComponent(objectId)}`);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "フィードバックを取得できませんでした");
  const parsed = listResponseSchema.safeParse(body);
  if (!parsed.success) throw new Error("フィードバック一覧の形式が不正です");
  return parsed.data.feedback;
}

export async function toggleLearningObjectFeedback(input: {
  objectId: string;
  feedbackType: z.infer<typeof learningObjectFeedbackTypeSchema>;
  sourceContext: z.infer<typeof learningObjectFeedbackSourceContextSchema>;
  optionalComment?: string;
  studySessionId?: string | null;
  reviewLogId?: string | null;
}) {
  const response = await fetch("/api/learning-objects/feedback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "フィードバックを保存できませんでした");
  const parsed = toggleResponseSchema.safeParse(body);
  if (!parsed.success || (parsed.data.active && !parsed.data.feedback)) throw new Error("フィードバック保存結果の形式が不正です");
  return parsed.data;
}

export async function updateLearningObjectFeedbackComment(feedbackId: string, optionalComment: string) {
  const response = await fetch("/api/learning-objects/feedback", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ feedbackId, optionalComment }),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "コメントを更新できませんでした");
  const parsed = z.object({ feedback: learningObjectFeedbackSchema }).safeParse(body);
  if (!parsed.success) throw new Error("コメント更新結果の形式が不正です");
  return parsed.data.feedback;
}

export async function deleteLearningObjectFeedback(feedbackId: string): Promise<void> {
  const response = await fetch(`/api/learning-objects/feedback?feedbackId=${encodeURIComponent(feedbackId)}`, { method: "DELETE" });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "フィードバックを削除できませんでした");
  if (!z.object({ ok: z.literal(true) }).safeParse(body).success) throw new Error("フィードバック削除結果の形式が不正です");
}

export function validateFeedbackComment(value: string): string {
  return feedbackOptionalCommentSchema.parse(value);
}
