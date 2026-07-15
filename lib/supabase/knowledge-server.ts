import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  KnowledgeBatchInsert,
  KnowledgeDocumentContext,
  KnowledgeProcessingRepository,
} from "@/features/knowledge/pipeline";
import {
  knowledgeHierarchyLevelSchema,
  knowledgeStatusSchema,
} from "@/features/knowledge/schema";
import { learningModeSchema } from "@/features/course-profile/schema";
import {
  type AutomaticMedicalTaxonomyLabeling,
} from "@/features/medical-taxonomy/automatic-label";
import type {
  ComparableKnowledgeItem,
  KnowledgeBatchSnapshot,
  KnowledgeCandidateLink,
  KnowledgeJobSnapshot,
  KnowledgeSourceChunk,
  PersistableKnowledgeItem,
} from "@/features/knowledge/types";
import type { KnowledgeParentUpdate } from "@/features/knowledge/hierarchy";

const documentRowSchema = z.object({
  id: z.uuid(),
  filename: z.string(),
  extraction_status: z.string(),
  ocr_status: z.string(),
  courses: z.object({
    id: z.uuid(),
    title: z.string(),
    subject: z.string(),
    learning_mode: learningModeSchema,
  }),
});

const chunkRowSchema = z.object({
  id: z.uuid(),
  document_id: z.uuid(),
  page_start: z.number().int().positive(),
  page_end: z.number().int().positive(),
  heading_path: z.array(z.string()),
  raw_content: z.string(),
  normalized_content: z.string(),
});

const jobRowSchema = z.object({
  id: z.uuid(),
  document_id: z.uuid(),
  status: z.enum(["pending", "processing", "completed", "failed", "needs_review"]),
  current_step: z.string(),
  progress: z.number().int().min(0).max(100),
  attempt_count: z.number().int().nonnegative(),
  error_message: z.string().nullable(),
});

const batchRowSchema = z.object({
  id: z.uuid(),
  job_id: z.uuid(),
  batch_index: z.number().int().nonnegative(),
  input_hash: z.string(),
  status: z.enum(["pending", "processing", "completed", "failed", "needs_review"]),
  attempt_count: z.number().int().nonnegative(),
  error_message: z.string().nullable(),
});

const comparableRowSchema = z.object({
  id: z.uuid(),
  course_id: z.uuid(),
  parent_id: z.uuid().nullable(),
  hierarchy_level: knowledgeHierarchyLevelSchema,
  hierarchy_path: z.array(z.string()),
  title: z.string(),
  normalized_title: z.string(),
  description: z.string(),
  source_document_id: z.uuid(),
  source_excerpt: z.string(),
  status: knowledgeStatusSchema,
  user_confirmed: z.boolean(),
  user_edited: z.boolean(),
});

