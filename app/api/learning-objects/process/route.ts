import { NextResponse, type NextRequest } from "next/server";
import { OpenAIKnowledgeProvider } from "@/features/ai/openai-provider";
import {
  LearningObjectPipelineError,
  processLearningObjectForKnowledgeItem,
  regenerateKnowledgeItemCandidates,
} from "@/features/learning/pipeline";
import {
  PRODUCT_EVENT_VERSION,
  productEventErrorCategory,
  productEventIdempotencyKey,
} from "@/features/product-events/schema";
import { questionGenerationRequestSchema, type QuestionRouteApiResult } from "@/features/question-router/schema";
import { isSameOriginRequest } from "@/lib/http/security";
import { trackProductEventBestEffort } from "@/lib/product-events/server";
import { requireOpenAIEnv } from "@/lib/server-env";
import {
  prepareQuestionRoute,
  QuestionRouteAuthorizationError,
  routeMayGenerate,
  updateQuestionRouteDecision,
} from "@/lib/supabase/question-router-server";
import { SupabaseLearningObjectRepository } from "@/lib/supabase/learning-server";
import { createClient } from "@/lib/supabase/server";
import { GENERATION_PROVENANCE_SCHEMA_VERSION } from "@/features/cause-effect/schema";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = questionGenerationRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "問題生成条件が不正です" }, { status: 400 });
  const supabase = await createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
  let route: QuestionRouteApiResult | null = null;
  try {
    route = await prepareQuestionRoute({
      supabase,
      userId: authData.user.id,
      knowledgeItemId: parsed.data.knowledgeItemId,
      manualOverride: parsed.data.manualOverride,
      manualDirection: parsed.data.manualDirection,
      manualComparisonMode: parsed.data.manualComparisonMode,
      status: "generation_started",
    });
    await trackRouteEvent(supabase, "learning_object_generation_started", route, 0, parsed.data.knowledgeItemId);

    if (route.duplicateAction === "explicit_regeneration_required" && !parsed.data.explicitRegeneration) {
      await updateQuestionRouteDecision({ supabase, decisionId: route.decisionId, status: "duplicate_skipped" });
      return NextResponse.json({ error: "確認済み・編集済み・復習済みの問題は保護されています。明示的な再生成を選択してください", route }, { status: 409 });
    }
    if (!routeMayGenerate(route, parsed.data.explicitRegeneration)) {
      const ids = route.existingLearningObjectId ? [route.existingLearningObjectId] : [];
      await updateQuestionRouteDecision({ supabase, decisionId: route.decisionId, status: "duplicate_skipped", learningObjectIds: ids });
      await trackRouteEvent(supabase, "learning_object_generation_completed", route, 0, parsed.data.knowledgeItemId);
      return NextResponse.json(responseShape(parsed.data.knowledgeItemId, route, ids, 0, "duplicate_skipped"));
    }

    let openAIEnv: { apiKey: string; model: string };
    try {
      openAIEnv = requireOpenAIEnv();
    } catch (error: unknown) {
      throw new ProviderConfigurationError(error instanceof Error ? error.message : "AIプロバイダーが未設定です");
    }
    const repository = new SupabaseLearningObjectRepository(supabase);
    const provider = new OpenAIKnowledgeProvider(openAIEnv.apiKey, openAIEnv.model);
    const useCandidateGeneration = parsed.data.explicitRegeneration || route.duplicateAction === "generate_alternative";
    const generationProvenance = {
      schemaVersion: GENERATION_PROVENANCE_SCHEMA_VERSION,
      providerId: "openai",
      modelId: openAIEnv.model,
      promptVersion: route.selectedQuestionType === "cause_effect"
        ? "learning-object-cause-effect-v1"
        : route.selectedQuestionType === "compare_contrast"
          ? "learning-object-compare-contrast-v1"
          : "learning-object-v1",
      routerVersion: route.routerVersion,
      routeDecisionId: route.decisionId,
    } as const;
    const result = useCandidateGeneration
      ? null
      : await processLearningObjectForKnowledgeItem({
          knowledgeItemId: parsed.data.knowledgeItemId,
          repository,
          provider,
          forceType: route.selectedQuestionType,
          ...(route.causeEffectDirection ? { causeEffectDirection: route.causeEffectDirection } : {}),
          ...(route.comparisonMode ? { comparisonMode: route.comparisonMode } : {}),
          generationProvenance,
        });
    const ids = result?.learningObjectIds ?? await regenerateKnowledgeItemCandidates({
      knowledgeItemId: parsed.data.knowledgeItemId,
      repository,
      provider,
      forceType: route.selectedQuestionType,
      ...(route.causeEffectDirection ? { causeEffectDirection: route.causeEffectDirection } : {}),
      ...(route.comparisonMode ? { comparisonMode: route.comparisonMode } : {}),
      generationProvenance,
    });
    await updateQuestionRouteDecision({
      supabase, decisionId: route.decisionId, status: "generation_completed", learningObjectIds: ids,
    });
    await trackRouteEvent(supabase, "learning_object_generation_completed", route, ids.length, parsed.data.knowledgeItemId);
    await trackProductEventBestEffort(supabase, {
      eventName: "learning_objects_generated", eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler", routeKey: "learning_object_list",
      entityIds: { knowledgeItemId: parsed.data.knowledgeItemId },
      idempotencyKey: productEventIdempotencyKey("learning_objects_generated", `router:${route.decisionId}`),
      properties: { generation_count: ids.length, provider_id: "openai", model_id: openAIEnv.model },
    });
    if (result) return NextResponse.json({ ...result, route, outcome: "generated" });
    return NextResponse.json(responseShape(parsed.data.knowledgeItemId, route, ids, ids.length, "generated"));
  } catch (error: unknown) {
    const groundingFailure = error instanceof LearningObjectPipelineError
      && error.step === "persisting_learning_objects" && /根拠/.test(error.message);
    const eventCategory = groundingFailure ? "processing" : productEventErrorCategory(error);
    if (route) {
      try {
        await updateQuestionRouteDecision({
          supabase,
          decisionId: route.decisionId,
          status: groundingFailure ? "grounding_failed" : "generation_failed",
          errorCategory: groundingFailure ? "grounding" : eventCategory,
        });
      } catch {
        console.warn("Question route failure status could not be saved", { category: eventCategory });
      }
      await trackProductEventBestEffort(supabase, {
        eventName: "learning_object_generation_failed", eventVersion: PRODUCT_EVENT_VERSION,
        source: "route_handler", routeKey: "learning_object_list",
        entityIds: { knowledgeItemId: parsed.data.knowledgeItemId },
        idempotencyKey: productEventIdempotencyKey("learning_object_generation_failed", route.decisionId),
        properties: {
          ...routeEventProperties(route), error_category: eventCategory,
        },
      });
    }
    console.error("Learning Object pipeline failed", {
      errorName: error instanceof Error ? error.name : "unknown",
      step: error instanceof LearningObjectPipelineError ? error.step : "question_routing",
    });
    const status = error instanceof QuestionRouteAuthorizationError ? 404 : error instanceof ProviderConfigurationError ? 503 : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : "問題生成に失敗しました" }, { status });
  }
}

