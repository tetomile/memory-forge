import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { OpenAIKnowledgeProvider } from "@/features/ai/openai-provider";
import {
  KnowledgePipelineError,
  processKnowledgeDocument,
} from "@/features/knowledge/pipeline";
import { isSameOriginRequest } from "@/lib/http/security";
import { requireOpenAIEnv } from "@/lib/server-env";
import { SupabaseKnowledgeRepository } from "@/lib/supabase/knowledge-server";
import { createClient } from "@/lib/supabase/server";

const requestSchema = z.object({ documentId: z.uuid() });

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  }
  const body: unknown = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "documentIdが不正です" }, { status: 400 });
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
    const result = await processKnowledgeDocument({
      documentId: parsed.data.documentId,
      repository: new SupabaseKnowledgeRepository(supabase),
      provider: new OpenAIKnowledgeProvider(openAIEnv.apiKey, openAIEnv.model),
    });
    return NextResponse.json(result);
  } catch (error: unknown) {
    const safeError = error instanceof Error ? error.message : "Knowledge Item処理に失敗しました";
    console.error("Knowledge pipeline failed", {
      documentId: parsed.data.documentId,
      errorName: error instanceof Error ? error.name : "unknown",
      step: error instanceof KnowledgePipelineError ? error.step : "unknown",
      batchIndex: error instanceof KnowledgePipelineError ? error.batchIndex : null,
    });
    return NextResponse.json({ error: safeError }, { status: 500 });
  }
}
