import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { DashboardCourseNotFoundError, SupabaseActionableDashboardRepository } from "@/lib/supabase/actionable-dashboard-server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackProductEventBestEffort } from "@/lib/product-events/server";

const querySchema = z.object({ courseId: z.uuid().nullable() });

export async function GET(request: NextRequest) {
  const query = querySchema.safeParse({ courseId: request.nextUrl.searchParams.get("courseId") });
  if (!query.success) return NextResponse.json({ error: "教材の指定が不正です" }, { status: 400 });
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const dashboard = await new SupabaseActionableDashboardRepository(supabase).getDashboard(query.data.courseId);
    const hour = new Date().toISOString().slice(0, 13).replace(/[^0-9T]/g, "");
    await trackProductEventBestEffort(supabase, {
      eventName: "dashboard_viewed",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: "dashboard",
      entityIds: { courseId: dashboard.selectedCourseId },
      idempotencyKey: productEventIdempotencyKey("dashboard_viewed", `${dashboard.selectedCourseId}:${hour}`),
      properties: {},
    });
    return NextResponse.json(dashboard);
  } catch (error: unknown) {
    if (error instanceof DashboardCourseNotFoundError) return NextResponse.json({ error: error.message }, { status: 404 });
    console.error("Study dashboard failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "学習状況を取得できませんでした" }, { status: 500 });
  }
}
