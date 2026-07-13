import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { OpenAIKnowledgeProvider } from "@/features/ai/openai-provider";
import {
  LearningObjectPipelineError,
  processLearningObjectForKnowledgeItem,
} from "@/features/learning/pipeline";
import { isSameOriginRequest } from "@/lib/http/security";
import { requireOpenAIEnv } from "@/lib/server-env";
import { SupabaseLearningObjectRepository } from "@/lib/supabase/learning-server";
import { createClient } from "@/lib/supabase/server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackProductEventBestEffort } from "@/lib/product-events/server";

const requestSchema = z.object({ knowledgeItemId: z.uuid() });

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  }
  const body: unknown = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "knowledgeItemIdが不正です" }, { status: 400 });
  }
  let openAIEnv: { apiKey: string; model: string };
  try {
    openAIEnv = requireOpenAIEnv();
  } catch (error: unknown) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "AIプロバイダーが未設定です",
    }, { status: 503 });
  }
  try {
    const supabase = await createClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    }
    const result = await processLearningObjectForKnowledgeItem({
      knowledgeItemId: parsed.data.knowledgeItemId,
      repository: new SupabaseLearningObjectRepository(supabase),
      provider: new OpenAIKnowledgeProvider(openAIEnv.apiKey, openAIEnv.model),
    });
    await trackProductEventBestEffort(supabase, {
      eventName: "learning_objects_generated",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: "learning_object_list",
      entityIds: { knowledgeItemId: result.knowledgeItemId },
      idempotencyKey: productEventIdempotencyKey("learning_objects_generated", `${result.checkpointId}:${result.status}`),
      properties: { generation_count: result.generatedCount, provider_id: "openai", model_id: openAIEnv.model },
    });
    return NextResponse.json(result);
  } catch (error: unknown) {
    console.error("Learning Object pipeline failed", {
      knowledgeItemId: parsed.data.knowledgeItemId,
      errorName: error instanceof Error ? error.name : "unknown",
      step: error instanceof LearningObjectPipelineError ? error.step : "unknown",
    });
    return NextResponse.json({
      error: error instanceof Error ? error.message : "問題生成に失敗しました",
    }, { status: 500 });
  }
}
