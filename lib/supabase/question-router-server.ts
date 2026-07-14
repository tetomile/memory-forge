import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  generationPreferenceSchema,
  learnerLevelSchema,
  learningModeSchema,
  medicalExamTypeSchema,
} from "@/features/course-profile/schema";
import { learningObjectStatusSchema, learningObjectTypeSchema } from "@/features/learning/schema";
import { listMedicalTaxonomyAssignments } from "@/lib/supabase/medical-taxonomy-server";
import { SupabaseLearningObjectRepository } from "@/lib/supabase/learning-server";
import { routeQuestionType } from "@/features/question-router/router";
import {
  duplicateControlActionSchema,
  questionRouteApiResultSchema,
  questionRouteDecisionStatusSchema,
  questionRouteResultSchema,
  type QuestionRouteApiResult,
  type QuestionRouteResult,
} from "@/features/question-router/schema";
import type { LearningObjectType } from "@/features/learning/schema";
import type { CauseEffectDirection } from "@/features/cause-effect/schema";
import { detectCausalEvidence } from "@/features/cause-effect/validation";
import type { ComparisonMode } from "@/features/compare-contrast/schema";
import { detectComparisonEvidence } from "@/features/compare-contrast/validation";

const profileRowSchema = z.object({
  learning_mode: learningModeSchema,
  exam_type: medicalExamTypeSchema,
  learner_level: learnerLevelSchema,
  generation_preference: generationPreferenceSchema,
});
const objectRowSchema = z.object({
  id: z.uuid(), type: learningObjectTypeSchema, status: learningObjectStatusSchema,
  user_edited: z.boolean(), user_confirmed: z.boolean(),
});
const reviewRowSchema = z.object({ learning_object_id: z.uuid() });

export async function prepareQuestionRoute(input: {
  supabase: SupabaseClient;
  userId: string;
  knowledgeItemId: string;
  manualOverride: LearningObjectType | null;
  manualDirection?: CauseEffectDirection | null;
  manualComparisonMode?: ComparisonMode | null;
  status: "previewed" | "generation_started";
}): Promise<QuestionRouteApiResult> {
  const repository = new SupabaseLearningObjectRepository(input.supabase);
  const source = await repository.getKnowledgeSource(input.knowledgeItemId);
  if (!source) throw new QuestionRouteAuthorizationError("Knowledge Itemが見つかりません");

  const [profileResult, assignments, objectsResult] = await Promise.all([
    input.supabase.from("course_study_profiles")
      .select("learning_mode, exam_type, learner_level, generation_preference")
      .eq("course_id", source.courseId).maybeSingle(),
    listMedicalTaxonomyAssignments({ supabase: input.supabase, knowledgeItemId: source.id }),
    input.supabase.from("learning_objects")
      .select("id, type, status, user_edited, user_confirmed")
      .eq("knowledge_item_id", source.id).neq("status", "deleted"),
  ]);
  if (profileResult.error) throw new Error(`学習設定を取得できませんでした: ${profileResult.error.message}`);
  if (objectsResult.error) throw new Error(`既存問題を確認できませんでした: ${objectsResult.error.message}`);
  const profile = profileResult.data === null ? null : profileRowSchema.safeParse(profileResult.data as unknown);
  if (profile && !profile.success) throw new Error("学習設定の形式が不正です");
  const objects = z.array(objectRowSchema).safeParse(objectsResult.data as unknown);
  if (!objects.success) throw new Error("既存問題の形式が不正です");
  const objectIds = objects.data.map((object) => object.id);
  const reviews = objectIds.length === 0
    ? { data: [] as unknown[], error: null }
    : await input.supabase.from("review_logs").select("learning_object_id").in("learning_object_id", objectIds);
  if (reviews.error) throw new Error(`復習履歴を確認できませんでした: ${reviews.error.message}`);
  const reviewRows = z.array(reviewRowSchema).safeParse(reviews.data as unknown);
  if (!reviewRows.success) throw new Error("復習履歴の形式が不正です");
  const reviewedIds = new Set(reviewRows.data.map((row) => row.learning_object_id));
  const settings = profile?.data ?? {
    learning_mode: "general" as const,
    exam_type: "custom" as const,
    learner_level: "intermediate" as const,
    generation_preference: "balanced" as const,
  };
  const result = routeQuestionType({
    learningMode: settings.learning_mode,
    examType: settings.exam_type,
    learnerLevel: settings.learner_level,
    generationPreference: settings.generation_preference,
    category: source.category,
    importance: source.importance,
    descriptionLength: source.description.length,
    sourceExcerptLength: source.sourceExcerpt.length,
    hasMultiplePoints: /(?:\n\s*[-*・]|[。；;].+[。；;])/.test(source.description),
    taxonomyAssignments: assignments.map((assignment) => ({
      dimension: assignment.term.dimension,
      code: assignment.term.code,
      assignmentRole: assignment.assignmentRole,
      assignmentSource: assignment.assignmentSource,
      reviewStatus: assignment.reviewStatus,
    })),
    existingObjects: objects.data.map((object) => ({
      id: object.id,
      type: object.type,
      status: object.status,
      userEdited: object.user_edited,
      userConfirmed: object.user_confirmed,
      hasReviewHistory: reviewedIds.has(object.id),
    })),
    manualOverride: input.manualOverride,
    manualDirection: input.manualDirection ?? null,
    manualComparisonMode: input.manualComparisonMode ?? null,
    causalEvidence: detectCausalEvidence(source.sourceExcerpt),
    comparisonEvidence: detectComparisonEvidence(source.sourceExcerpt),
  });
  const decisionId = await insertDecision({
    supabase: input.supabase,
    userId: input.userId,
    courseId: source.courseId,
    knowledgeItemId: source.id,
    status: input.status,
    result,
  });
  return questionRouteApiResultSchema.parse({ ...result, decisionId });
}

