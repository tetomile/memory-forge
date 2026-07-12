import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { isSameOriginRequest } from "@/lib/http/security";
import { createClient } from "@/lib/supabase/server";

const actionSchema = z.object({
  itemId: z.uuid(),
  action: z.enum(["approve", "hide", "delete"]),
});

export async function PATCH(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  }
  const body: unknown = await request.json().catch(() => null);
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Knowledge Item操作が不正です" }, { status: 400 });
  }
  try {
    const supabase = await createClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    }
    const update = parsed.data.action === "approve"
      ? { status: "approved", user_confirmed: true }
      : parsed.data.action === "hide"
        ? { status: "hidden" }
        : { status: "deleted" };
    const { data, error } = await supabase
      .from("knowledge_items")
      .update(update)
      .eq("id", parsed.data.itemId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(`Knowledge Itemを更新できませんでした: ${error.message}`);
    if (!data) return NextResponse.json({ error: "Knowledge Itemが見つかりません" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    console.error("Knowledge item action failed", {
      itemId: parsed.data.itemId,
      action: parsed.data.action,
      errorName: error instanceof Error ? error.name : "unknown",
    });
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Knowledge Item操作に失敗しました",
    }, { status: 500 });
  }
}
