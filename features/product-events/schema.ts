import { z } from "zod";

export const PRODUCT_EVENT_VERSION = 1;

export const productEventNames = [
  "dashboard_viewed",
  "dashboard_course_selected",
  "quality_review_opened",
  "recent_session_opened",
  "course_created",
  "study_profile_created",
  "study_profile_updated",
  "document_upload_started",
  "document_upload_completed",
  "document_processing_completed",
  "document_processing_failed",
  "document_ocr_required",
  "learning_objects_generated",
  "learning_object_approved",
  "learning_object_edited",
  "learning_object_rejected",
  "grounding_recheck_requested",
  "grounding_recheck_completed",
  "study_prescription_viewed",
  "study_prescription_started",
  "study_prescription_regenerated",
  "study_prescription_completed",
  "study_session_started",
  "study_session_resumed",
  "study_session_completed",
  "recall_attempt_completed",
  "quality_feedback_submitted",
  "quality_feedback_removed",
  "activation_milestone_reached",
  "user_activated",
  "onboarding_started",
  "onboarding_path_selected",
  "onboarding_step_viewed",
  "onboarding_step_completed",
  "onboarding_resumed",
  "onboarding_dismissed",
  "sample_course_created",
  "onboarding_completed",
  "medical_taxonomy_viewed",
  "medical_taxonomy_assignment_added",
  "medical_taxonomy_assignment_confirmed",
  "medical_taxonomy_assignment_rejected",
  "medical_taxonomy_filter_applied",
  "question_route_previewed",
  "question_route_overridden",
  "learning_object_generation_started",
  "learning_object_generation_completed",
  "learning_object_generation_failed",
  "recall_repair_reason_selected",
  "recall_repair_started",
  "recall_repair_completed",
  "recall_repair_unavailable",
  "recall_repair_question_issue",
] as const;

export const productEventNameSchema = z.enum(productEventNames);
export type ProductEventName = z.infer<typeof productEventNameSchema>;

export const productEventSources = [
  "server_action",
  "route_handler",
  "rpc",
  "background_job",
  "client_interaction",
] as const;
export const productEventSourceSchema = z.enum(productEventSources);
export type ProductEventSource = z.infer<typeof productEventSourceSchema>;

export const productEventRouteKeys = [
  "dashboard",
  "course_detail",
  "document_detail",
  "learning_object_list",
  "learning_object_detail",
  "study_session",
  "study_result",
  "quality_review",
  "onboarding",
  "upload",
  "materials",
  "settings",
] as const;
export const productEventRouteKeySchema = z.enum(productEventRouteKeys);
export type ProductEventRouteKey = z.infer<typeof productEventRouteKeySchema>;

const primitivePropertySchema = z.union([
  z.boolean(),
  z.number().finite().min(-1_000_000_000).max(1_000_000_000),
  z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9_:@.+-]+$/, "安全な分類値だけを保存できます"),
]);

export const productEventPropertyKeys = [
  "count",
  "duration_ms",
  "estimated_minutes",
  "actual_minutes",
  "completion_rate",
  "question_type",
  "grounding_status",
  "plan_status",
  "exam_type",
  "queue_type",
  "feedback_type",
  "reason_code",
  "algorithm_version",
  "profile_version",
  "generation_count",
  "approved_count",
  "recall_count",
  "milestone",
  "error_category",
  "device_class",
  "provider_id",
  "model_id",
  "prompt_version",
  "reused",
  "onboarding_version",
  "selected_path",
  "step",
  "sample_version",
  "completed_milestone_count",
  "taxonomy_version",
  "dimension",
  "term_code",
  "assignment_source",
  "review_status",
  "filter_count",
  "router_version",
  "selected_question_type",
  "original_question_type",
  "used_taxonomy",
  "used_fallback",
  "repair_scope",
] as const;
export type ProductEventPropertyKey = (typeof productEventPropertyKeys)[number];
export type ProductEventProperties = Record<string, z.infer<typeof primitivePropertySchema>>;

const basePropertyKeys = new Set<string>(productEventPropertyKeys);
const noProperties = new Set<string>();

