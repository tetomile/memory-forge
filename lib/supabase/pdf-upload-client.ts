"use client";

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CourseUploadInput,
  PdfUploadGateway,
} from "@/features/pdf/upload";
import { courseUploadSchema } from "@/features/pdf/upload";
import type { PdfProcessingResult } from "@/features/pdf/pipeline";
import type { ProcessingJobSnapshot } from "@/features/pdf/types";
import { productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackClientProductEventBestEffort } from "@/lib/product-events/client";

const PDF_BUCKET = "source-pdfs";

const rpcResultSchema = z.array(
  z.object({ document_id: z.uuid(), job_id: z.uuid() }),
).length(1);

const processResultSchema = z.object({
  documentId: z.uuid(),
  status: z.enum(["completed", "needs_review"]),
  pageCount: z.number().int().positive(),
  textCharacterCount: z.number().int().nonnegative(),
  textPageCount: z.number().int().nonnegative(),
  resumedFromFinalization: z.boolean(),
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

export function createPdfUploadGateway(supabase: SupabaseClient): PdfUploadGateway {
  return {
    async createCourse(input) {
      const { error } = await supabase.from("courses").insert({
        id: input.id,
        user_id: input.userId,
        title: input.title,
        subject: input.subject,
        learning_mode: input.learningMode,
        exam_date: input.examDate,
        level: input.level,
        goal: input.goal,
        focus: input.focus,
        desired_question_count: input.desiredQuestionCount,
        status: "active",
      });
      if (error) throw new Error(`教材を作成できませんでした: ${error.message}`);
      trackClientProductEventBestEffort({
        eventName: "course_created",
        eventVersion: 1,
        routeKey: "upload",
        entityIds: { courseId: input.id },
        idempotencyKey: productEventIdempotencyKey("course_created", input.id),
        properties: {},
      });
    },

    async deleteCourse(courseId) {
      const { error } = await supabase.from("courses").delete().eq("id", courseId);
      if (error) throw new Error(`空の教材を削除できませんでした: ${error.message}`);
    },

    async uploadObject(path, bytes, mimeType) {
      const { error } = await supabase.storage.from(PDF_BUCKET).upload(path, bytes, {
        cacheControl: "3600",
        contentType: mimeType,
        upsert: false,
      });
      if (error) throw new Error(`PDFを保存できませんでした: ${error.message}`);
    },

    async removeObject(path) {
      const { error } = await supabase.storage.from(PDF_BUCKET).remove([path]);
      if (error) throw new Error(`Storageの後片付けに失敗しました: ${error.message}`);
    },

    async registerDocument(input) {
      const { data, error } = await supabase.rpc("register_pdf_document", {
        p_document_id: input.documentId,
        p_course_id: input.courseId,
        p_filename: input.filename,
        p_storage_path: input.storagePath,
        p_mime_type: input.mimeType,
        p_file_size: input.fileSize,
      });
      if (error) throw new Error(`文書を登録できませんでした: ${error.message}`);
      const parsed = rpcResultSchema.safeParse(data as unknown);
      if (!parsed.success) throw new Error("文書登録の応答形式が不正です");
    },

    async processDocument(documentId, onSnapshot) {
      return processWithPolling(supabase, documentId, onSnapshot);
    },
  };
}

async function processWithPolling(
  supabase: SupabaseClient,
  documentId: string,
  onSnapshot: (snapshot: ProcessingJobSnapshot) => void,
): Promise<PdfProcessingResult> {
  const timer = window.setInterval(() => {
    void readJobSnapshot(supabase, documentId).then((snapshot) => {
      if (snapshot) onSnapshot(snapshot);
    });
  }, 800);

  try {
    const response = await fetch("/api/pdf/process", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ documentId }),
    });
    const body: unknown = await response.json();
    if (!response.ok) {
      const message = z.object({ error: z.string() }).safeParse(body);
      throw new Error(message.success ? message.data.error : "PDF抽出に失敗しました");
    }
    const parsed = processResultSchema.safeParse(body);
    if (!parsed.success) throw new Error("PDF処理の応答形式が不正です");
    return parsed.data;
  } finally {
    window.clearInterval(timer);
  }
}

async function readJobSnapshot(
  supabase: SupabaseClient,
  documentId: string,
): Promise<ProcessingJobSnapshot | null> {
  const { data, error } = await supabase
    .from("processing_jobs")
    .select("id, document_id, status, current_step, progress, attempt_count, error_message")
    .eq("document_id", documentId)
    .eq("job_type", "extract_text")
    .maybeSingle();
  if (error) {
    console.warn("PDF処理状況の取得に失敗しました", {
      documentId,
      code: error.code,
    });
    return null;
  }
  if (!data) return null;
  const parsed = jobRowSchema.safeParse(data as unknown);
  if (!parsed.success) {
    console.warn("PDF処理状況の形式が不正です", { documentId });
    return null;
  }
  return {
    id: parsed.data.id,
    documentId: parsed.data.document_id,
    status: parsed.data.status,
    currentStep: parsed.data.current_step,
    progress: parsed.data.progress,
    attemptCount: parsed.data.attempt_count,
    errorMessage: parsed.data.error_message,
  };
}

export async function deletePdfDocument(documentId: string): Promise<void> {
  const response = await fetch("/api/pdf/documents", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ documentId }),
  });
  const body: unknown = await response.json();
  if (!response.ok) {
    const parsed = z.object({ error: z.string() }).safeParse(body);
    throw new Error(parsed.success ? parsed.data.error : "PDFを削除できませんでした");
  }
}

export function courseInputFromFormData(formData: FormData): CourseUploadInput {
  const optionalDate = String(formData.get("examDate") || "").trim();
  const questionCount = Number(formData.get("desiredQuestionCount") || 50);
  return courseUploadSchema.parse({
    title: String(formData.get("title") || "").trim(),
    subject: String(formData.get("subject") || "").trim(),
    learningMode: String(formData.get("learningMode") || "general"),
    examDate: optionalDate || null,
    level: String(formData.get("level") || "beginner"),
    goal: String(formData.get("goal") || "").trim(),
    focus: String(formData.get("focus") || "memory"),
    desiredQuestionCount: Number.isInteger(questionCount) ? questionCount : null,
  });
}
