import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PageChunkInsert } from "@/features/pdf/chunks";
import type {
  DocumentExtractionSummary,
  PdfObjectStorage,
  PdfProcessingRepository,
} from "@/features/pdf/pipeline";
import type {
  PdfProcessingStep,
  PersistedDocument,
  ProcessingJobSnapshot,
} from "@/features/pdf/types";
import { MAX_PDF_BYTES } from "@/features/pdf/validation";

const PDF_BUCKET = "source-pdfs";
const CHUNK_BATCH_SIZE = 100;

const documentRowSchema = z.object({
  id: z.uuid(),
  filename: z.string(),
  storage_path: z.string(),
  mime_type: z.literal("application/pdf"),
  file_size: z.number().int().positive(),
  page_count: z.number().int().positive().nullable(),
  text_character_count: z.number().int().nonnegative(),
  text_page_count: z.number().int().nonnegative(),
});

const jobRowSchema = z.object({
  id: z.uuid(),
  document_id: z.uuid(),
  status: z.enum(["pending", "processing", "completed", "failed", "needs_review"]),
  current_step: z.enum([
    "queued",
    "validating_file",
    "extracting_pages",
    "checking_ocr",
    "persisting_chunks",
    "finalizing_document",
  ]),
  progress: z.number().int().min(0).max(100),
  attempt_count: z.number().int().nonnegative(),
  error_message: z.string().nullable(),
});

export class SupabasePdfProcessingRepository implements PdfProcessingRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async getDocument(documentId: string): Promise<PersistedDocument | null> {
    const { data, error } = await this.supabase
      .from("documents")
      .select("id, filename, storage_path, mime_type, file_size, page_count, text_character_count, text_page_count")
      .eq("id", documentId)
      .maybeSingle();
    if (error) throw new Error(`文書を取得できませんでした: ${error.message}`);
    if (!data) return null;
    const parsed = documentRowSchema.safeParse(data as unknown);
    if (!parsed.success) throw new Error("文書データの形式が不正です");
    return {
      id: parsed.data.id,
      filename: parsed.data.filename,
      storagePath: parsed.data.storage_path,
      mimeType: parsed.data.mime_type,
      fileSize: parsed.data.file_size,
      pageCount: parsed.data.page_count,
      textCharacterCount: parsed.data.text_character_count,
      textPageCount: parsed.data.text_page_count,
    };
  }

  async getExtractionJob(documentId: string): Promise<ProcessingJobSnapshot | null> {
    const { data, error } = await this.supabase
      .from("processing_jobs")
      .select("id, document_id, status, current_step, progress, attempt_count, error_message")
      .eq("document_id", documentId)
      .eq("job_type", "extract_text")
      .maybeSingle();
    if (error) throw new Error(`処理ジョブを取得できませんでした: ${error.message}`);
    if (!data) return null;
    const parsed = jobRowSchema.safeParse(data as unknown);
    if (!parsed.success) throw new Error("処理ジョブの形式が不正です");
    return mapJob(parsed.data);
  }

  async startJob(jobId: string, step: PdfProcessingStep): Promise<void> {
    const { error } = await this.supabase.rpc("start_pdf_processing_job", {
      p_job_id: jobId,
      p_step: step,
    });
    if (error) throw new Error(`処理ジョブを開始できませんでした: ${error.message}`);
  }

  async updateJob(
    jobId: string,
    update: {
      status: "processing" | "completed" | "failed" | "needs_review";
      currentStep: PdfProcessingStep;
      progress: number;
      errorMessage?: string | null;
    },
  ): Promise<void> {
    const completed = update.status === "completed" || update.status === "failed" || update.status === "needs_review";
    const { error } = await this.supabase
      .from("processing_jobs")
      .update({
        status: update.status,
        current_step: update.currentStep,
        progress: update.progress,
        error_message: update.errorMessage ?? null,
        completed_at: completed ? new Date().toISOString() : null,
      })
      .eq("id", jobId);
    if (error) throw new Error(`処理ジョブを更新できませんでした: ${error.message}`);
  }

  async updateDocumentSummary(
    documentId: string,
    summary: DocumentExtractionSummary,
  ): Promise<void> {
    const { error } = await this.supabase
      .from("documents")
      .update({
        page_count: summary.pageCount,
        text_character_count: summary.textCharacterCount,
        text_page_count: summary.textPageCount,
        extraction_status: "processing",
        processing_error: null,
      })
      .eq("id", documentId);
    if (error) throw new Error(`抽出結果を保存できませんでした: ${error.message}`);
  }

  async replacePageChunks(
    documentId: string,
    chunks: readonly PageChunkInsert[],
  ): Promise<void> {
    const { error: deleteError } = await this.supabase
      .from("document_chunks")
      .delete()
      .eq("document_id", documentId);
    if (deleteError) throw new Error(`既存ページを整理できませんでした: ${deleteError.message}`);

    for (let index = 0; index < chunks.length; index += CHUNK_BATCH_SIZE) {
      const batch = chunks.slice(index, index + CHUNK_BATCH_SIZE);
      const { error } = await this.supabase.from("document_chunks").insert(batch);
      if (error) throw new Error(`ページ${index + 1}以降を保存できませんでした: ${error.message}`);
    }
  }

  async countPageChunks(documentId: string): Promise<number> {
    const { count, error } = await this.supabase
      .from("document_chunks")
      .select("id", { count: "exact", head: true })
      .eq("document_id", documentId);
    if (error) throw new Error(`保存ページ数を確認できませんでした: ${error.message}`);
    return count ?? 0;
  }

  async completeDocument(documentId: string): Promise<void> {
    const { error } = await this.supabase
      .from("documents")
      .update({
        extraction_status: "completed",
        ocr_status: "not_required",
        processing_error: null,
      })
      .eq("id", documentId);
    if (error) throw new Error(`文書を完了状態にできませんでした: ${error.message}`);
  }

  async markOcrRequired(documentId: string): Promise<void> {
    const { error } = await this.supabase
      .from("documents")
      .update({
        extraction_status: "needs_review",
        ocr_status: "required",
        processing_error: "OCRが必要です",
      })
      .eq("id", documentId);
    if (error) throw new Error(`OCR必要状態を保存できませんでした: ${error.message}`);
  }

  async failDocument(documentId: string, errorMessage: string): Promise<void> {
    const { error } = await this.supabase
      .from("documents")
      .update({ extraction_status: "failed", processing_error: errorMessage })
      .eq("id", documentId);
    if (error) throw new Error(`文書の失敗状態を保存できませんでした: ${error.message}`);
  }
}

