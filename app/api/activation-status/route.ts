import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const activationStatusSchema = z.object({
  accountCreatedAt: z.string(),
  courseConfigured: z.boolean(),
  documentUploaded: z.boolean(),
  documentProcessed: z.boolean(),
  approvedGroundedCount: z.number().int().nonnegative(),
  recallAttemptCount: z.number().int().nonnegative(),
  activated: z.boolean(),
  activatedWithin24Hours: z.boolean(),
  activatedAt: z.string().nullable(),
  completedMilestones: z.array(z.string()),
  missingMilestones: z.array(z.string()),
  timeToFirstValueSeconds: z.number().int().nullable(),
  timeToActivationSeconds: z.number().int().nullable(),
});

export async function GET() {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const { data: status, error: statusError } = await supabase.rpc("refresh_own_activation_milestones");
    if (statusError) throw new Error("Activation状態を取得できませんでした");
    const parsed = activationStatusSchema.safeParse(status as unknown);
    if (!parsed.success) throw new Error("Activation状態の形式が不正です");
    const [{ data: retention, error: retentionError }, { data: wvrr, error: wvrrError }] = await Promise.all([
      supabase.rpc("get_own_retention_metrics"),
      supabase.rpc("get_own_weekly_verified_retained_recalls"),
    ]);
    if (retentionError || wvrrError) throw new Error("継続指標を取得できませんでした");
    return NextResponse.json({ ...parsed.data, retention, weeklyVerifiedRetainedRecalls: wvrr });
  } catch (error: unknown) {
    console.error("Activation status route failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: "Activation状態を取得できませんでした" }, { status: 500 });
  }
}
