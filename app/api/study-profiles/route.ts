import { NextResponse, type NextRequest } from "next/server";
import { createCourseStudyProfileInputSchema } from "@/features/course-profile/schema";
import { isSameOriginRequest } from "@/lib/http/security";
import { createClient } from "@/lib/supabase/server";
import { SupabaseCourseStudyProfileRepository } from "@/lib/supabase/course-study-profile-server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackProductEventBestEffort } from "@/lib/product-events/server";

export async function GET() {
  try {
    const { repository } = await authenticatedRepository();
    return NextResponse.json(await repository.list());
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

export async function PUT(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  try {
    const { repository, supabase, userId } = await authenticatedRepository();
    const timezone = await repository.getTimezone();
    const parsed = createCourseStudyProfileInputSchema(dateKeyInTimezone(new Date(), timezone))
      .safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "学習プロファイルの入力が不正です", details: parsed.error.issues.map((issue) => issue.message) }, { status: 400 });
    }
    const existing = await repository.list();
    const wasCreated = !existing.profiles.some((profile) => profile.courseId === parsed.data.courseId);
    const profile = await repository.save(parsed.data, userId);
    await trackProductEventBestEffort(supabase, {
      eventName: wasCreated ? "study_profile_created" : "study_profile_updated",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: parsed.data.completeOnboarding ? "onboarding" : "settings",
      entityIds: { courseId: profile.courseId },
      idempotencyKey: productEventIdempotencyKey(wasCreated ? "study_profile_created" : "study_profile_updated", `${profile.courseId}:${profile.profileVersion}`),
      properties: { exam_type: profile.examType, profile_version: profile.profileVersion },
    });
    return NextResponse.json(profile);
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

async function authenticatedRepository(): Promise<{ repository: SupabaseCourseStudyProfileRepository; supabase: Awaited<ReturnType<typeof createClient>>; userId: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AuthenticationError("ログインが必要です");
  return { repository: new SupabaseCourseStudyProfileRepository(supabase), supabase, userId: data.user.id };
}

function errorResponse(error: unknown) {
  if (error instanceof AuthenticationError) return NextResponse.json({ error: error.message }, { status: 401 });
  console.error("Study profile route failed", { errorName: error instanceof Error ? error.name : "unknown" });
  return NextResponse.json({ error: error instanceof Error ? error.message : "学習プロファイルの処理に失敗しました" }, { status: 500 });
}

class AuthenticationError extends Error {}

function dateKeyInTimezone(date: Date, timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const value = new Map(parts.map((part) => [part.type, part.value]));
    const year = value.get("year");
    const month = value.get("month");
    const day = value.get("day");
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // A legacy or invalid timezone must not make a profile mutation unsafe.
  }
  return date.toISOString().slice(0, 10);
}