function responseShape(knowledgeItemId: string, route: QuestionRouteApiResult, ids: readonly string[], generatedCount: number, outcome: "generated" | "duplicate_skipped") {
  return {
    knowledgeItemId,
    jobId: route.decisionId,
    checkpointId: route.decisionId,
    status: "completed" as const,
    progress: 100,
    generatedCount,
    learningObjectIds: [...ids],
    route,
    outcome,
  };
}

function routeEventProperties(route: QuestionRouteApiResult) {
  return {
    router_version: route.routerVersion,
    selected_question_type: route.selectedQuestionType,
    reason_code: route.reasonCodes[0] ?? "generic_mode_fallback",
    used_taxonomy: route.usedTaxonomy,
    used_fallback: route.usedFallback,
  };
}

async function trackRouteEvent(
  supabase: Awaited<ReturnType<typeof createClient>>,
  eventName: "learning_object_generation_started" | "learning_object_generation_completed",
  route: QuestionRouteApiResult,
  generationCount: number,
  knowledgeItemId: string,
) {
  await trackProductEventBestEffort(supabase, {
    eventName, eventVersion: PRODUCT_EVENT_VERSION, source: "route_handler", routeKey: "learning_object_list",
    entityIds: { knowledgeItemId },
    idempotencyKey: productEventIdempotencyKey(eventName, route.decisionId),
    properties: eventName === "learning_object_generation_completed"
      ? { ...routeEventProperties(route), generation_count: generationCount }
      : routeEventProperties(route),
  });
}

class ProviderConfigurationError extends Error {}
