import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LearningObjectRepository } from "@/features/learning/pipeline";
import { mayReplaceGeneratedObjects } from "@/features/learning/editor";
import {
  learningObjectStatusSchema,
  learningObjectTypeSchema,
} from "@/features/learning/schema";
import type {
  ComparableLearningObject,
  ExistingLearningObject,
  LearningGenerationCheckpoint,
  LearningGenerationJob,
  LearningKnowledgeSource,
  LearningObjectDuplicateLink,
  PersistableLearningObject,
} from "@/features/learning/types";
import {
  knowledgeCategorySchema,
  knowledgeImportanceSchema,
  knowledgeStatusSchema,
} from "@/features/knowledge/schema";
import { causeEffectDirectionSchema, generationProvenanceSchema } from "@/features/cause-effect/schema";
import {
  comparisonAxisSchema,
  comparisonDifferenceSchema,
  comparisonModeSchema,
  comparisonSimilaritySchema,
} from "@/features/compare-contrast/schema";

const sourceRowSchema = z.object({
  id: z.uuid(),
  course_id: z.uuid(),
  title: z.string(),
  description: z.string(),
  category: knowledgeCategorySchema,
  importance: knowledgeImportanceSchema,
  estimated_difficulty: z.number(),
  ai_confidence: z.number(),
  status: knowledgeStatusSchema,
  source_document_id: z.uuid(),
  source_page_start: z.number().int().positive(),
  source_page_end: z.number().int().positive(),
  source_excerpt: z.string(),
  source_chunk_ids: z.array(z.uuid()).min(1),
  updated_at: z.string(),
  course: z.object({ title: z.string() }),
  source_document: z.object({ filename: z.string(), storage_path: z.string() }),
});

const jobRowSchema = z.object({
  id: z.uuid(),
  document_id: z.uuid(),
  status: z.enum(["pending", "processing", "completed", "failed", "needs_review"]),
  current_step: z.string(),
  progress: z.number().int().min(0).max(100),
  total_items: z.number().int().nonnegative(),
  processed_items: z.number().int().nonnegative(),
  failed_items: z.number().int().nonnegative(),
  attempt_count: z.number().int().nonnegative(),
  error_message: z.string().nullable(),
});

const checkpointRowSchema = z.object({
  id: z.uuid(),
  job_id: z.uuid(),
  knowledge_item_id: z.uuid(),
  input_hash: z.string(),
  status: z.enum(["pending", "processing", "completed", "failed", "needs_review"]),
  attempt_count: z.number().int().nonnegative(),
  error_message: z.string().nullable(),
});

const objectRowSchema = z.object({
  id: z.uuid(),
  knowledge_item_id: z.uuid(),
  type: learningObjectTypeSchema,
  schema_version: z.enum(["learning-object-v1", "cause-effect-v1", "compare-contrast-v1"]),
  cause_effect_direction: causeEffectDirectionSchema.nullable(),
  cause: z.string().nullable(),
  effect: z.string().nullable(),
  comparison_mode: comparisonModeSchema.nullable(),
  subject_a: z.string().nullable(),
  subject_b: z.string().nullable(),
  comparison_axes: z.array(comparisonAxisSchema),
  expected_similarities: z.array(comparisonSimilaritySchema),
  expected_differences: z.array(comparisonDifferenceSchema),
  generation_provenance: generationProvenanceSchema,
  prompt: z.string(),
  answer: z.string(),
  accepted_answers: z.array(z.string()),
  explanation: z.string(),
  hint: z.string().nullable(),
  misconception: z.string().nullable(),
  importance: knowledgeImportanceSchema,
  estimated_difficulty: z.number(),
  ai_confidence: z.number(),
  source_document_id: z.uuid(),
  source_page_start: z.number().int().positive(),
  source_page_end: z.number().int().positive(),
  source_excerpt: z.string(),
  source_chunk_ids: z.array(z.uuid()).min(1),
  user_edited: z.boolean(),
  status: learningObjectStatusSchema,
});

const comparableRowSchema = z.object({
  id: z.uuid(),
  knowledge_item_id: z.uuid(),
  normalized_prompt: z.string(),
  normalized_answer: z.string(),
  source_excerpt: z.string(),
  source_chunk_ids: z.array(z.uuid()),
  status: learningObjectStatusSchema,
  user_edited: z.boolean(),
});

