import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  PRODUCT_EVENT_VERSION,
  productEventErrorCategory,
  productEventInputSchema,
  type ProductEventInput,
} from "@/features/product-events/schema";

export const productEventRpcResultSchema = z.array(z.object({
  id: z.uuid(),
  inserted: z.boolean(),
})).length(1);

export class ProductEventError extends Error {
  constructor(message: string, readonly category: ReturnType<typeof productEventErrorCategory>) {
    super(message);
    this.name = "ProductEventError";
  }
}

export async function recordProductEvent(
  supabase: SupabaseClient,
  input: ProductEventInput,
): Promise<{ id: string; inserted: boolean }> {
  const parsed = productEventInputSchema.safeParse(input);
  if (!parsed.success) throw new ProductEventError("イベント入力が不正です", "validation");
  const event = parsed.data;
  const entityIds = event.entityIds;
  const { data, error } = await supabase.rpc("record_product_event", {
    p_event_name: event.eventName,
    p_event_version: event.eventVersion,
    p_occurred_at: event.occurredAt ?? new Date().toISOString(),
    p_source: event.source,
    p_route_key: event.routeKey,
    p_course_id: entityIds.courseId ?? null,
    p_document_id: entityIds.documentId ?? null,
    p_knowledge_item_id: entityIds.knowledgeItemId ?? null,
    p_learning_object_id: entityIds.learningObjectId ?? null,
    p_prescription_id: entityIds.prescriptionId ?? null,
    p_study_session_id: entityIds.studySessionId ?? null,
    p_review_log_id: entityIds.reviewLogId ?? null,
    p_feedback_id: entityIds.feedbackId ?? null,
    p_idempotency_key: event.idempotencyKey,
    p_properties: event.properties,
    p_app_version: event.appVersion ?? null,
  });
  if (error) throw new ProductEventError("イベントを保存できませんでした", productEventErrorCategory(error));
  const result = productEventRpcResultSchema.safeParse(data as unknown);
  if (!result.success) throw new ProductEventError("イベント保存結果が不正です", "unknown");
  return result.data[0]!;
}

export async function trackProductEventBestEffort(
  supabase: SupabaseClient,
  input: ProductEventInput,
): Promise<void> {
  try {
    await recordProductEvent(supabase, input);
  } catch (error: unknown) {
    const category = error instanceof ProductEventError ? error.category : productEventErrorCategory(error);
    // Never log user content, entity IDs, properties, credentials, or raw DB errors.
    console.warn("Product event tracking failed", { eventName: input.eventName, category });
  }
}

export function currentProductEventVersion(): number {
  return PRODUCT_EVENT_VERSION;
}
