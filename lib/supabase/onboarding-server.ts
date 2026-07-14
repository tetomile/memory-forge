import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deriveOnboardingPlan } from "@/features/onboarding/progress";
import {
  activationStatusSchema,
  onboardingDocumentStatusSchema,
  onboardingStateSchema,
  type OnboardingPlan,
  type OnboardingState,
} from "@/features/onboarding/schema";
import {
  SAMPLE_COURSE_FILENAME,
  SAMPLE_COURSE_PDF_SHA256,
  SAMPLE_COURSE_PDF_SIZE,
  SAMPLE_COURSE_VERSION,
  normalizeSampleText,
  sampleCourseTemplate,
} from "@/features/onboarding/sample-course";

const rawStateSchema = z.object({
  user_id: z.uuid(), onboarding_version: z.number().int().positive(), selected_path: z.enum(["own_document", "sample_course"]).nullable(),
  last_step: z.enum(["welcome", "path_selection", "profile_setup", "course_ready", "document_uploaded", "document_processing", "document_processed", "verified_objects_ready", "first_study_ready", "recall_in_progress", "activated"]),
  sample_course_id: z.uuid().nullable(), started_at: z.string().nullable(), dismissed_at: z.string().nullable(), resumed_at: z.string().nullable(), completed_at: z.string().nullable(), created_at: z.string(), updated_at: z.string(),
});
// PostgreSQL returns a nullable composite result as an object whose fields are
// all null through the RPC bridge. It represents the absence of UX-only state
// for a new user, not a malformed persisted onboarding row.
const absentRawStateSchema = z.object({
  user_id: z.null(), onboarding_version: z.null(), selected_path: z.null(), last_step: z.null(),
  sample_course_id: z.null(), started_at: z.null(), dismissed_at: z.null(), resumed_at: z.null(),
  completed_at: z.null(), created_at: z.null(), updated_at: z.null(),
}).passthrough();
const reservationSchema = z.array(z.object({ course_id: z.uuid(), created: z.boolean() })).length(1);
const documentIdSchema = z.object({ id: z.uuid(), storage_path: z.string() });
const registeredDocumentSchema = z.array(z.object({ document_id: z.uuid(), job_id: z.uuid() })).length(1);
const objectIdSchema = z.object({ id: z.uuid(), grounding_status: z.string() });
const sampleKnowledgeRowSchema = z.object({ id: z.uuid(), provider_item_key: z.string() });

export type OnboardingSnapshot = {
  state: OnboardingState | null;
  activation: z.infer<typeof activationStatusSchema>;
  plan: OnboardingPlan;
};

export async function getOnboardingSnapshot(supabase: SupabaseClient): Promise<OnboardingSnapshot> {
  const { data: statusData, error: statusError } = await supabase.rpc("refresh_own_activation_milestones");
  if (statusError) throw new Error("Activation状態を取得できませんでした");
  const activation = activationStatusSchema.safeParse(statusData as unknown);
  if (!activation.success) throw new Error("Activation状態の形式が不正です");

  const { data: reconciled, error: reconcileError } = await supabase.rpc("reconcile_own_onboarding_completion");
  if (reconcileError) throw new Error("オンボーディング状態を同期できませんでした");
  const state = mapOnboardingState(reconciled);
  const { data: documents, error: documentError } = await supabase
    .from("documents")
    .select("extraction_status, ocr_status");
  if (documentError) throw new Error("PDF処理状態を取得できませんでした");
  const parsedDocuments = z.array(z.object({ extraction_status: onboardingDocumentStatusSchema.shape.extractionStatus, ocr_status: onboardingDocumentStatusSchema.shape.ocrStatus }))
    .safeParse(documents as unknown);
  if (!parsedDocuments.success) throw new Error("PDF処理状態の形式が不正です");
  const plan = deriveOnboardingPlan({
    activation: activation.data,
    state,
    documents: parsedDocuments.data.map((document) => ({ extractionStatus: document.extraction_status, ocrStatus: document.ocr_status })),
  });
  return { state, activation: activation.data, plan };
}

