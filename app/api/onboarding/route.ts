import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ONBOARDING_VERSION, onboardingMutationSchema } from "@/features/onboarding/schema";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey, type ProductEventName } from "@/features/product-events/schema";
import { isSameOriginRequest } from "@/lib/http/security";
import { trackProductEventBestEffort } from "@/lib/product-events/server";
import { getOnboardingSnapshot, saveOnboardingState } from "@/lib/supabase/onboarding-server";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  try {
    const supabase = await requireUser();
    const snapshot = await getOnboardingSnapshot(supabase);
    await trackCompletionEvent(supabase, snapshot);
    return NextResponse.json(snapshot);
  } catch (error: unknown) {
    return onboardingError(error);
  }
}

export async function PATCH(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  try {
    const supabase = await requireUser();
    const input = onboardingMutationSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) return NextResponse.json({ error: "オンボーディング入力が不正です" }, { status: 400 });
    const lastStep = input.data.lastStep ?? "welcome";
    if (lastStep === "activated") return NextResponse.json({ error: "Activationは進捗データからのみ確定します" }, { status: 400 });
    const state = await saveOnboardingState({
      supabase,
      action: input.data.action,
      selectedPath: input.data.selectedPath ?? null,
      lastStep,
      sampleCourseId: input.data.sampleCourseId ?? null,
    });
    const event = eventFor(input.data.action);
    if (event) {
      await trackProductEventBestEffort(supabase, {
        eventName: event.eventName, eventVersion: PRODUCT_EVENT_VERSION, source: "route_handler", routeKey: "onboarding",
        entityIds: state.sampleCourseId ? { courseId: state.sampleCourseId } : {},
        idempotencyKey: productEventIdempotencyKey(event.eventName, state.lastStep),
        properties: event.properties(state),
      });
    }
    const snapshot = await getOnboardingSnapshot(supabase);
    await trackCompletionEvent(supabase, snapshot);
    return NextResponse.json({ state, snapshot });
  } catch (error: unknown) {
    return onboardingError(error);
  }
}

function eventFor(action: z.infer<typeof onboardingMutationSchema>["action"]): {
  eventName: ProductEventName;
  properties: (state: Awaited<ReturnType<typeof saveOnboardingState>>) => Record<string, string | number>;
} | null {
  if (action === "start") return { eventName: "onboarding_started", properties: () => ({ onboarding_version: ONBOARDING_VERSION }) };
  if (action === "select_path") return { eventName: "onboarding_path_selected", properties: (state) => ({ onboarding_version: ONBOARDING_VERSION, selected_path: state.selectedPath ?? "unset" }) };
  if (action === "view_step" || action === "progress") return { eventName: "onboarding_step_viewed", properties: (state) => ({ onboarding_version: ONBOARDING_VERSION, step: state.lastStep }) };
  if (action === "dismiss") return { eventName: "onboarding_dismissed", properties: (state) => ({ onboarding_version: ONBOARDING_VERSION, step: state.lastStep }) };
  if (action === "resume") return { eventName: "onboarding_resumed", properties: (state) => ({ onboarding_version: ONBOARDING_VERSION, step: state.lastStep }) };
  return null;
}

async function requireUser() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AuthenticationError();
  return supabase;
}

function onboardingError(error: unknown) {
  if (error instanceof AuthenticationError) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
  console.error("Onboarding route failed", { errorName: error instanceof Error ? error.name : "unknown" });
  return NextResponse.json({ error: error instanceof Error ? error.message : "オンボーディングを読み込めませんでした" }, { status: 500 });
}

class AuthenticationError extends Error {}

async function trackCompletionEvent(supabase: Awaited<ReturnType<typeof createClient>>, snapshot: Awaited<ReturnType<typeof getOnboardingSnapshot>>) {
  if (!snapshot.activation.activated) return;
  await trackProductEventBestEffort(supabase, {
    eventName: "onboarding_completed", eventVersion: PRODUCT_EVENT_VERSION, source: "route_handler", routeKey: "onboarding",
    entityIds: snapshot.state?.sampleCourseId ? { courseId: snapshot.state.sampleCourseId } : {},
    idempotencyKey: productEventIdempotencyKey("onboarding_completed", `v${ONBOARDING_VERSION}`),
    properties: { onboarding_version: ONBOARDING_VERSION, completed_milestone_count: 5 },
  });
}
