import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { groundingQualityFlagSchema, groundingStatusSchema } from "@/features/grounding/quality";
import { isSameOriginRequest } from "@/lib/http/security";
import { createClient } from "@/lib/supabase/server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackProductEventBestEffort } from "@/lib/product-events/server";

const requestSchema = z.object({ objectId: z.uuid() });
const responseSchema = z.object({
  objectId: z.uuid(),
  groundingStatus: groundingStatusSchema,
  groundingFlags: z.array(groundingQualityFlagSchema),
  groundingCheckedAt: z.string(),
  groundingVersion: z.number().int().positive(),
});

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "問題IDが不正です" }, { status: 400 });
  try {
    const supabase = await createClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    await trackProductEventBestEffort(supabase, {
      eventName: "grounding_recheck_requested",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: "learning_object_detail",
      entityIds: { learningObjectId: parsed.data.objectId },
      idempotencyKey: productEventIdempotencyKey("grounding_recheck_requested", `${parsed.data.objectId}:${new Date().toISOString().slice(0, 13)}`),
      properties: {},
    });
    const { data, error } = await supabase.rpc("revalidate_learning_object_grounding", {
      p_learning_object_id: parsed.data.objectId,
    });
    if (error) throw new Error(`根拠を再検証できませんでした: ${error.message}`);
    const result = responseSchema.safeParse(data as unknown);
    if (!result.success) throw new Error("根拠再検証結果の形式が不正です");
    await trackProductEventBestEffort(supabase, {
      eventName: "grounding_recheck_completed",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: "learning_object_detail",
      entityIds: { learningObjectId: result.data.objectId },
      idempotencyKey: productEventIdempotencyKey("grounding_recheck_completed", `${result.data.objectId}:${result.data.groundingVersion}`),
      properties: { grounding_status: result.data.groundingStatus },
    });
    return NextResponse.json(result.data);
  } catch (error: unknown) {
    console.error("Learning Object grounding revalidation failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "根拠を再検証できませんでした" }, { status: 500 });
  }
}
