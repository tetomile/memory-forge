import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isSameOriginRequest } from "@/lib/http/security";
import { SupabaseDailyPrescriptionRepository } from "@/lib/supabase/prescription-server";
import { createClient } from "@/lib/supabase/server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackProductEventBestEffort } from "@/lib/product-events/server";

const paramsSchema = z.object({ id: z.uuid() });

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) return NextResponse.json({ error: "学習処方の指定が不正です" }, { status: 400 });
  try {
    const { repository, supabase } = await authenticatedRepository();
    const prescription = await repository.getById(params.data.id);
    if (!prescription) return NextResponse.json({ error: "学習処方が見つかりません" }, { status: 404 });
    if (!prescription.id) return NextResponse.json({ error: "学習処方IDが不正です" }, { status: 500 });
    const result = await repository.start(params.data.id);
    await trackProductEventBestEffort(supabase, {
      eventName: "study_prescription_started",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: "dashboard",
      entityIds: { prescriptionId: prescription.id, studySessionId: result.sessionId, courseId: prescription.courseId },
      idempotencyKey: productEventIdempotencyKey("study_prescription_started", prescription.id),
      properties: { plan_status: prescription.planStatus, estimated_minutes: prescription.estimatedMinutes, reused: result.reused },
    });
    await trackProductEventBestEffort(supabase, {
      eventName: "study_session_started",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: "study_session",
      entityIds: { studySessionId: result.sessionId, courseId: prescription.courseId, prescriptionId: prescription.id },
      idempotencyKey: productEventIdempotencyKey("study_session_started", result.sessionId),
      properties: { estimated_minutes: prescription.estimatedMinutes, queue_type: "prescription" },
    });
    return NextResponse.json(result);
  } catch (error: unknown) {
    if (error instanceof AuthenticationError) return NextResponse.json({ error: error.message }, { status: 401 });
    console.error("Daily prescription start route failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "学習セッションを開始できませんでした" }, { status: 500 });
  }
}

async function authenticatedRepository(): Promise<{ repository: SupabaseDailyPrescriptionRepository; supabase: Awaited<ReturnType<typeof createClient>> }> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AuthenticationError("ログインが必要です");
  return { repository: new SupabaseDailyPrescriptionRepository(supabase), supabase };
}

class AuthenticationError extends Error {}
