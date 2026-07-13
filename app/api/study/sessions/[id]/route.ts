import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { isSameOriginRequest } from "@/lib/http/security";
import { createClient } from "@/lib/supabase/server";
import { SupabaseReviewRepository } from "@/lib/supabase/review-server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackProductEventBestEffort } from "@/lib/product-events/server";

const paramsSchema = z.object({ id: z.uuid() });
const updateSchema = z.object({ status: z.enum(["active", "paused", "completed", "abandoned"]) });

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return NextResponse.json({ error: "学習セッションIDが不正です" }, { status: 400 });
  try {
    const { repository } = await authenticatedRepository();
    const snapshot = await repository.getSession(parsed.data.id);
    if (!snapshot) return NextResponse.json({ error: "学習セッションが見つかりません" }, { status: 404 });
    return NextResponse.json(snapshot);
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const params = paramsSchema.safeParse(await context.params);
  const body = updateSchema.safeParse(await request.json().catch(() => null));
  if (!params.success || !body.success) return NextResponse.json({ error: "学習セッション更新が不正です" }, { status: 400 });
  try {
    const { repository, supabase } = await authenticatedRepository();
    const session = await repository.updateSessionStatus(params.data.id, body.data.status);
    if (body.data.status === "active") {
      await trackProductEventBestEffort(supabase, {
        eventName: "study_session_resumed",
        eventVersion: PRODUCT_EVENT_VERSION,
        source: "route_handler",
        routeKey: "study_session",
        entityIds: { studySessionId: session.id, courseId: session.courseId },
        idempotencyKey: productEventIdempotencyKey("study_session_resumed", `${session.id}:${session.startedAt}`),
        properties: {},
      });
    }
    if (body.data.status === "completed") {
      await trackProductEventBestEffort(supabase, {
        eventName: "study_session_completed",
        eventVersion: PRODUCT_EVENT_VERSION,
        source: "route_handler",
        routeKey: "study_result",
        entityIds: { studySessionId: session.id, courseId: session.courseId },
        idempotencyKey: productEventIdempotencyKey("study_session_completed", session.id),
        properties: {
          actual_minutes: session.endedAt === null ? 0 : Math.max(0, Math.round((Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 60_000)),
          completion_rate: session.totalItems === 0 ? 0 : session.completedItems / session.totalItems,
          recall_count: session.completedItems,
        },
      });
    }
    return NextResponse.json({ session });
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
  console.error("Study session detail route failed", { errorName: error instanceof Error ? error.name : "unknown" });
  return NextResponse.json({ error: error instanceof Error ? error.message : "学習セッションを処理できませんでした" }, { status: 500 });
}

class AuthenticationError extends Error {}