export async function updateQuestionRouteDecision(input: {
  supabase: SupabaseClient;
  decisionId: string;
  status: z.infer<typeof questionRouteDecisionStatusSchema>;
  learningObjectIds?: readonly string[];
  errorCategory?: "validation" | "authorization" | "processing" | "storage" | "generation" | "timeout" | "grounding" | "unknown";
}): Promise<void> {
  const update: Record<string, unknown> = { decision_status: input.status };
  if (input.learningObjectIds) update.learning_object_ids = [...input.learningObjectIds];
  if (input.errorCategory) update.error_category = input.errorCategory;
  const { error } = await input.supabase.from("question_route_decisions").update(update).eq("id", input.decisionId);
  if (error) throw new Error(`ルーティング結果を更新できませんでした: ${error.message}`);
}

async function insertDecision(input: {
  supabase: SupabaseClient;
  userId: string;
  courseId: string;
  knowledgeItemId: string;
  status: "previewed" | "generation_started";
  result: QuestionRouteResult;
}): Promise<string> {
  const result = questionRouteResultSchema.parse(input.result);
  const { data, error } = await input.supabase.from("question_route_decisions").insert({
    user_id: input.userId,
    course_id: input.courseId,
    knowledge_item_id: input.knowledgeItemId,
    router_version: result.routerVersion,
    selected_question_type: result.selectedQuestionType,
    alternative_question_types: result.alternativeQuestionTypes,
    routing_reason_codes: result.reasonCodes,
    taxonomy_version_snapshot: result.taxonomyVersion,
    used_taxonomy: result.usedTaxonomy,
    used_fallback: result.usedFallback,
    requires_human_review: result.requiresHumanReview,
    generation_preference_snapshot: result.generationPreferenceSnapshot,
    exam_type_snapshot: result.examTypeSnapshot,
    manual_override: result.manualOverride,
    cause_effect_direction: result.causeEffectDirection,
    comparison_mode: result.comparisonMode,
    comparison_subjects: result.comparisonSubjects,
    comparison_axes: result.comparisonAxes,
    duplicate_action: result.duplicateAction,
    existing_learning_object_id: result.existingLearningObjectId,
    decision_status: input.status,
  }).select("id").single();
  if (error) throw new Error(`ルーティング結果を保存できませんでした: ${error.message}`);
  const parsed = z.object({ id: z.uuid() }).safeParse(data as unknown);
  if (!parsed.success) throw new Error("ルーティング保存結果が不正です");
  return parsed.data.id;
}

export function routeMayGenerate(result: QuestionRouteResult, explicitRegeneration: boolean): boolean {
  const action = result.duplicateAction === null ? null : duplicateControlActionSchema.parse(result.duplicateAction);
  if (action === "reuse_existing" || action === "skip_duplicate") return false;
  if (action === "explicit_regeneration_required") return explicitRegeneration;
  return true;
}

export class QuestionRouteAuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuestionRouteAuthorizationError";
  }
}