export async function saveOnboardingState(input: {
  supabase: SupabaseClient;
  action: "start" | "select_path" | "view_step" | "dismiss" | "resume" | "progress";
  selectedPath: "own_document" | "sample_course" | null;
  lastStep: Exclude<OnboardingState["lastStep"], "activated">;
  sampleCourseId: string | null;
}): Promise<OnboardingState> {
  const { data, error } = await input.supabase.rpc("save_own_onboarding_state", {
    p_onboarding_version: 1,
    p_selected_path: input.selectedPath,
    p_last_step: input.lastStep,
    p_sample_course_id: input.sampleCourseId,
    p_action: input.action,
  });
  if (error) throw new Error("オンボーディング状態を保存できませんでした");
  const state = mapOnboardingState(data);
  if (!state) throw new Error("オンボーディング状態の形式が不正です");
  return state;
}

export async function ensureSampleCourse(input: {
  supabase: SupabaseClient;
  userId: string;
  pdfBytes: Uint8Array;
}): Promise<{ courseId: string; documentId: string; created: boolean }> {
  if (input.pdfBytes.byteLength !== SAMPLE_COURSE_PDF_SIZE || await sha256(input.pdfBytes) !== SAMPLE_COURSE_PDF_SHA256) {
    throw new Error("サンプル教材テンプレートを確認できませんでした");
  }
  const { data: reserved, error: reserveError } = await input.supabase.rpc("reserve_own_sample_course");
  if (reserveError) throw new Error("サンプル教材を予約できませんでした");
  const reservation = reservationSchema.safeParse(reserved as unknown);
  if (!reservation.success) throw new Error("サンプル教材の予約応答が不正です");
  const { course_id: courseId, created } = reservation.data[0]!;

  const { data: existingDocument, error: existingDocumentError } = await input.supabase
    .from("documents")
    .select("id, storage_path")
    .eq("course_id", courseId)
    .eq("filename", SAMPLE_COURSE_FILENAME)
    .maybeSingle();
  if (existingDocumentError) throw new Error("サンプル文書を確認できませんでした");
  const parsedExisting = existingDocument ? documentIdSchema.safeParse(existingDocument as unknown) : null;
  if (parsedExisting && !parsedExisting.success) throw new Error("サンプル文書の形式が不正です");
  const documentId = parsedExisting?.data.id ?? crypto.randomUUID();
  const storagePath = parsedExisting?.data.storage_path ?? `${input.userId}/${courseId}/${documentId}/${SAMPLE_COURSE_FILENAME}`;

  const { error: uploadError } = await input.supabase.storage.from("source-pdfs").upload(storagePath, input.pdfBytes, {
    contentType: "application/pdf", cacheControl: "3600", upsert: true,
  });
  if (uploadError) throw new Error("サンプルPDFを保存できませんでした");

  if (!parsedExisting) {
    const { data: registered, error: registrationError } = await input.supabase.rpc("register_pdf_document", {
      p_document_id: documentId, p_course_id: courseId, p_filename: SAMPLE_COURSE_FILENAME,
      p_storage_path: storagePath, p_mime_type: "application/pdf", p_file_size: input.pdfBytes.byteLength,
    });
    if (registrationError) throw new Error("サンプルPDFを登録できませんでした");
    if (!registeredDocumentSchema.safeParse(registered as unknown).success) throw new Error("サンプルPDF登録の応答が不正です");
  }

  const textCharacterCount = sampleCourseTemplate.pages.reduce((total, page) => total + page.content.length, 0);
  const [{ error: documentUpdateError }, { error: jobUpdateError }] = await Promise.all([
    input.supabase.from("documents").update({
      page_count: sampleCourseTemplate.pages.length, text_page_count: sampleCourseTemplate.pages.length,
      text_character_count: textCharacterCount, extraction_status: "completed", ocr_status: "not_required", processing_error: null,
    }).eq("id", documentId),
    input.supabase.from("processing_jobs").update({ status: "completed", current_step: "finalizing_document", progress: 100, completed_at: new Date().toISOString(), error_message: null }).eq("document_id", documentId).eq("job_type", "extract_text"),
  ]);
  if (documentUpdateError || jobUpdateError) throw new Error("サンプル教材の準備状態を保存できませんでした");

  const { data: existingObjects, error: existingObjectsError } = await input.supabase
    .from("learning_objects")
    .select("id, grounding_status")
    .eq("source_document_id", documentId);
  if (existingObjectsError) throw new Error("サンプル問題を確認できませんでした");
  const parsedObjects = z.array(objectIdSchema).safeParse(existingObjects as unknown);
  if (!parsedObjects.success) throw new Error("サンプル問題の形式が不正です");
  const ready = parsedObjects.data.length === sampleCourseTemplate.items.length
    && parsedObjects.data.every((object) => object.grounding_status === "grounded");
  if (ready) {
    await ensureSampleMedicalTaxonomy(input.supabase, courseId);
    return { courseId, documentId, created: false };
  }

  const { error: deleteKnowledgeError } = await input.supabase.from("knowledge_items").delete().eq("course_id", courseId);
  if (deleteKnowledgeError) throw new Error("不完全なサンプル教材を再準備できませんでした");
  const { error: deleteChunkError } = await input.supabase.from("document_chunks").delete().eq("document_id", documentId);
  if (deleteChunkError) throw new Error("不完全なサンプル文書を再準備できませんでした");

  const chunks = sampleCourseTemplate.pages.map((page) => ({
    id: crypto.randomUUID(), document_id: documentId, page_start: page.page, page_end: page.page,
    heading_path: page.headingPath, raw_content: page.content, normalized_content: normalizeSampleText(page.content),
    metadata: { template_version: SAMPLE_COURSE_VERSION, prepared_demo: true },
  }));
  const { error: chunkError } = await input.supabase.from("document_chunks").insert(chunks);
  if (chunkError) throw new Error("サンプルPDFのページ根拠を保存できませんでした");
  const chunkIdByPage = new Map(chunks.map((chunk) => [chunk.page_start, chunk.id]));
  const knowledgeRows = sampleCourseTemplate.items.map((item) => {
    const chunkId = chunkIdByPage.get(item.page);
    if (!chunkId) throw new Error("サンプル教材のページ対応が不正です");
    return {
      id: crypto.randomUUID(), course_id: courseId, title: item.title, description: item.explanation,
      category: item.category, importance: item.importance, estimated_difficulty: 0.35, ai_confidence: 1,
      source_document_id: documentId, source_page_start: item.page, source_page_end: item.page,
      source_excerpt: item.sourceExcerpt, status: "approved", provider_item_key: item.key,
      hierarchy_level: "concept", hierarchy_path: ["循環生理の基礎"], normalized_title: normalizeSampleText(item.title),
      source_chunk_ids: [chunkId], user_edited: false,
    };
  });
  const { error: knowledgeError } = await input.supabase.from("knowledge_items").insert(knowledgeRows);
  if (knowledgeError) throw new Error("サンプル知識項目を保存できませんでした");
  const { error: sourceLinkError } = await input.supabase.from("knowledge_item_sources").insert(knowledgeRows.map((item) => ({ knowledge_item_id: item.id, document_chunk_id: item.source_chunk_ids[0] })));
  if (sourceLinkError) throw new Error("サンプル問題の根拠リンクを保存できませんでした");

  const objectRows = sampleCourseTemplate.items.map((item, index) => {
    const knowledge = knowledgeRows[index];
    if (!knowledge) throw new Error("サンプル知識項目の対応が不正です");
    return {
      id: crypto.randomUUID(), knowledge_item_id: knowledge.id, type: item.type, prompt: item.prompt,
      answer: item.answer, accepted_answers: [item.answer], explanation: item.explanation, hint: null, misconception: null,
      importance: item.importance, estimated_difficulty: 0.35, ai_confidence: 1, validation_status: "valid",
      source_document_id: documentId, source_page_start: item.page, source_page_end: item.page,
      source_excerpt: item.sourceExcerpt, source_chunk_ids: knowledge.source_chunk_ids, user_edited: false,
      status: "approved", provider_item_key: item.key, normalized_prompt: normalizeSampleText(item.prompt),
      normalized_answer: normalizeSampleText(item.answer), validation_issues: [], user_confirmed: false,
      is_regeneration_candidate: false,
    };
  });
  const { error: objectError } = await input.supabase.from("learning_objects").insert(objectRows);
  if (objectError) throw new Error("サンプル問題を保存できませんでした");
  for (const object of objectRows) {
    const { error: groundingError } = await input.supabase.rpc("revalidate_learning_object_grounding", { p_learning_object_id: object.id });
    if (groundingError) throw new Error("サンプル問題の根拠を確認できませんでした");
  }
  await ensureSampleMedicalTaxonomy(input.supabase, courseId);
  return { courseId, documentId, created };
}

