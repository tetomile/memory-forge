import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isSameOriginRequest } from "@/lib/http/security";
import { SupabaseDailyPrescriptionRepository } from "@/lib/supabase/prescription-server";
import { createClient } from "@/lib/supabase/server";

const paramsSchema = z.object({ id: z.uuid() });

export async function GET(_: NextRequest, context: { params: Promise<{ id: string }> }) {
  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) return NextResponse.json({ error: "学習処方の指定が不正です" }, { status: 400 });
  try {
    const prescription = await authenticatedRepository().then((repository) => repository.getById(params.data.id));
    return prescription ? NextResponse.json(prescription) : NextResponse.json({ error: "学習処方が見つかりません" }, { status: 404 });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) return NextResponse.json({ error: "学習処方の指定が不正です" }, { status: 400 });
  try {
    await authenticatedRepository().then((repository) => repository.delete(params.data.id));
    return new NextResponse(null, { status: 204 });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

async function authenticatedRepository(): Promise<SupabaseDailyPrescriptionRepository> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AuthenticationError("ログインが必要です");
  return new SupabaseDailyPrescriptionRepository(supabase);
}

function errorResponse(error: unknown) {
  if (error instanceof AuthenticationError) return NextResponse.json({ error: error.message }, { status: 401 });
  console.error("Daily prescription item route failed", { errorName: error instanceof Error ? error.name : "unknown" });
  return NextResponse.json({ error: error instanceof Error ? error.message : "学習処方を処理できませんでした" }, { status: 500 });
}

class AuthenticationError extends Error {}
