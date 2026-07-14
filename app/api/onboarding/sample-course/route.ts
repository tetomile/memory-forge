import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ONBOARDING_VERSION } from "@/features/onboarding/schema";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { isSameOriginRequest } from "@/lib/http/security";
import { trackProductEventBestEffort } from "@/lib/product-events/server";
import { ensureSampleCourse, getOnboardingSnapshot, saveOnboardingState } from "@/lib/supabase/onboarding-server";
import { createClient } from "@/lib/supabase/server";

const requestSchema = z.object({ pdfBase64: z.string().min(100).max(600_000).regex(/^[A-Za-z0-9+/]+={0,2}$/) }).strict();

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  try {
    const supabase = await createClient();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const parsed = requestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "サンプル教材の入力が不正です" }, { status: 400 });
    const result = await ensureSampleCourse({ supabase, userId: auth.user.id, pdfBytes: new Uint8Array(Buffer.from(parsed.data.pdfBase64, "base64")) });
    await saveOnboardingState({ supabase, action: "progress", selectedPath: "sample_course", lastStep: "first_study_ready", sampleCourseId: result.courseId });
    await trackProductEventBestEffort(supabase, {
      eventName: "sample_course_created", eventVersion: PRODUCT_EVENT_VERSION, source: "route_handler", routeKey: "onboarding",
      entityIds: { courseId: result.courseId, documentId: result.documentId },
      idempotencyKey: productEventIdempotencyKey("sample_course_created", `${result.courseId}:v${ONBOARDING_VERSION}`),
      properties: { sample_version: ONBOARDING_VERSION },
    });
    return NextResponse.json({ ...result, snapshot: await getOnboardingSnapshot(supabase) });
  } catch (error: unknown) {
    console.error("Sample course route failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "サンプル教材を作成できませんでした" }, { status: 500 });
  }
}