export class SupabaseLearningObjectRepository implements LearningObjectRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async getKnowledgeSource(knowledgeItemId: string): Promise<LearningKnowledgeSource | null> {
    const { data, error } = await this.supabase
      .from("knowledge_items")
      .select(`
        id, course_id, title, description, category, importance,
        estimated_difficulty, ai_confidence, status, source_document_id,
        source_page_start, source_page_end, source_excerpt, source_chunk_ids, updated_at,
        course:courses!knowledge_items_course_id_fkey(title),
        source_document:documents!knowledge_items_source_document_id_fkey(filename, storage_path)
      `)
      .eq("id", knowledgeItemId)
      .maybeSingle();
    if (error) throw new Error(`Knowledge Itemを取得できませんでした: ${error.message}`);
    if (!data) return null;
    const parsed = sourceRowSchema.safeParse(data as unknown);
    if (!parsed.success) throw new Error("Knowledge Item根拠データの形式が不正です");
    return mapSource(parsed.data);
  }

  async getOrCreateJob(knowledgeItemId: string): Promise<LearningGenerationJob> {
    const { data: jobId, error: rpcError } = await this.supabase.rpc("register_learning_object_job", {
      p_knowledge_item_id: knowledgeItemId,
    });
    if (rpcError || typeof jobId !== "string") {
      throw new Error(`Learning Object jobを登録できませんでした: ${rpcError?.message ?? "job IDが不正です"}`);
    }
    return this.getJob(jobId);
  }

  async getOrCreateCheckpoint(
    jobId: string,
    source: LearningKnowledgeSource,
    inputHash: string,
  ): Promise<LearningGenerationCheckpoint> {
    const { data: existing, error: readError } = await this.supabase
      .from("learning_object_generation_items")
      .select("id, job_id, knowledge_item_id, input_hash, status, attempt_count, error_message")
      .eq("job_id", jobId)
      .eq("knowledge_item_id", source.id)
      .maybeSingle();
    if (readError) throw new Error(`生成checkpointを確認できませんでした: ${readError.message}`);
    if (existing) return parseCheckpoint(existing);

    const { data, error } = await this.supabase
      .from("learning_object_generation_items")
      .insert({ job_id: jobId, knowledge_item_id: source.id, input_hash: inputHash })
      .select("id, job_id, knowledge_item_id, input_hash, status, attempt_count, error_message")
      .single();
    if (error) throw new Error(`生成checkpointを作成できませんでした: ${error.message}`);
    await this.refreshJobCounts(jobId);
    return parseCheckpoint(data);
  }

  async startCheckpoint(checkpointId: string): Promise<void> {
    const { data, error: readError } = await this.supabase
      .from("learning_object_generation_items")
      .select("attempt_count")
      .eq("id", checkpointId)
      .single();
    if (readError) throw new Error(`生成checkpointを開始できませんでした: ${readError.message}`);
    const parsed = z.object({ attempt_count: z.number().int().nonnegative() }).safeParse(data as unknown);
    if (!parsed.success) throw new Error("生成checkpoint試行回数の形式が不正です");
    const { error } = await this.supabase
      .from("learning_object_generation_items")
      .update({
        status: "processing",
        attempt_count: parsed.data.attempt_count + 1,
        error_message: null,
        started_at: new Date().toISOString(),
        completed_at: null,
      })
      .eq("id", checkpointId);
    if (error) throw new Error(`生成checkpointを開始できませんでした: ${error.message}`);
  }

  async completeCheckpoint(checkpointId: string, needsReview: boolean): Promise<void> {
    const { error } = await this.supabase
      .from("learning_object_generation_items")
      .update({
        status: needsReview ? "needs_review" : "completed",
        error_message: null,
        completed_at: new Date().toISOString(),
      })
      .eq("id", checkpointId);
    if (error) throw new Error(`生成checkpointを完了できませんでした: ${error.message}`);
  }

  async failCheckpoint(checkpointId: string, message: string): Promise<void> {
    const { error } = await this.supabase
      .from("learning_object_generation_items")
      .update({ status: "failed", error_message: message, completed_at: new Date().toISOString() })
      .eq("id", checkpointId);
    if (error) throw new Error(`生成checkpointの失敗を保存できませんでした: ${error.message}`);
  }

  async updateJob(jobId: string, update: {
    status: "processing" | "completed" | "failed" | "needs_review";
    currentStep: string;
    progress: number;
    errorMessage: string | null;
  }): Promise<void> {
    const terminal = update.status !== "processing";
    const { error } = await this.supabase
      .from("processing_jobs")
      .update({
        status: update.status,
        current_step: update.currentStep,
        progress: update.progress,
        error_message: update.errorMessage,
        started_at: update.status === "processing" ? new Date().toISOString() : undefined,
        completed_at: terminal ? new Date().toISOString() : null,
      })
      .eq("id", jobId)
      .eq("job_type", "generate_learning_objects");
    if (error) throw new Error(`Learning Object jobを更新できませんでした: ${error.message}`);
  }

  async refreshJobCounts(jobId: string): Promise<LearningGenerationJob> {
    const { data, error } = await this.supabase
      .from("learning_object_generation_items")
      .select("status")
      .eq("job_id", jobId);
    if (error) throw new Error(`Learning Object job集計を取得できませんでした: ${error.message}`);
    const statuses = z.array(z.object({ status: z.enum(["pending", "processing", "completed", "failed", "needs_review", "cancelled"]) })).safeParse(data as unknown);
    if (!statuses.success) throw new Error("Learning Object job集計の形式が不正です");
    const total = statuses.data.length;
    const processed = statuses.data.filter((row) => row.status === "completed" || row.status === "needs_review").length;
    const failed = statuses.data.filter((row) => row.status === "failed").length;
    const progress = total === 0 ? 0 : Math.min(99, Math.round((processed / total) * 100));
    const { error: updateError } = await this.supabase
      .from("processing_jobs")
      .update({ total_items: total, processed_items: processed, failed_items: failed, progress })
      .eq("id", jobId);
    if (updateError) throw new Error(`Learning Object job集計を保存できませんでした: ${updateError.message}`);
    return this.getJob(jobId);
  }

  async replaceCheckpointObjects(
    checkpointId: string,
    objects: readonly PersistableLearningObject[],
  ): Promise<void> {
    const { data: protectedData, error: protectedError } = await this.supabase
      .from("learning_objects")
      .select("id, user_edited, user_confirmed, status")
      .eq("generation_item_id", checkpointId)
      .or("user_edited.eq.true,user_confirmed.eq.true,status.eq.approved");
    if (protectedError) throw new Error(`保護対象問題を確認できませんでした: ${protectedError.message}`);
    const protectedRows = z.array(z.object({
      id: z.uuid(),
      user_edited: z.boolean(),
      user_confirmed: z.boolean(),
      status: learningObjectStatusSchema,
    })).safeParse(protectedData as unknown);
    if (!protectedRows.success) throw new Error("保護対象問題の形式が不正です");
    if (!mayReplaceGeneratedObjects(protectedRows.data.map((row) => ({
      userEdited: row.user_edited,
      userConfirmed: row.user_confirmed,
      status: row.status,
    })))) return;

    const { error: deleteError } = await this.supabase
      .from("learning_objects")
      .delete()
      .eq("generation_item_id", checkpointId)
      .eq("user_edited", false)
      .eq("user_confirmed", false);
    if (deleteError) throw new Error(`再試行前の問題を整理できませんでした: ${deleteError.message}`);
    await this.insertObjects(objects);
  }

  async insertRegenerationCandidates(objects: readonly PersistableLearningObject[]): Promise<void> {
    await this.insertObjects(objects);
  }

  async getLearningObject(objectId: string): Promise<{ source: LearningKnowledgeSource; object: ExistingLearningObject } | null> {
    const { data, error } = await this.supabase
      .from("learning_objects")
      .select(`
        id, knowledge_item_id, type, schema_version, cause_effect_direction, cause, effect,
        comparison_mode, subject_a, subject_b, comparison_axes, expected_similarities, expected_differences,
        generation_provenance, prompt, answer, accepted_answers, explanation,
        hint, misconception, importance, estimated_difficulty, ai_confidence,
        source_document_id, source_page_start, source_page_end, source_excerpt,
        source_chunk_ids, user_edited, status
      `)
      .eq("id", objectId)
      .maybeSingle();
    if (error) throw new Error(`Learning Objectを取得できませんでした: ${error.message}`);
    if (!data) return null;
    const parsed = objectRowSchema.safeParse(data as unknown);
    if (!parsed.success) throw new Error("Learning Objectデータの形式が不正です");
    const source = await this.getKnowledgeSource(parsed.data.knowledge_item_id);
    if (!source) return null;
    return { source, object: mapExistingObject(parsed.data) };
  }

  async listComparableObjects(knowledgeItemId: string): Promise<ComparableLearningObject[]> {
    const source = await this.getKnowledgeSource(knowledgeItemId);
    if (!source) return [];
    const { data, error } = await this.supabase
      .from("learning_objects")
      .select(`
        id, knowledge_item_id, normalized_prompt, normalized_answer,
        source_excerpt, source_chunk_ids, status, user_edited,
        knowledge_item:knowledge_items!inner(course_id)
      `)
      .eq("knowledge_item.course_id", source.courseId);
    if (error) throw new Error(`重複検出対象を取得できませんでした: ${error.message}`);
    const rows = z.array(comparableRowSchema.passthrough()).safeParse(data as unknown);
    if (!rows.success) throw new Error("重複検出対象の形式が不正です");
    return rows.data.map((row) => ({
      id: row.id,
      knowledgeItemId: row.knowledge_item_id,
      normalizedPrompt: row.normalized_prompt,
      normalizedAnswer: row.normalized_answer,
      sourceExcerpt: row.source_excerpt,
      sourceChunkIds: row.source_chunk_ids,
      status: row.status,
      userEdited: row.user_edited,
    }));
  }

  async upsertDuplicateLinks(links: readonly LearningObjectDuplicateLink[]): Promise<void> {
    if (links.length === 0) return;
    const { error } = await this.supabase
      .from("learning_object_candidate_links")
      .upsert(links.map((link) => ({
        object_a_id: link.objectAId,
        object_b_id: link.objectBId,
        similarity_score: link.similarityScore,
        rationale: link.rationale,
      })), { onConflict: "object_a_id,object_b_id" });
    if (error) throw new Error(`問題の重複候補を保存できませんでした: ${error.message}`);
    await Promise.all([...new Set(links.flatMap((link) => [link.objectAId, link.objectBId]))]
      .map((objectId) => this.revalidateGrounding(objectId)));
  }

  async markNeedsReview(objectIds: readonly string[]): Promise<void> {
    for (let index = 0; index < objectIds.length; index += 100) {
      const ids = objectIds.slice(index, index + 100);
      if (ids.length === 0) continue;
      const { error } = await this.supabase
        .from("learning_objects")
        .update({ status: "needs_review", validation_status: "needs_review" })
        .in("id", ids)
        .eq("user_edited", false)
        .eq("user_confirmed", false)
        .neq("status", "approved");
      if (error) throw new Error(`重複候補を要確認にできませんでした: ${error.message}`);
    }
  }

  private async getJob(jobId: string): Promise<LearningGenerationJob> {
    const { data, error } = await this.supabase
      .from("processing_jobs")
      .select("id, document_id, status, current_step, progress, total_items, processed_items, failed_items, attempt_count, error_message")
      .eq("id", jobId)
      .single();
    if (error) throw new Error(`Learning Object jobを取得できませんでした: ${error.message}`);
    const parsed = jobRowSchema.safeParse(data as unknown);
    if (!parsed.success) throw new Error("Learning Object jobの形式が不正です");
    return mapJob(parsed.data);
  }

  private async insertObjects(objects: readonly PersistableLearningObject[]): Promise<void> {
    if (objects.length === 0) return;
    const { data, error } = await this.supabase.from("learning_objects").insert(objects.map((object) => ({
      id: object.id,
      knowledge_item_id: object.knowledgeItemId,
      generation_item_id: object.generationItemId,
      provider_item_key: object.providerItemKey,
      type: object.type,
      schema_version: object.schemaVersion,
      cause_effect_direction: object.direction,
      cause: object.cause,
      effect: object.effect,
      comparison_mode: object.comparisonMode,
      subject_a: object.subjectA,
      subject_b: object.subjectB,
      comparison_axes: object.comparisonAxes,
      expected_similarities: object.expectedSimilarities,
      expected_differences: object.expectedDifferences,
      generation_provenance: object.generationProvenance,
      prompt: object.prompt,
      normalized_prompt: object.normalizedPrompt,
      answer: object.answer,
      normalized_answer: object.normalizedAnswer,
      accepted_answers: object.acceptedAnswers,
      explanation: object.explanation,
      hint: object.hint,
      misconception: object.misconception,
      importance: object.importance,
      estimated_difficulty: object.estimatedDifficulty,
      ai_confidence: object.aiConfidence,
      validation_status: object.validationStatus,
      validation_issues: object.validationIssues,
      source_document_id: object.sourceDocumentId,
      source_page_start: object.sourcePageStart,
      source_page_end: object.sourcePageEnd,
      source_excerpt: object.sourceExcerpt,
      source_chunk_ids: object.sourceChunkIds,
      status: object.status,
      user_edited: object.userEdited,
      user_confirmed: false,
      regeneration_of_id: object.regenerationOfId,
      regeneration_scope: object.regenerationScope,
      is_regeneration_candidate: object.isRegenerationCandidate,
      generated_at: object.generatedAt,
    }))).select("id");
    if (error) throw new Error(`Learning Objectを保存できませんでした: ${error.message}`);
    const inserted = z.array(z.object({ id: z.uuid() })).safeParse(data as unknown);
    if (!inserted.success || inserted.data.length !== objects.length) {
      throw new Error("保存したLearning Objectの形式が不正です");
    }
    await Promise.all(inserted.data.map((object) => this.revalidateGrounding(object.id)));
  }

  private async revalidateGrounding(objectId: string): Promise<void> {
    const { error } = await this.supabase.rpc("revalidate_learning_object_grounding", {
      p_learning_object_id: objectId,
    });
    if (error) throw new Error(`問題の根拠を再検証できませんでした: ${error.message}`);
  }
}

