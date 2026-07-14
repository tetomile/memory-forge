import { NextResponse, type NextRequest } from "next/server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { questionRouteRequestSchema } from "@/features/question-router/schema";
import { isSameOriginRequest } from "@/lib/http/security";
import { trackProductEventBestEffort } from "@/lib/product-events/server";
import { prepareQuestionRoute, QuestionRouteAuthorizationError } from "@/lib/supabase/question-router-server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = questionRouteRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "ルーティング条件が不正です" }, { status: 400 });
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const route = await prepareQuestionRoute({
      supabase,
      userId: data.user.id,
      knowledgeItemId: parsed.data.knowledgeItemId,
      manualOverride: parsed.data.manualOverride,
      manualDirection: parsed.data.manualDirection,
      manualComparisonMode: parsed.data.manualComparisonMode,
      status: "previewed",
    });
    const common = {
      router_version: route.routerVersion,
      selected_question_type: route.selectedQuestionType,
      reason_code: route.reasonCodes[0] ?? "generic_mode_fallback",
      used_taxonomy: route.usedTaxonomy,
      used_fallback: route.usedFallback,
    };
    await trackProductEventBestEffort(supabase, {
      eventName: "question_route_previewed", eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler", routeKey: "learning_object_list",
      entityIds: { knowledgeItemId: parsed.data.knowledgeItemId },
      idempotencyKey: productEventIdempotencyKey("question_route_previewed", route.decisionId),
      properties: { ...common, generation_count: 0 },
    });
    if (parsed.data.manualOverride && parsed.data.originalQuestionType && parsed.data.originalQuestionType !== route.selectedQuestionType) {
      await trackProductEventBestEffort(supabase, {
        eventName: "question_route_overridden", eventVersion: PRODUCT_EVENT_VERSION,
        source: "route_handler", routeKey: "learning_object_list",
        entityIds: { knowledgeItemId: parsed.data.knowledgeItemId },
        idempotencyKey: productEventIdempotencyKey("question_route_overridden", route.decisionId),
        properties: {
          ...common,
          original_question_type: parsed.data.originalQuestionType,
        },
      });
    }
    return NextResponse.json(route);
  } catch (error: unknown) {
    const status = error instanceof QuestionRouteAuthorizationError ? 404 : 500;
    console.error("Question route preview failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "問題形式を判定できませんでした" }, { status });
  }
}
