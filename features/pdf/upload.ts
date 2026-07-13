import type {
  PdfProcessingResult,
} from "@/features/pdf/pipeline";
import type { ProcessingJobSnapshot } from "@/features/pdf/types";
import {
  PDF_HEADER_BYTES,
  safePdfFilename,
  validatePdfFile,
} from "@/features/pdf/validation";
import { productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackClientProductEventBestEffort } from "@/lib/product-events/client";

export const courseUploadSchema = z.object({
  title: z.string().trim().min(1, "教材名を入力してください").max(200),
  subject: z.string().trim().max(120),
  learningMode: z.enum(["general", "medicine", "language", "law", "history", "science", "custom"]),
  examDate: z.iso.date().nullable(),
  level: z.enum(["beginner", "intermediate", "advanced"]),
  goal: z.string().trim().max(2_000),
  focus: z.enum(["memory", "understanding", "practice"]),
  desiredQuestionCount: z.number().int().min(1).max(5_000).nullable(),
});

export type CourseUploadInput = z.infer<typeof courseUploadSchema>;

export type PdfUploadFile = {
  key: string;
  name: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
};

export type PdfUploadEvent = {
  fileKey: string;
  documentId: string | null;
  status:
    | "validating"
    | "uploading"
    | "registering"
    | "processing"
    | "completed"
    | "needs_review"
    | "failed";
  progress: number;
  message: string;
};

export type UploadedPdfResult = {
  fileKey: string;
  documentId: string | null;
  storagePath: string | null;
  status: "completed" | "needs_review" | "failed";
  message: string;
  processing: PdfProcessingResult | null;
};

export interface PdfUploadGateway {
  createCourse(input: CourseUploadInput & { id: string; userId: string }): Promise<void>;
  deleteCourse(courseId: string): Promise<void>;
  uploadObject(path: string, bytes: Uint8Array, mimeType: string): Promise<void>;
  removeObject(path: string): Promise<void>;
  registerDocument(input: {
    documentId: string;
    courseId: string;
    filename: string;
    storagePath: string;
    mimeType: string;
    fileSize: number;
  }): Promise<void>;
  processDocument(
    documentId: string,
    onSnapshot: (snapshot: ProcessingJobSnapshot) => void,
  ): Promise<PdfProcessingResult>;
}

export async function uploadPdfBatch(input: {
  userId: string;
  course: CourseUploadInput;
  files: readonly PdfUploadFile[];
  gateway: PdfUploadGateway;
  onEvent?: (event: PdfUploadEvent) => void;
  idFactory?: () => string;
}): Promise<{ courseId: string | null; results: UploadedPdfResult[] }> {
  const makeId = input.idFactory ?? (() => crypto.randomUUID());
  const courseId = makeId();
  const results: UploadedPdfResult[] = [];
  let registeredCount = 0;

  await input.gateway.createCourse({
    ...input.course,
    id: courseId,
    userId: input.userId,
  });

  for (const file of input.files) {
    let storagePath: string | null = null;
    let documentId: string | null = null;
    let registered = false;
    try {
      emit(input.onEvent, file.key, null, "validating", 5, "PDFを検証しています");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const validation = validatePdfFile(
        { name: file.name, type: file.type, size: file.size },
        bytes.slice(0, PDF_HEADER_BYTES),
      );
      if (!validation.ok) throw new Error(validation.errors.join("、"));

      documentId = makeId();
      storagePath = `${input.userId}/${courseId}/${documentId}/${safePdfFilename(file.name)}`;
      trackClientProductEventBestEffort({
        eventName: "document_upload_started",
        eventVersion: 1,
        routeKey: "upload",
        entityIds: { courseId },
        idempotencyKey: productEventIdempotencyKey("document_upload_started", documentId),
        properties: { count: 1 },
      });
      emit(input.onEvent, file.key, documentId, "uploading", 20, "非公開Storageへ保存しています");
      await input.gateway.uploadObject(storagePath, bytes, file.type);

      emit(input.onEvent, file.key, documentId, "registering", 35, "文書と処理ジョブを登録しています");
      try {
        await input.gateway.registerDocument({
          documentId,
          courseId,
          filename: file.name,
          storagePath,
          mimeType: file.type,
          fileSize: file.size,
        });
      } catch (error: unknown) {
        await input.gateway.removeObject(storagePath);
        throw error;
      }
      registered = true;
      registeredCount += 1;
      trackClientProductEventBestEffort({
        eventName: "document_upload_completed",
        eventVersion: 1,
        routeKey: "upload",
        entityIds: { courseId, documentId },
        idempotencyKey: productEventIdempotencyKey("document_upload_completed", documentId),
        properties: { count: 1 },
      });

      emit(input.onEvent, file.key, documentId, "processing", 40, "ページ単位でテキストを抽出しています");
      const processing = await input.gateway.processDocument(documentId, (snapshot) => {
        emit(
          input.onEvent,
          file.key,
          documentId,
          snapshot.status === "needs_review" ? "needs_review" : "processing",
          Math.max(40, snapshot.progress),
          snapshot.errorMessage || stepLabel(snapshot.currentStep),
        );
      });
      const needsReview = processing.status === "needs_review";
      const message = needsReview
        ? "OCRが必要です。テキスト抽出は公開されません"
        : `${processing.pageCount}ページの抽出が完了しました`;
      emit(
        input.onEvent,
        file.key,
        documentId,
        needsReview ? "needs_review" : "completed",
        100,
        message,
      );
      results.push({
        fileKey: file.key,
        documentId,
        storagePath,
        status: needsReview ? "needs_review" : "completed",
        message,
        processing,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "PDF処理に失敗しました";
      const retryableDocumentId = registered ? documentId : null;
      const retryableStoragePath = registered ? storagePath : null;
      emit(input.onEvent, file.key, retryableDocumentId, "failed", 0, message);
      results.push({
        fileKey: file.key,
        documentId: retryableDocumentId,
        storagePath: retryableStoragePath,
        status: "failed",
        message,
        processing: null,
      });
    }
  }

  if (registeredCount === 0) {
    await input.gateway.deleteCourse(courseId);
    return { courseId: null, results };
  }
  return { courseId, results };
}

function emit(
  listener: ((event: PdfUploadEvent) => void) | undefined,
  fileKey: string,
  documentId: string | null,
  status: PdfUploadEvent["status"],
  progress: number,
  message: string,
) {
  listener?.({ fileKey, documentId, status, progress, message });
}

function stepLabel(step: ProcessingJobSnapshot["currentStep"]): string {
  const labels: Record<ProcessingJobSnapshot["currentStep"], string> = {
    queued: "処理待ちです",
    validating_file: "サーバーでPDFを再検証しています",
    extracting_pages: "ページごとのテキストを抽出しています",
    checking_ocr: "OCRの必要性を判定しています",
    persisting_chunks: "ページ番号付きテキストを保存しています",
    finalizing_document: "文書の状態を確定しています",
  };
  return labels[step];
}
import { z } from "zod";
