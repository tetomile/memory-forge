import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { isSameOriginRequest } from "@/lib/http/security";
import { createClient } from "@/lib/supabase/server";
import { SupabaseReviewRepository } from "@/lib/supabase/review-server";

const paramsSchema = z.object({ id: z.uuid() });
const updateSchema = z.object({ status: z.enum(["active", "paused", "completed", "abandoned"]) });

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return NextResponse.json({ error: "学習セッションIDが不正です" }, { status: 400 });
  try {
    const repository = await authenticatedRepository();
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
    const repository = await authenticatedRepository();
    return NextResponse.json({ session: await repository.updateSessionStatus(params.data.id, body.data.status) });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

async function authenticatedRepository(): Promise<SupabaseReviewRepository> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AuthenticationError("ログインが必要です");
  return new SupabaseReviewRepository(supabase);
}

function errorResponse(error: unknown) {
  if (error instanceof AuthenticationError) return NextResponse.json({ error: error.message }, { status: 401 });
  console.error("Study session detail route failed", { errorName: error instanceof Error ? error.name : "unknown" });
  return NextResponse.json({ error: error instanceof Error ? error.message : "学習セッションを処理できませんでした" }, { status: 500 });
}

class AuthenticationError extends Error {}
