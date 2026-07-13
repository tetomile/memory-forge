import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { productEventInputSchema } from "@/features/product-events/schema";

describe("Product Event persistence boundary", () => {
  it("keeps client input schema separate from the authenticated server-owned user ID", () => {
    const result = productEventInputSchema.safeParse({
      eventName: "study_session_started", eventVersion: 1, source: "route_handler", routeKey: "study_session",
      entityIds: { studySessionId: "00000000-0000-4000-8000-000000000001" }, idempotencyKey: "study_session_started:1", properties: { estimated_minutes: 5 }, userId: "forged",
    });
    expect(result.success).toBe(false);
  });

  it("has a direct-mutation denial, owner-only select, idempotent RPC, and service-only purge in the migration", async () => {
    const sql = await readFile("supabase/migrations/20260713180000_phase6_product_events.sql", "utf8");
    expect(sql).toContain("revoke all on table public.product_events from anon, authenticated");
    expect(sql).toContain("grant select on table public.product_events to authenticated");
    expect(sql).toContain("user_id = (select auth.uid())");
    expect(sql).toContain("on conflict (user_id, event_name, idempotency_key) do nothing");
    expect(sql).toContain("not public.owns_course(p_course_id)");
    expect(sql).toContain("grant execute on function public.purge_product_events(timestamptz) to service_role");
  });
});
