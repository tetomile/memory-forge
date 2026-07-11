import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { UnpdfTextExtractor } from "@/features/pdf/extractor";
import { PdfPipelineError, processPdfDocument } from "@/features/pdf/pipeline";
import { getPublicEnv } from "@/lib/env";
import { isSameOriginRequest } from "@/lib/http/security";
import {
  SupabasePdfObjectStorage,
  SupabasePdfProcessingRepository,
} from "@/lib/supabase/pdf-processing-server";
import { createClient } from "@/lib/supabase/server";

const requestSchema = z.object({ documentId: z.uuid() });

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "許可されていない送信元です" }, { status: 403 });
  }
  if (!getPublicEnv()) {
    return NextResponse.json({ error: "Supabaseが未設定です" }, { status: 503 });
  }

  const body: unknown = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "documentIdが不正です" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
  }

  try {
    const result = await processPdfDocument({
      documentId: parsed.data.documentId,
      repository: new SupabasePdfProcessingRepository(supabase),
      storage: new SupabasePdfObjectStorage(supabase),
      extractor: new UnpdfTextExtractor(),
    });
    return NextResponse.json(result);
  } catch (pipelineError: unknown) {
    const message = pipelineError instanceof Error
      ? pipelineError.message
      : "PDF処理に失敗しました";
    const step = pipelineError instanceof PdfPipelineError
      ? pipelineError.step
      : "unknown";
    console.error("PDF processing failed", {
      documentId: parsed.data.documentId,
      step,
      errorName: pipelineError instanceof Error ? pipelineError.name : "UnknownError",
    });
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