function parseCheckpoint(value: unknown): LearningGenerationCheckpoint {
  const parsed = checkpointRowSchema.safeParse(value);
  if (!parsed.success) throw new Error("生成checkpointの形式が不正です");
  return {
    id: parsed.data.id,
    jobId: parsed.data.job_id,
    knowledgeItemId: parsed.data.knowledge_item_id,
    inputHash: parsed.data.input_hash,
    status: parsed.data.status,
    attemptCount: parsed.data.attempt_count,
    errorMessage: parsed.data.error_message,
  };
}

function mapSource(row: z.infer<typeof sourceRowSchema>): LearningKnowledgeSource {
  return {
    id: row.id,
    courseId: row.course_id,
    courseTitle: row.course.title,
    title: row.title,
    description: row.description,
    category: row.category,
    importance: row.importance,
    estimatedDifficulty: row.estimated_difficulty,
    aiConfidence: row.ai_confidence,
    status: row.status,
    sourceDocumentId: row.source_document_id,
    sourceFilename: row.source_document.filename,
    sourceStoragePath: row.source_document.storage_path,
    sourcePageStart: row.source_page_start,
    sourcePageEnd: row.source_page_end,
    sourceExcerpt: row.source_excerpt,
    sourceChunkIds: row.source_chunk_ids,
    updatedAt: row.updated_at,
  };
}

