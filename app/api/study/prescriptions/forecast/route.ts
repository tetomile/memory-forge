import { NextResponse, type NextRequest } from "next/server";
import { prescriptionRequestSchema } from "@/features/prescription/schema";
import { SupabaseDailyPrescriptionRepository } from "@/lib/supabase/prescription-server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const parsed = prescriptionRequestSchema.safeParse({ courseId: request.nextUrl.searchParams.get("courseId") });
  if (!parsed.success) return NextResponse.json({ error: "教材の指定が不正です" }, { status: 400 });
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const prescription = await new SupabaseDailyPrescriptionRepository(supabase).getOrCreateToday(parsed.data.courseId);
    return NextResponse.json({ prescriptionId: prescription.id, timezone: prescription.timezone, forecast: prescription.sevenDayForecast });
  } catch (error: unknown) {
    console.error("Daily prescription forecast route failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "学習負荷予測を取得できませんでした" }, { status: 500 });
  }
}
