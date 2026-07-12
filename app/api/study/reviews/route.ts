import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { isSameOriginRequest } from "@/lib/http/security";
import { createClient } from "@/lib/supabase/server";
import { SupabaseReviewRepository } from "@/lib/supabase/review-server";

const requestSchema = z.object({
  sessionId: z.uuid(),
  sessionItemId: z.uuid(),
  learningObjectId: z.uuid(),
  rating: z.enum(["again", "hard", "good", "easy"]),
  userAnswer: z.string().max(4000),
  userCorrectedJudgement: z.boolean().nullable(),
  responseTimeMs: z.number().int().min(0).max(7_200_000),
  confidenceLevel: z.number().int().min(1).max(5).nullable(),
  hintUsed: z.boolean(),
  idempotencyKey: z.uuid(),
});

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "回答内容が不正です" }, { status: 400 });
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    return NextResponse.json(await new SupabaseReviewRepository(supabase).submitReview(parsed.data));
  } catch (error: unknown) {
    console.error("Study review submit failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "回答を保存できませんでした" }, { status: 500 });
  }
}
