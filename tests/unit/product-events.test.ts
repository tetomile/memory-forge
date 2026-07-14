import { describe, expect, it } from "vitest";
import {
  PRODUCT_EVENT_VERSION,
  productEventErrorCategory,
  productEventIdempotencyKey,
  productEventInputSchema,
  productEventNameSchema,
  productEventRouteKeySchema,
  productEventSourceSchema,
} from "@/features/product-events/schema";
import { productEventRpcResultSchema } from "@/lib/product-events/server";

describe("privacy-safe Product Event schema", () => {
  it("only accepts the versioned taxonomy, source, and route enums", () => {
    expect(productEventNameSchema.safeParse("recall_attempt_completed").success).toBe(true);
    expect(productEventNameSchema.safeParse("free_form_event").success).toBe(false);
    expect(productEventSourceSchema.safeParse("route_handler").success).toBe(true);
    expect(productEventSourceSchema.safeParse("browser_sdk").success).toBe(false);
    expect(productEventRouteKeySchema.safeParse("dashboard").success).toBe(true);
    expect(productEventRouteKeySchema.safeParse("/dashboard?course=secret").success).toBe(false);
  });

  it("uses a typed initial event version and deterministic idempotency keys", () => {
    const parsed = productEventInputSchema.parse(validEvent());
    expect(parsed.eventVersion).toBe(PRODUCT_EVENT_VERSION);
    expect(productEventIdempotencyKey("dashboard_viewed", "course:today")).toBe("dashboard_viewed:course:today");
    expect(() => productEventIdempotencyKey("dashboard_viewed", " ")).toThrow();
  });

  it("allows only the property allowlist for an event", () => {
    expect(productEventInputSchema.safeParse(validEvent({ properties: { count: 1 } })).success).toBe(false);
    expect(productEventInputSchema.safeParse(validEvent({ eventName: "document_upload_started", properties: { count: 1 } })).success).toBe(true);
    expect(productEventInputSchema.safeParse(validEvent({ eventName: "document_upload_started", properties: { duration_ms: 100 } })).success).toBe(false);
    expect(productEventInputSchema.safeParse(validEvent({ eventName: "onboarding_path_selected", properties: { onboarding_version: 1, selected_path: "sample_course" } })).success).toBe(true);
    expect(productEventInputSchema.safeParse(validEvent({ eventName: "sample_course_created", properties: { sample_version: 1, count: 13 } })).success).toBe(false);
    expect(productEventInputSchema.safeParse(validEvent({ eventName: "medical_taxonomy_assignment_added", properties: { taxonomy_version: "medical-v1", dimension: "knowledge_kind", term_code: "definition", assignment_source: "user", review_status: "confirmed" } })).success).toBe(true);
    expect(productEventInputSchema.safeParse(validEvent({ eventName: "medical_taxonomy_viewed", properties: { taxonomy_version: "medical-v1", source_excerpt: "forbidden" } })).success).toBe(false);
    expect(productEventInputSchema.safeParse(validEvent({ eventName: "question_route_previewed", properties: { router_version: "question-router-v1", selected_question_type: "cloze", reason_code: "definition_recall", used_taxonomy: true, used_fallback: false, generation_count: 0 } })).success).toBe(true);
    expect(productEventInputSchema.safeParse(validEvent({ eventName: "learning_object_generation_failed", properties: { router_version: "question-router-v1", selected_question_type: "atomic_qa", reason_code: "explanation_required", used_taxonomy: false, used_fallback: true, error_category: "generation", prompt: "forbidden" } })).success).toBe(false);
  });

  it("rejects nested data, payloads, PII-like keys, URLs, and free text", () => {
    expect(productEventInputSchema.safeParse(validEvent({ eventName: "document_upload_started", properties: { email: "x" } })).success).toBe(false);
    expect(productEventInputSchema.safeParse(validEvent({ eventName: "document_processing_failed", properties: { error_category: "https://private.example" } })).success).toBe(false);
    expect(productEventInputSchema.safeParse(validEvent({ eventName: "document_processing_failed", properties: { error_category: { nested: "x" } } })).success).toBe(false);
    expect(productEventInputSchema.safeParse(validEvent({ eventName: "document_processing_failed", properties: { error_category: "x".repeat(81) } })).success).toBe(false);
  });

  it("maps errors to coarse, content-free categories", () => {
    expect(productEventErrorCategory(new Error("PDF extraction failed"))).toBe("processing");
    expect(productEventErrorCategory(new Error("permission denied"))).toBe("authorization");
    expect(productEventErrorCategory(new Error("unclassified"))).toBe("unknown");
  });

  it("accepts the one-row table result returned by the Product Event RPC", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    expect(productEventRpcResultSchema.safeParse([{ id, inserted: true }]).success).toBe(true);
    expect(productEventRpcResultSchema.safeParse({ id, inserted: true }).success).toBe(false);
    expect(productEventRpcResultSchema.safeParse([]).success).toBe(false);
  });
});

function validEvent(overrides: Record<string, unknown> = {}) {
  return {
    eventName: "dashboard_viewed",
    source: "route_handler",
    routeKey: "dashboard",
    idempotencyKey: "dashboard_viewed:today",
    properties: {},
    ...overrides,
  };
}
