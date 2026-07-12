import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { SupabaseReviewRepository } from "@/lib/supabase/review-server";

export async function GET() {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    return NextResponse.json(await new SupabaseReviewRepository(supabase).getDashboard());
  } catch (error: unknown) {
    console.error("Study dashboard failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "学習状況を取得できませんでした" }, { status: 500 });
  }
}