const propertyAllowlistByEvent: Record<ProductEventName, ReadonlySet<string>> = {
  dashboard_viewed: new Set(["device_class"]),
  dashboard_course_selected: noProperties,
  quality_review_opened: new Set(["grounding_status"]),
  recent_session_opened: noProperties,
  course_created: new Set(["exam_type", "profile_version"]),
  study_profile_created: new Set(["exam_type", "profile_version"]),
  study_profile_updated: new Set(["exam_type", "profile_version"]),
  document_upload_started: new Set(["count"]),
  document_upload_completed: new Set(["count", "duration_ms"]),
  document_processing_completed: new Set(["duration_ms", "count"]),
  document_processing_failed: new Set(["error_category"]),
  document_ocr_required: noProperties,
  learning_objects_generated: new Set(["generation_count", "provider_id", "model_id", "prompt_version"]),
  learning_object_approved: new Set(["question_type", "grounding_status"]),
  learning_object_edited: new Set(["question_type"]),
  learning_object_rejected: new Set(["question_type", "reason_code"]),
  grounding_recheck_requested: noProperties,
  grounding_recheck_completed: new Set(["grounding_status", "duration_ms"]),
  study_prescription_viewed: new Set(["plan_status", "estimated_minutes", "queue_type"]),
  study_prescription_started: new Set(["plan_status", "estimated_minutes", "reused"]),
  study_prescription_regenerated: new Set(["plan_status", "estimated_minutes"]),
  study_prescription_completed: new Set(["plan_status", "actual_minutes", "completion_rate"]),
  study_session_started: new Set(["queue_type", "estimated_minutes"]),
  study_session_resumed: noProperties,
  study_session_completed: new Set(["actual_minutes", "completion_rate", "recall_count"]),
  recall_attempt_completed: new Set(["question_type", "duration_ms", "queue_type"]),
  quality_feedback_submitted: new Set(["feedback_type", "question_type", "grounding_status"]),
  quality_feedback_removed: new Set(["feedback_type", "question_type"]),
  activation_milestone_reached: new Set(["milestone"]),
  user_activated: new Set(["milestone"]),
  onboarding_started: new Set(["onboarding_version"]),
  onboarding_path_selected: new Set(["onboarding_version", "selected_path"]),
  onboarding_step_viewed: new Set(["onboarding_version", "step"]),
  onboarding_step_completed: new Set(["onboarding_version", "step", "duration_ms"]),
  onboarding_resumed: new Set(["onboarding_version", "step"]),
  onboarding_dismissed: new Set(["onboarding_version", "step"]),
  sample_course_created: new Set(["sample_version"]),
  onboarding_completed: new Set(["onboarding_version", "completed_milestone_count"]),
  medical_taxonomy_viewed: new Set(["taxonomy_version"]),
  medical_taxonomy_assignment_added: new Set(["taxonomy_version", "dimension", "term_code", "assignment_source", "review_status"]),
  medical_taxonomy_assignment_confirmed: new Set(["taxonomy_version", "dimension", "term_code", "assignment_source", "review_status"]),
  medical_taxonomy_assignment_rejected: new Set(["taxonomy_version", "dimension", "term_code", "assignment_source", "review_status"]),
  medical_taxonomy_filter_applied: new Set(["taxonomy_version", "dimension", "term_code", "review_status", "filter_count"]),
  question_route_previewed: new Set(["router_version", "selected_question_type", "reason_code", "used_taxonomy", "used_fallback", "generation_count"]),
  question_route_overridden: new Set(["router_version", "selected_question_type", "original_question_type", "reason_code", "used_taxonomy", "used_fallback"]),
  learning_object_generation_started: new Set(["router_version", "selected_question_type", "reason_code", "used_taxonomy", "used_fallback"]),
  learning_object_generation_completed: new Set(["router_version", "selected_question_type", "reason_code", "used_taxonomy", "used_fallback", "generation_count"]),
  learning_object_generation_failed: new Set(["router_version", "selected_question_type", "reason_code", "used_taxonomy", "used_fallback", "error_category"]),
  recall_repair_reason_selected: new Set(["reason_code", "original_question_type"]),
  recall_repair_started: new Set(["reason_code", "question_type", "repair_scope"]),
  recall_repair_completed: new Set(["reason_code", "question_type"]),
  recall_repair_unavailable: new Set(["reason_code"]),
  recall_repair_question_issue: new Set(["reason_code", "original_question_type"]),
};

const forbiddenKeyPattern = /(email|e-mail|name|pdf|file|path|url|excerpt|content|prompt|answer|comment|goal|token|secret|key|ip|agent|device_id|cookie|fingerprint|text|body)/i;
const forbiddenValuePattern = /(?:https?:\/\/|www\.|\r|\n)/i;

