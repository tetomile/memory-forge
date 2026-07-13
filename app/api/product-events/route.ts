import { NextResponse, type NextRequest } from "next/server";
import { clientProductEventRequestSchema } from "@/features/product-events/schema";
import { isSameOriginRequest } from "@/lib/http/security";
import { recordProductEvent } from "@/lib/product-events/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = clientProductEventRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "イベント内容が不正です" }, { status: 400 });
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const result = await recordProductEvent(supabase, {
      ...parsed.data,
      source: "client_interaction",
    });
    return NextResponse.json({ accepted: true, duplicate: !result.inserted }, { status: 202 });
  } catch (error: unknown) {
    console.warn("Client product event rejected", {
      category: error instanceof Error && error.name === "ProductEventError" ? "validation_or_authorization" : "unknown",
    });
    return NextResponse.json({ error: "イベントを保存できませんでした" }, { status: 403 });
  }
}
