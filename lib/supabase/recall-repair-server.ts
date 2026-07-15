import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listMedicalTaxonomyAssignments } from "@/lib/supabase/medical-taxonomy-server";
import { SupabaseReviewRepository } from "@/lib/supabase/review-server";
import type { ApprovedLearningObject } from "@/features/review/types";
import { recallRepairReasons, type RecallRepairReason } from "@/features/recall-repair/router";

const rpcResultSchema = z.object({
  repairId: z.uuid(),
  outcome: z.enum(["started", "completed", "unavailable", "question_issue", "skipped"]),
  reason: z.enum(recallRepairReasons),
  originatingLearningObjectId: z.uuid(),
  studySessionId: z.uuid(),
  learningObjectId: z.uuid().nullable(),
  sessionItemId: z.uuid().nullable(),
  repairScope: z.enum(["same_knowledge_item", "taxonomy"]).nullable(),
});

export type RecallRepairSelection = z.infer<typeof rpcResultSchema> & {
  repair?: {
    object: ApprovedLearningObject;
    taxonomy: readonly { dimension: string; label: string }[];
  };
};

export async function selectRecallRepair(input: {
  supabase: SupabaseClient;
  reviewLogId: string;
  reason: RecallRepairReason;
}): Promise<RecallRepairSelection> {
  const { data, error } = await input.supabase.rpc("start_own_recall_repair", {
    p_review_log_id: input.reviewLogId,
    p_reason: input.reason,
  });
  if (error) throw new Error(`誤答の補強を開始できませんでした: ${error.message}`);
  const result = rpcResultSchema.safeParse(data as unknown);
  if (!result.success) throw new Error("誤答補強の保存結果が不正です");
  if (result.data.outcome !== "started" || !result.data.learningObjectId || !result.data.sessionItemId) {
    return result.data;
  }

  const object = await new SupabaseReviewRepository(input.supabase).getApprovedLearningObject(result.data.learningObjectId);
  if (!object || !object.knowledgeItemId) throw new Error("補強問題を取得できませんでした");
  const assignments = await listMedicalTaxonomyAssignments({
    supabase: input.supabase,
    knowledgeItemId: object.knowledgeItemId,
  });
  return {
    ...result.data,
    repair: {
      object,
      taxonomy: assignments
        .filter((assignment) => assignment.reviewStatus !== "rejected")
        .map((assignment) => ({ dimension: assignment.term.dimension, label: assignment.term.labelJa })),
    },
  };
}
