import { NextResponse, type NextRequest } from "next/server";
import { prescriptionRequestSchema } from "@/features/prescription/schema";
import { isSameOriginRequest } from "@/lib/http/security";
import { SupabaseDailyPrescriptionRepository } from "@/lib/supabase/prescription-server";
import { createClient } from "@/lib/supabase/server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackProductEventBestEffort } from "@/lib/product-events/server";

export async function GET(request: NextRequest) {
  const parsed = prescriptionRequestSchema.safeParse({ courseId: request.nextUrl.searchParams.get("courseId") });
  if (!parsed.success) return NextResponse.json({ error: "教材の指定が不正です" }, { status: 400 });
  try {
    const { repository, supabase } = await authenticatedRepository();
    const prescription = await repository.getOrCreateToday(parsed.data.courseId);
    await trackProductEventBestEffort(supabase, {
      eventName: "study_prescription_viewed",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: "dashboard",
      entityIds: { prescriptionId: prescription.id, courseId: prescription.courseId },
      idempotencyKey: productEventIdempotencyKey("study_prescription_viewed", `${prescription.id}:${new Date().toISOString().slice(0, 10)}`),
      properties: { plan_status: prescription.planStatus, estimated_minutes: prescription.estimatedMinutes },
    });
    return NextResponse.json(prescription);
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = prescriptionRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "教材の指定が不正です" }, { status: 400 });
  try {
    const { repository, supabase } = await authenticatedRepository();
    const prescription = await repository.getOrCreateToday(parsed.data.courseId);
    await trackProductEventBestEffort(supabase, {
      eventName: "study_prescription_regenerated",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: "dashboard",
      entityIds: { prescriptionId: prescription.id, courseId: prescription.courseId },
      idempotencyKey: productEventIdempotencyKey("study_prescription_regenerated", `${prescription.id}:${new Date().toISOString().slice(0, 13)}`),
      properties: { plan_status: prescription.planStatus, estimated_minutes: prescription.estimatedMinutes },
    });
    return NextResponse.json(prescription);
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

async function authenticatedRepository(): Promise<{ repository: SupabaseDailyPrescriptionRepository; supabase: Awaited<ReturnType<typeof createClient>> }> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AuthenticationError("ログインが必要です");
  return { repository: new SupabaseDailyPrescriptionRepository(supabase), supabase };
}

function errorResponse(error: unknown) {
  if (error instanceof AuthenticationError) return NextResponse.json({ error: error.message }, { status: 401 });
  console.error("Daily prescription route failed", { errorName: error instanceof Error ? error.name : "unknown" });
  return NextResponse.json({ error: error instanceof Error ? error.message : "学習処方を取得できませんでした" }, { status: 500 });
}

class AuthenticationError extends Error {}