function mapJob(row: z.infer<typeof jobRowSchema>): LearningGenerationJob {
  return {
    id: row.id,
    documentId: row.document_id,
    status: row.status,
    currentStep: row.current_step,
    progress: row.progress,
    totalItems: row.total_items,
    processedItems: row.processed_items,
    failedItems: row.failed_items,
    attemptCount: row.attempt_count,
    errorMessage: row.error_message,
  };
}

function mapExistingObject(row: z.infer<typeof objectRowSchema>): ExistingLearningObject {
  return {
    id: row.id,
    knowledgeItemId: row.knowledge_item_id,
    type: row.type,
    schemaVersion: row.schema_version,
    direction: row.cause_effect_direction,
    cause: row.cause,
    effect: row.effect,
    comparisonMode: row.comparison_mode,
    subjectA: row.subject_a,
    subjectB: row.subject_b,
    comparisonAxes: row.comparison_axes,
    expectedSimilarities: row.expected_similarities,
    expectedDifferences: row.expected_differences,
    generationProvenance: row.generation_provenance,
    prompt: row.prompt,
    answer: row.answer,
    acceptedAnswers: row.accepted_answers,
    explanation: row.explanation,
    hint: row.hint,
    misconception: row.misconception,
    importance: row.importance,
    estimatedDifficulty: row.estimated_difficulty,
    aiConfidence: row.ai_confidence,
    sourceDocumentId: row.source_document_id,
    sourcePageStart: row.source_page_start,
    sourcePageEnd: row.source_page_end,
    sourceExcerpt: row.source_excerpt,
    sourceChunkIds: row.source_chunk_ids,
    userEdited: row.user_edited,
    status: row.status,
  };
}