async function ensureSampleMedicalTaxonomy(supabase: SupabaseClient, courseId: string): Promise<void> {
  const { data, error } = await supabase.from("knowledge_items")
    .select("id, provider_item_key").eq("course_id", courseId);
  if (error) throw new Error("サンプル教材の医学分類を確認できませんでした");
  const parsed = z.array(sampleKnowledgeRowSchema).safeParse(data as unknown);
  if (!parsed.success) throw new Error("サンプル教材の医学分類対応が不正です");
  const itemByKey = new Map(sampleCourseTemplate.items.map((item) => [item.key, item]));
  for (const row of parsed.data) {
    const item = itemByKey.get(row.provider_item_key);
    if (!item) continue;
    const assignments = [
      { dimension: "discipline", code: sampleCourseTemplate.taxonomy.discipline, role: "primary" },
      { dimension: "organ_system", code: sampleCourseTemplate.taxonomy.primaryOrganSystem, role: "primary" },
      { dimension: "knowledge_kind", code: item.taxonomy.knowledgeKind, role: "primary" },
      { dimension: "clinical_task", code: item.taxonomy.clinicalTask, role: "primary" },
      { dimension: "exam_relevance", code: sampleCourseTemplate.taxonomy.examRelevance, role: "secondary" },
    ] as const;
    for (const assignment of assignments) {
      const { error: assignmentError } = await supabase.rpc("assign_own_sample_medical_taxonomy", {
        p_knowledge_item_id: row.id,
        p_dimension: assignment.dimension,
        p_code: assignment.code,
        p_assignment_role: assignment.role,
      });
      if (assignmentError) throw new Error("サンプル教材の医学分類を保存できませんでした");
    }
  }
}

export function mapOnboardingState(value: unknown): OnboardingState | null {
  if (value === null) return null;
  if (absentRawStateSchema.safeParse(value).success) return null;
  const parsed = rawStateSchema.safeParse(value);
  if (!parsed.success) throw new Error("オンボーディング状態の形式が不正です");
  return onboardingStateSchema.parse({
    userId: parsed.data.user_id, onboardingVersion: parsed.data.onboarding_version, selectedPath: parsed.data.selected_path,
    lastStep: parsed.data.last_step, sampleCourseId: parsed.data.sample_course_id, startedAt: parsed.data.started_at,
    dismissedAt: parsed.data.dismissed_at, resumedAt: parsed.data.resumed_at, completedAt: parsed.data.completed_at,
    createdAt: parsed.data.created_at, updatedAt: parsed.data.updated_at,
  });
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
