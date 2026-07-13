import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { isSameOriginRequest } from "@/lib/http/security";
import { createClient } from "@/lib/supabase/server";
import { SupabaseReviewRepository } from "@/lib/supabase/review-server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackProductEventBestEffort } from "@/lib/product-events/server";

const requestSchema = z.object({
  mode: z.enum(["today", "new", "review", "course", "minutes_5", "minutes_10"]),
  courseId: z.uuid().nullable(),
  chapter: z.string().trim().min(1).max(300).nullable().optional(),
}).superRefine((value, context) => {
  if (value.mode === "course" && !value.courseId) context.addIssue({ code: "custom", path: ["courseId"], message: "教材を選択してください" });
  if (value.chapter && (value.mode !== "course" || !value.courseId)) context.addIssue({ code: "custom", path: ["chapter"], message: "章別学習の指定が不正です" });
});

export async function GET() {
  try {
    const { repository } = await authenticatedRepository();
    return NextResponse.json({ active: await repository.getActiveSession() });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "学習セッションの条件が不正です" }, { status: 400 });
  try {
    const { repository, supabase } = await authenticatedRepository();
    const plannedMinutes = parsed.data.mode === "minutes_5" ? 5 : parsed.data.mode === "minutes_10" ? 10 : 30;
    const snapshot = await repository.createSession({
      mode: parsed.data.mode,
      courseId: parsed.data.courseId,
      plannedMinutes,
      ...(parsed.data.chapter === undefined ? {} : { chapter: parsed.data.chapter }),
    });
    await trackProductEventBestEffort(supabase, {
      eventName: "study_session_started",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: "study_session",
      entityIds: { studySessionId: snapshot.session.id, courseId: snapshot.session.courseId },
      idempotencyKey: productEventIdempotencyKey("study_session_started", snapshot.session.id),
      properties: { queue_type: parsed.data.mode, estimated_minutes: plannedMinutes },
    });
    return NextResponse.json(snapshot);
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

async function authenticatedRepository(): Promise<{ repository: SupabaseReviewRepository; supabase: Awaited<ReturnType<typeof createClient>> }> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AuthenticationError("ログインが必要です");
  return { repository: new SupabaseReviewRepository(supabase), supabase };
}

function errorResponse(error: unknown) {
  if (error instanceof AuthenticationError) return NextResponse.json({ error: error.message }, { status: 401 });
  console.error("Study session route failed", { errorName: error instanceof Error ? error.name : "unknown" });
  return NextResponse.json({ error: error instanceof Error ? error.message : "学習セッションの処理に失敗しました" }, { status: 500 });
}

class AuthenticationError extends Error {}