export class SupabasePdfObjectStorage implements PdfObjectStorage {
  constructor(private readonly supabase: SupabaseClient) {}

  async download(path: string): Promise<Uint8Array> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const { data, error } = await this.supabase.storage
        .from(PDF_BUCKET)
        .download(path, {}, { cache: "no-store", signal: controller.signal });
      if (error) throw new Error(`PDFを取得できませんでした: ${error.message}`);
      const bytes = new Uint8Array(await data.arrayBuffer());
      if (bytes.byteLength > MAX_PDF_BYTES) {
        throw new Error("PDFは1ファイル25MB以下にしてください");
      }
      return bytes;
    } finally {
      clearTimeout(timeout);
    }
  }
}

export async function deletePdfDocumentWithSupabase(
  supabase: SupabaseClient,
  documentId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("documents")
    .select("storage_path")
    .eq("id", documentId)
    .maybeSingle();
  if (error) throw new Error(`削除対象を取得できませんでした: ${error.message}`);
  const parsed = z.object({ storage_path: z.string().min(1) }).safeParse(data as unknown);
  if (!parsed.success) throw new Error("削除対象のPDFが見つかりません");

  const { error: storageError } = await supabase.storage
    .from(PDF_BUCKET)
    .remove([parsed.data.storage_path]);
  if (storageError) throw new Error(`StorageからPDFを削除できませんでした: ${storageError.message}`);

  const { error: databaseError } = await supabase
    .from("documents")
    .delete()
    .eq("id", documentId);
  if (databaseError) {
    throw new Error(`PDF本体は削除されましたが、文書情報を削除できませんでした: ${databaseError.message}`);
  }
}

function mapJob(row: z.infer<typeof jobRowSchema>): ProcessingJobSnapshot {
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
