import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { isSameOriginRequest } from "@/lib/http/security";
import { createClient } from "@/lib/supabase/server";
import { SupabaseReviewRepository } from "@/lib/supabase/review-server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackProductEventBestEffort } from "@/lib/product-events/server";

const requestSchema = z.object({
  sessionId: z.uuid(),
  sessionItemId: z.uuid(),
  learningObjectId: z.uuid(),
  rating: z.enum(["again", "hard", "good", "easy"]),
  userAnswer: z.string().max(4000),
  userCorrectedJudgement: z.boolean().nullable(),
  responseTimeMs: z.number().int().min(0).max(7_200_000),
  confidenceLevel: z.number().int().min(1).max(5).nullable(),
  hintUsed: z.boolean(),
  idempotencyKey: z.uuid(),
});

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "回答内容が不正です" }, { status: 400 });
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const result = await new SupabaseReviewRepository(supabase).submitReview(parsed.data);
    await trackProductEventBestEffort(supabase, {
      eventName: "recall_attempt_completed",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: "study_session",
      entityIds: { learningObjectId: parsed.data.learningObjectId, studySessionId: parsed.data.sessionId, reviewLogId: result.reviewLogId },
      idempotencyKey: productEventIdempotencyKey("recall_attempt_completed", result.reviewLogId),
      properties: { duration_ms: parsed.data.responseTimeMs },
    });
    await trackCompletedPrescriptionIfNeeded(supabase, parsed.data.sessionId);
    await refreshActivationAfterRecall(supabase);
    if (result.isRecallRepair && result.repairReason) {
      await trackProductEventBestEffort(supabase, {
        eventName: "recall_repair_completed",
        eventVersion: PRODUCT_EVENT_VERSION,
        source: "route_handler",
        routeKey: "study_session",
        entityIds: {
          learningObjectId: parsed.data.learningObjectId,
          studySessionId: parsed.data.sessionId,
          reviewLogId: result.reviewLogId,
        },
        idempotencyKey: productEventIdempotencyKey("recall_repair_completed", result.reviewLogId),
        properties: { reason_code: result.repairReason },
      });
    }
    return NextResponse.json(result);
  } catch (error: unknown) {
    console.error("Study review submit failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "回答を保存できませんでした" }, { status: 500 });
  }
}

async function refreshActivationAfterRecall(supabase: Awaited<ReturnType<typeof createClient>>): Promise<void> {
  const { error } = await supabase.rpc("refresh_own_activation_milestones");
  if (error) console.warn("Activation refresh failed", { category: "unknown" });
}

async function trackCompletedPrescriptionIfNeeded(supabase: Awaited<ReturnType<typeof createClient>>, sessionId: string): Promise<void> {
  const { data: session, error: sessionError } = await supabase
    .from("study_sessions")
    .select("prescription_id, course_id")
    .eq("id", sessionId)
    .maybeSingle();
  if (sessionError || !session?.prescription_id) return;
  const { data: prescription, error: prescriptionError } = await supabase
    .from("study_prescriptions")
    .select("id, plan_status, completed_at")
    .eq("id", session.prescription_id)
    .maybeSingle();
  if (prescriptionError || !prescription?.completed_at) return;
  await trackProductEventBestEffort(supabase, {
    eventName: "study_prescription_completed",
    eventVersion: PRODUCT_EVENT_VERSION,
    source: "route_handler",
    routeKey: "study_result",
    entityIds: { prescriptionId: prescription.id, studySessionId: sessionId, courseId: session.course_id },
    idempotencyKey: productEventIdempotencyKey("study_prescription_completed", prescription.id),
    properties: { plan_status: prescription.plan_status },
  });
}
