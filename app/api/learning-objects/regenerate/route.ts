import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { OpenAIKnowledgeProvider } from "@/features/ai/openai-provider";
import {
  regenerateKnowledgeItemCandidates,
  regenerateLearningObjectCandidate,
} from "@/features/learning/pipeline";
import {
  learningObjectTypeSchema,
  regenerationScopeSchema,
} from "@/features/learning/schema";
import { isSameOriginRequest } from "@/lib/http/security";
import { requireOpenAIEnv } from "@/lib/server-env";
import { SupabaseLearningObjectRepository } from "@/lib/supabase/learning-server";
import { createClient } from "@/lib/supabase/server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackProductEventBestEffort } from "@/lib/product-events/server";
import { GENERATION_PROVENANCE_SCHEMA_VERSION } from "@/features/cause-effect/schema";

const requestSchema = z.discriminatedUnion("target", [
  z.object({
    target: z.literal("object"),
    objectId: z.uuid(),
    scope: regenerationScopeSchema.exclude(["knowledge_item"]),
  }),
  z.object({
    target: z.literal("knowledge_item"),
    knowledgeItemId: z.uuid(),
    forceType: learningObjectTypeSchema.nullable(),
  }),
]);

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "再生成指定が不正です" }, { status: 400 });
  let openAIEnv: { apiKey: string; model: string };
  try {
    openAIEnv = requireOpenAIEnv();
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "AIプロバイダーが未設定です" }, { status: 503 });
  }
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const repository = new SupabaseLearningObjectRepository(supabase);
    const provider = new OpenAIKnowledgeProvider(openAIEnv.apiKey, openAIEnv.model);
    const isCauseEffect = parsed.data.target === "object"
      ? parsed.data.scope === "force_cause_effect"
      : parsed.data.forceType === "cause_effect";
    const isCompareContrast = parsed.data.target === "object"
      ? parsed.data.scope === "force_compare_contrast"
      : parsed.data.forceType === "compare_contrast";
    const generationProvenance = {
      schemaVersion: GENERATION_PROVENANCE_SCHEMA_VERSION,
      providerId: "openai",
      modelId: openAIEnv.model,
      promptVersion: isCauseEffect ? "learning-object-cause-effect-v1"
        : isCompareContrast ? "learning-object-compare-contrast-v1" : "learning-object-v1",
      routerVersion: null,
      routeDecisionId: null,
    } as const;
    const ids = parsed.data.target === "object"
      ? [await regenerateLearningObjectCandidate({
          objectId: parsed.data.objectId,
          scope: parsed.data.scope,
          repository,
          provider,
          generationProvenance,
        })]
      : await regenerateKnowledgeItemCandidates({
          knowledgeItemId: parsed.data.knowledgeItemId,
          repository,
          provider,
          generationProvenance,
        ...(parsed.data.forceType ? { forceType: parsed.data.forceType } : {}),
      });
    await trackProductEventBestEffort(supabase, {
      eventName: "learning_objects_generated",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: "learning_object_list",
      entityIds: parsed.data.target === "object" ? { learningObjectId: parsed.data.objectId } : { knowledgeItemId: parsed.data.knowledgeItemId },
      idempotencyKey: productEventIdempotencyKey("learning_objects_generated", `regeneration:${ids.join("_")}`),
      properties: { generation_count: ids.length, provider_id: "openai", model_id: openAIEnv.model },
    });
    return NextResponse.json({ ok: true, candidateIds: ids });
  } catch (error: unknown) {
    console.error("Learning Object regeneration failed", {
      target: parsed.data.target,
      errorName: error instanceof Error ? error.name : "unknown",
    });
    return NextResponse.json({ error: error instanceof Error ? error.message : "再生成に失敗しました" }, { status: 500 });
  }
}