export const productEventEntityIdsSchema = z.object({
  courseId: z.uuid().nullable().optional(),
  documentId: z.uuid().nullable().optional(),
  knowledgeItemId: z.uuid().nullable().optional(),
  learningObjectId: z.uuid().nullable().optional(),
  prescriptionId: z.uuid().nullable().optional(),
  studySessionId: z.uuid().nullable().optional(),
  reviewLogId: z.uuid().nullable().optional(),
  feedbackId: z.uuid().nullable().optional(),
}).strict();
export type ProductEventEntityIds = z.infer<typeof productEventEntityIdsSchema>;

const productEventPropertiesSchema = z.record(z.string().min(1).max(48), primitivePropertySchema)
  .superRefine((properties, context) => {
    const serialized = JSON.stringify(properties);
    if (serialized.length > 4096) {
      context.addIssue({ code: "custom", message: "イベント属性が大きすぎます" });
    }
    if (Object.keys(properties).length > 20) {
      context.addIssue({ code: "custom", message: "イベント属性が多すぎます" });
    }
    for (const [key, value] of Object.entries(properties)) {
      if (!basePropertyKeys.has(key) || (forbiddenKeyPattern.test(key) && key !== "selected_path")) {
        context.addIssue({ code: "custom", path: [key], message: "許可されていないイベント属性です" });
      }
      if (typeof value === "string" && forbiddenValuePattern.test(value)) {
        context.addIssue({ code: "custom", path: [key], message: "自由文またはURLは保存できません" });
      }
    }
  });

const productEventInputObjectSchema = z.object({
  eventName: productEventNameSchema,
  eventVersion: z.number().int().min(1).max(100).default(PRODUCT_EVENT_VERSION),
  source: productEventSourceSchema,
  routeKey: productEventRouteKeySchema,
  entityIds: productEventEntityIdsSchema.default({}),
  occurredAt: z.iso.datetime().optional(),
  idempotencyKey: z.string().min(1).max(180).regex(/^[A-Za-z0-9:_-]+$/, "イベント重複防止キーが不正です"),
  properties: productEventPropertiesSchema.default({}),
  appVersion: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9._+-]+$/).nullable().optional(),
}).strict();

function validateEventProperties(
  event: { eventName: ProductEventName; properties: ProductEventProperties },
  context: z.RefinementCtx,
) {
  const allowed = propertyAllowlistByEvent[event.eventName];
  for (const key of Object.keys(event.properties)) {
    if (!allowed.has(key)) {
      context.addIssue({ code: "custom", path: ["properties", key], message: "このイベントでは使用できない属性です" });
    }
  }
}

export const productEventInputSchema = productEventInputObjectSchema.superRefine(validateEventProperties);
export type ProductEventInput = z.output<typeof productEventInputSchema>;

export const clientProductEventRequestSchema = productEventInputObjectSchema
  .omit({ source: true, occurredAt: true, appVersion: true })
  .superRefine(validateEventProperties);
export type ClientProductEventRequest = z.output<typeof clientProductEventRequestSchema>;

export function productEventIdempotencyKey(eventName: ProductEventName, identity: string): string {
  const normalized = identity.trim().replace(/[^A-Za-z0-9:_-]+/g, "_").replace(/^_+|_+$/g, "");
  if (normalized.length === 0) throw new Error("イベント識別子が不正です");
  const key = `${eventName}:${normalized}`;
  if (key.length > 180) throw new Error("イベント識別子が長すぎます");
  return key;
}

export function allowedPropertiesForEvent(eventName: ProductEventName): readonly string[] {
  return [...propertyAllowlistByEvent[eventName]].sort();
}

export function productEventErrorCategory(error: unknown): "validation" | "authorization" | "processing" | "storage" | "generation" | "timeout" | "unknown" {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (/(invalid|validation|schema|format)/.test(message)) return "validation";
  if (/(auth|permission|forbidden|not found|owner)/.test(message)) return "authorization";
  if (/(storage|bucket|object)/.test(message)) return "storage";
  if (/(generation|provider|llm)/.test(message)) return "generation";
  if (/(timeout|timed out|abort)/.test(message)) return "timeout";
  if (/(extract|process|pdf|chunk)/.test(message)) return "processing";
  return "unknown";
}