export class SupabaseKnowledgeRepository implements KnowledgeProcessingRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async getDocument(documentId: string): Promise<KnowledgeDocumentContext | null> {
    const { data, error } = await this.supabase
      .from("documents")
      .select("id, filename, extraction_status, ocr_status, courses!inner(id, title, subject, learning_mode)")
      .eq("id", documentId)
      .maybeSingle();
    if (error) throw new Error(`PDF情報を取得できませんでした: ${error.message}`);
    if (!data) return null;
    const parsed = documentRowSchema.safeParse(data as unknown);
    if (!parsed.success) throw new Error("PDF情報の形式が不正です。Phase 3マイグレーションを確認してください");
    return {
      id: parsed.data.id,
      courseId: parsed.data.courses.id,
      courseTitle: parsed.data.courses.title,
      subject: parsed.data.courses.subject,
      learningMode: parsed.data.courses.learning_mode,
      filename: parsed.data.filename,
      extractionStatus: parsed.data.extraction_status,
      ocrStatus: parsed.data.ocr_status,
    };
  }

  async getDocumentChunks(documentId: string): Promise<KnowledgeSourceChunk[]> {
    const { data, error } = await this.supabase
      .from("document_chunks")
      .select("id, document_id, page_start, page_end, heading_path, raw_content, normalized_content")
      .eq("document_id", documentId)
      .order("page_start", { ascending: true });
    if (error) throw new Error(`document_chunksを取得できませんでした: ${error.message}`);
    const parsed = z.array(chunkRowSchema).safeParse(data as unknown);
    if (!parsed.success) throw new Error("document_chunksの形式が不正です");
    return parsed.data.map((row) => ({
      id: row.id,
      documentId: row.document_id,
      pageStart: row.page_start,
      pageEnd: row.page_end,
      headingPath: row.heading_path,
      rawContent: row.raw_content,
      normalizedContent: row.normalized_content,
    }));
  }

  async getOrCreateJob(documentId: string): Promise<KnowledgeJobSnapshot> {
    const { data: jobIdData, error: rpcError } = await this.supabase.rpc("register_knowledge_job", {
      p_document_id: documentId,
    });
    if (rpcError) throw new Error(`Knowledge Itemジョブを登録できませんでした: ${rpcError.message}`);
    const jobId = z.uuid().safeParse(jobIdData as unknown);
    if (!jobId.success) throw new Error("Knowledge ItemジョブIDの形式が不正です");
    const { data, error } = await this.supabase
      .from("processing_jobs")
      .select("id, document_id, status, current_step, progress, attempt_count, error_message")
      .eq("id", jobId.data)
      .single();
    if (error) throw new Error(`Knowledge Itemジョブを取得できませんでした: ${error.message}`);
    const parsed = jobRowSchema.safeParse(data as unknown);
    if (!parsed.success) throw new Error("Knowledge Itemジョブの形式が不正です");
    return mapJob(parsed.data);
  }

  async startJob(jobId: string, step: string): Promise<void> {
    const { error } = await this.supabase.rpc("start_knowledge_job", {
      p_job_id: jobId,
      p_step: step,
    });
    if (error) throw new Error(`Knowledge Itemジョブを開始できませんでした: ${error.message}`);
  }

  async updateJob(jobId: string, update: {
    status: "processing" | "completed" | "failed" | "needs_review";
    currentStep: string;
    progress: number;
    errorMessage: string | null;
  }): Promise<void> {
    const terminal = update.status === "completed" || update.status === "failed" || update.status === "needs_review";
    const { error } = await this.supabase
      .from("processing_jobs")
      .update({
        status: update.status,
        current_step: update.currentStep,
        progress: update.progress,
        error_message: update.errorMessage,
        completed_at: terminal ? new Date().toISOString() : null,
      })
      .eq("id", jobId)
      .eq("job_type", "extract_knowledge");
    if (error) throw new Error(`Knowledge Itemジョブを更新できませんでした: ${error.message}`);
  }

  async ensureBatches(batches: readonly KnowledgeBatchInsert[]): Promise<void> {
    if (batches.length === 0) return;
    const rows = batches.map((batch) => ({
      job_id: batch.jobId,
      course_id: batch.courseId,
      document_id: batch.documentId,
      batch_index: batch.batchIndex,
      input_hash: batch.inputHash,
      chunk_ids: batch.chunkIds,
      page_start: batch.pageStart,
      page_end: batch.pageEnd,
      status: "pending",
    }));
    const { error } = await this.supabase
      .from("knowledge_extraction_batches")
      .upsert(rows, { onConflict: "job_id,batch_index", ignoreDuplicates: true });
    if (error) throw new Error(`Knowledge Item batchを登録できませんでした: ${error.message}`);
  }

  async listBatches(jobId: string): Promise<KnowledgeBatchSnapshot[]> {
    const { data, error } = await this.supabase
      .from("knowledge_extraction_batches")
      .select("id, job_id, batch_index, input_hash, status, attempt_count, error_message")
      .eq("job_id", jobId)
      .order("batch_index", { ascending: true });
    if (error) throw new Error(`Knowledge Item batchを取得できませんでした: ${error.message}`);
    const parsed = z.array(batchRowSchema).safeParse(data as unknown);
    if (!parsed.success) throw new Error("Knowledge Item batchの形式が不正です");
    return parsed.data.map((row) => ({
      id: row.id,
      jobId: row.job_id,
      batchIndex: row.batch_index,
      inputHash: row.input_hash,
      status: row.status,
      attemptCount: row.attempt_count,
      errorMessage: row.error_message,
    }));
  }

  async startBatch(batchId: string): Promise<void> {
    const { data, error: readError } = await this.supabase
      .from("knowledge_extraction_batches")
      .select("attempt_count")
      .eq("id", batchId)
      .single();
    if (readError) throw new Error(`Knowledge Item batchを開始できませんでした: ${readError.message}`);
    const parsed = z.object({ attempt_count: z.number().int().nonnegative() }).safeParse(data as unknown);
    if (!parsed.success) throw new Error("Knowledge Item batch試行回数の形式が不正です");
    const { error } = await this.supabase
      .from("knowledge_extraction_batches")
      .update({
        status: "processing",
        attempt_count: parsed.data.attempt_count + 1,
        error_message: null,
        started_at: new Date().toISOString(),
        completed_at: null,
      })
      .eq("id", batchId);
    if (error) throw new Error(`Knowledge Item batchを開始できませんでした: ${error.message}`);
  }

  async completeBatch(batchId: string): Promise<void> {
    const { error } = await this.supabase
      .from("knowledge_extraction_batches")
      .update({ status: "completed", error_message: null, completed_at: new Date().toISOString() })
      .eq("id", batchId);
    if (error) throw new Error(`Knowledge Item batchを完了できませんでした: ${error.message}`);
  }

  async failBatch(batchId: string, message: string): Promise<void> {
    const { error } = await this.supabase
      .from("knowledge_extraction_batches")
      .update({ status: "failed", error_message: message, completed_at: new Date().toISOString() })
      .eq("id", batchId);
    if (error) throw new Error(`Knowledge Item batchの失敗を保存できませんでした: ${error.message}`);
  }

  async replaceBatchItems(batchId: string, items: readonly PersistableKnowledgeItem[]): Promise<void> {
    const { data: protectedData, error: protectedError } = await this.supabase
      .from("knowledge_items")
      .select("id")
      .eq("generation_batch_id", batchId)
      .or("user_confirmed.eq.true,user_edited.eq.true");
    if (protectedError) throw new Error(`保護対象Knowledge Itemを確認できませんでした: ${protectedError.message}`);
    const protectedRows = z.array(z.object({ id: z.uuid() })).safeParse(protectedData as unknown);
    if (!protectedRows.success) throw new Error("保護対象Knowledge Itemの形式が不正です");
    if (protectedRows.data.length > 0) return;

    const { error: deleteError } = await this.supabase
      .from("knowledge_items")
      .delete()
      .eq("generation_batch_id", batchId)
      .eq("user_confirmed", false)
      .eq("user_edited", false);
    if (deleteError) throw new Error(`再試行前のKnowledge Itemを整理できませんでした: ${deleteError.message}`);
    if (items.length === 0) return;

    const { error: insertError } = await this.supabase.from("knowledge_items").insert(items.map((item) => ({
      id: item.id,
      generation_batch_id: item.generationBatchId,
      provider_item_key: item.providerItemKey,
      course_id: item.courseId,
      parent_id: item.parentId,
      hierarchy_level: item.hierarchyLevel,
      hierarchy_path: item.hierarchyPath,
      title: item.title,
      normalized_title: item.normalizedTitle,
      description: item.description,
      category: item.category,
      importance: item.importance,
      estimated_difficulty: item.estimatedDifficulty,
      ai_confidence: item.aiConfidence,
      source_document_id: item.sourceDocumentId,
      source_page_start: item.sourcePageStart,
      source_page_end: item.sourcePageEnd,
      source_excerpt: item.sourceExcerpt,
      source_chunk_ids: item.sourceChunkIds,
      status: item.status,
      user_confirmed: false,
      user_edited: false,
    })));
    if (insertError) throw new Error(`Knowledge Itemを保存できませんでした: ${insertError.message}`);

    const sources = items.flatMap((item) => item.sourceChunkIds.map((chunkId) => ({
      knowledge_item_id: item.id,
      document_chunk_id: chunkId,
    })));
    const prerequisites = items.flatMap((item) => item.prerequisiteIds.map((prerequisiteId) => ({
      knowledge_item_id: item.id,
      prerequisite_id: prerequisiteId,
    })));
    const relations = items.flatMap((item) => item.relatedIds.map((relatedId) => ({
      knowledge_item_id: item.id,
      related_item_id: relatedId,
    })));
    if (sources.length > 0) {
      const { error } = await this.supabase.from("knowledge_item_sources").insert(sources);
      if (error) throw new Error(`Knowledge Itemの根拠chunkを保存できませんでした: ${error.message}`);
    }
    if (prerequisites.length > 0) {
      const { error } = await this.supabase.from("knowledge_item_prerequisites").insert(prerequisites);
      if (error) throw new Error(`Knowledge Itemの前提関係を保存できませんでした: ${error.message}`);
    }
    if (relations.length > 0) {
      const { error } = await this.supabase.from("knowledge_item_relations").insert(relations);
      if (error) throw new Error(`Knowledge Itemの関連関係を保存できませんでした: ${error.message}`);
    }
  }

  async persistAutomaticMedicalTaxonomy(input: readonly {
    knowledgeItemId: string;
    labeling: AutomaticMedicalTaxonomyLabeling;
  }[]): Promise<void> {
    for (const entry of input) {
      const { error } = await this.supabase.rpc("persist_own_automatic_medical_taxonomy", {
        p_knowledge_item_id: entry.knowledgeItemId,
        p_assignments: entry.labeling.assignments.map((assignment) => ({
          dimension: assignment.dimension,
          code: assignment.code,
          assignmentRole: assignment.assignmentRole,
          confidence: assignment.confidence,
        })),
        p_mark_needs_review: entry.labeling.needsReview,
      });
      if (error) throw new Error(`自動医学分類を保存できませんでした: ${error.message}`);
    }
  }

  async listCourseItems(courseId: string): Promise<ComparableKnowledgeItem[]> {
    const { data, error } = await this.supabase
      .from("knowledge_items")
      .select("id, course_id, parent_id, hierarchy_level, hierarchy_path, title, normalized_title, description, source_document_id, source_excerpt, status, user_confirmed, user_edited")
      .eq("course_id", courseId);
    if (error) throw new Error(`Knowledge Item候補を取得できませんでした: ${error.message}`);
    const parsed = z.array(comparableRowSchema).safeParse(data as unknown);
    if (!parsed.success) throw new Error("Knowledge Item候補の形式が不正です");
    return parsed.data.map((row) => ({
      id: row.id,
      courseId: row.course_id,
      parentId: row.parent_id,
      hierarchyLevel: row.hierarchy_level,
      hierarchyPath: row.hierarchy_path,
      title: row.title,
      normalizedTitle: row.normalized_title,
      description: row.description,
      sourceDocumentId: row.source_document_id,
      sourceExcerpt: row.source_excerpt,
      status: row.status,
      userConfirmed: row.user_confirmed,
      userEdited: row.user_edited,
    }));
  }

  async upsertCandidateLinks(links: readonly KnowledgeCandidateLink[]): Promise<void> {
    if (links.length === 0) return;
    const { error } = await this.supabase
      .from("knowledge_item_candidate_links")
      .upsert(links.map((link) => ({
        course_id: link.courseId,
        item_a_id: link.itemAId,
        item_b_id: link.itemBId,
        kind: link.kind,
        similarity_score: link.similarityScore,
        rationale: link.rationale,
      })), { onConflict: "item_a_id,item_b_id,kind" });
    if (error) throw new Error(`重複・矛盾候補を保存できませんでした: ${error.message}`);
  }

  async markItemsNeedsReview(itemIds: readonly string[]): Promise<void> {
    for (let index = 0; index < itemIds.length; index += 100) {
      const ids = itemIds.slice(index, index + 100);
      if (ids.length === 0) continue;
      const { error } = await this.supabase
        .from("knowledge_items")
        .update({ status: "needs_review" })
        .in("id", ids)
        .eq("user_confirmed", false)
        .eq("user_edited", false)
        .in("status", ["draft", "needs_review"]);
      if (error) throw new Error(`確認対象Knowledge Itemを更新できませんでした: ${error.message}`);
    }
  }

  async updateParentLinks(updates: readonly KnowledgeParentUpdate[]): Promise<void> {
    for (const update of updates) {
      const { error } = await this.supabase
        .from("knowledge_items")
        .update({ parent_id: update.parentId })
        .eq("id", update.itemId)
        .eq("user_confirmed", false)
        .eq("user_edited", false);
      if (error) throw new Error(`Knowledge Item階層を保存できませんでした: ${error.message}`);
    }
  }
}

function mapJob(row: z.infer<typeof jobRowSchema>): KnowledgeJobSnapshot {
  return {
    id: row.id,
    documentId: row.document_id,
    status: row.status,
    currentStep: row.current_step,
    progress: row.progress,
    attemptCount: row.attempt_count,
    errorMessage: row.error_message,
  };
}
