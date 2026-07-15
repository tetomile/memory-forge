import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { recallRepairReasons } from "@/features/recall-repair/router";
import { isSameOriginRequest } from "@/lib/http/security";
import { trackProductEventBestEffort } from "@/lib/product-events/server";
import { createClient } from "@/lib/supabase/server";
import { selectRecallRepair } from "@/lib/supabase/recall-repair-server";

const requestSchema = z.object({
  reviewLogId: z.uuid(),
  reason: z.enum(recallRepairReasons),
});

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "誤答原因が不正です" }, { status: 400 });
  try {
    const supabase = await createClient();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const selection = await selectRecallRepair({ supabase, ...parsed.data });
    await trackSelectionEvents(supabase, selection);
    return NextResponse.json(selection);
  } catch (error: unknown) {
    console.error("Recall repair selection failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "誤答補強を開始できませんでした" }, { status: 500 });
  }
}

async function trackSelectionEvents(
  supabase: Awaited<ReturnType<typeof createClient>>,
  selection: Awaited<ReturnType<typeof selectRecallRepair>>,
): Promise<void> {
  const base = {
    eventVersion: PRODUCT_EVENT_VERSION,
    source: "route_handler" as const,
    routeKey: "study_session" as const,
    entityIds: {
      learningObjectId: selection.originatingLearningObjectId,
      studySessionId: selection.studySessionId,
    },
  };
  await trackProductEventBestEffort(supabase, {
    ...base,
    eventName: "recall_repair_reason_selected",
    idempotencyKey: productEventIdempotencyKey("recall_repair_reason_selected", selection.repairId),
    properties: { reason_code: selection.reason },
  });
  if (selection.outcome === "started" && selection.repair) {
    await trackProductEventBestEffort(supabase, {
      ...base,
      eventName: "recall_repair_started",
      entityIds: { learningObjectId: selection.learningObjectId, studySessionId: selection.studySessionId },
      idempotencyKey: productEventIdempotencyKey("recall_repair_started", selection.repairId),
      properties: {
        reason_code: selection.reason,
        question_type: selection.repair.object.type,
        repair_scope: selection.repairScope ?? "same_knowledge_item",
      },
    });
    return;
  }
  if (selection.outcome === "unavailable") {
    await trackProductEventBestEffort(supabase, {
      ...base,
      eventName: "recall_repair_unavailable",
      idempotencyKey: productEventIdempotencyKey("recall_repair_unavailable", selection.repairId),
      properties: { reason_code: selection.reason },
    });
  }
  if (selection.outcome === "question_issue") {
    await trackProductEventBestEffort(supabase, {
      ...base,
      eventName: "recall_repair_question_issue",
      idempotencyKey: productEventIdempotencyKey("recall_repair_question_issue", selection.repairId),
      properties: { reason_code: selection.reason },
    });
  }
}
