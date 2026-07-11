import { toPageChunks, type PageChunkInsert } from "@/features/pdf/chunks";
import type { PdfTextExtractor } from "@/features/pdf/extractor";
import type {
  PdfProcessingStep,
  PersistedDocument,
  ProcessingJobSnapshot,
} from "@/features/pdf/types";
import {
  PDF_HEADER_BYTES,
  validatePdfFile,
} from "@/features/pdf/validation";

export type DocumentExtractionSummary = {
  pageCount: number;
  textCharacterCount: number;
  textPageCount: number;
};

export interface PdfProcessingRepository {
  getDocument(documentId: string): Promise<PersistedDocument | null>;
  getExtractionJob(documentId: string): Promise<ProcessingJobSnapshot | null>;
  startJob(jobId: string, step: PdfProcessingStep): Promise<void>;
  updateJob(
    jobId: string,
    update: {
      status: "processing" | "completed" | "failed" | "needs_review";
      currentStep: PdfProcessingStep;
      progress: number;
      errorMessage?: string | null;
    },
  ): Promise<void>;
  updateDocumentSummary(
    documentId: string,
    summary: DocumentExtractionSummary,
  ): Promise<void>;
  replacePageChunks(
    documentId: string,
    chunks: readonly PageChunkInsert[],
  ): Promise<void>;
  countPageChunks(documentId: string): Promise<number>;
  completeDocument(documentId: string): Promise<void>;
  markOcrRequired(documentId: string): Promise<void>;
  failDocument(documentId: string, errorMessage: string): Promise<void>;
}

export interface PdfObjectStorage {
  download(path: string): Promise<Uint8Array>;
}

export type PdfProcessingResult = {
  documentId: string;
  status: "completed" | "needs_review";
  pageCount: number;
  textCharacterCount: number;
  textPageCount: number;
  resumedFromFinalization: boolean;
};

export class PdfPipelineError extends Error {
  constructor(
    message: string,
    readonly step: PdfProcessingStep,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "PdfPipelineError";
  }
}

function userSafeError(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.slice(0, 500);
  return "PDF処理中に予期しないエラーが発生しました";
}

export async function processPdfDocument(input: {
  documentId: string;
  repository: PdfProcessingRepository;
  storage: PdfObjectStorage;
  extractor: PdfTextExtractor;
}): Promise<PdfProcessingResult> {
  const document = await input.repository.getDocument(input.documentId);
  const job = await input.repository.getExtractionJob(input.documentId);
  if (!document || !job) {
    throw new PdfPipelineError(
      "PDFまたは処理ジョブが見つかりません",
      "queued",
    );
  }

  let step: PdfProcessingStep = "validating_file";
  try {
    await input.repository.startJob(job.id, step);

    if (job.currentStep === "finalizing_document" && document.pageCount) {
      const chunkCount = await input.repository.countPageChunks(document.id);
      if (chunkCount === document.pageCount) {
        await input.repository.completeDocument(document.id);
        await input.repository.updateJob(job.id, {
          status: "completed",
          currentStep: "finalizing_document",
          progress: 100,
          errorMessage: null,
        });
        return {
          documentId: document.id,
          status: "completed",
          pageCount: document.pageCount,
          textCharacterCount: document.textCharacterCount,
          textPageCount: document.textPageCount,
          resumedFromFinalization: true,
        };
      }
    }

    const bytes = await input.storage.download(document.storagePath);
    const validation = validatePdfFile(
      {
        name: document.filename,
        type: document.mimeType,
        size: bytes.byteLength,
      },
      bytes.slice(0, PDF_HEADER_BYTES),
    );
    if (!validation.ok) {
      throw new PdfPipelineError(validation.errors.join("、"), step);
    }

    step = "extracting_pages";
    await input.repository.updateJob(job.id, {
      status: "processing",
      currentStep: step,
      progress: 30,
      errorMessage: null,
    });
    const extraction = await input.extractor.extract(bytes);

    await input.repository.updateDocumentSummary(document.id, {
      pageCount: extraction.totalPages,
      textCharacterCount: extraction.totalCharacterCount,
      textPageCount: extraction.textPageCount,
    });

    step = "checking_ocr";
    await input.repository.updateJob(job.id, {
      status: "processing",
      currentStep: step,
      progress: 55,
      errorMessage: null,
    });

    if (extraction.ocrRequired) {
      await input.repository.replacePageChunks(document.id, []);
      await input.repository.markOcrRequired(document.id);
      await input.repository.updateJob(job.id, {
        status: "needs_review",
        currentStep: step,
        progress: 100,
        errorMessage: ocrMessage(extraction.ocrReason),
      });
      return {
        documentId: document.id,
        status: "needs_review",
        pageCount: extraction.totalPages,
        textCharacterCount: extraction.totalCharacterCount,
        textPageCount: extraction.textPageCount,
        resumedFromFinalization: false,
      };
    }

    step = "persisting_chunks";
    await input.repository.updateJob(job.id, {
      status: "processing",
      currentStep: step,
      progress: 70,
      errorMessage: null,
    });
    await input.repository.replacePageChunks(
      document.id,
      toPageChunks(document.id, extraction.pages),
    );

    step = "finalizing_document";
    await input.repository.updateJob(job.id, {
      status: "processing",
      currentStep: step,
      progress: 95,
      errorMessage: null,
    });
    await input.repository.completeDocument(document.id);
    await input.repository.updateJob(job.id, {
      status: "completed",
      currentStep: step,
      progress: 100,
      errorMessage: null,
    });

    return {
      documentId: document.id,
      status: "completed",
      pageCount: extraction.totalPages,
      textCharacterCount: extraction.totalCharacterCount,
      textPageCount: extraction.textPageCount,
      resumedFromFinalization: false,
    };
  } catch (error: unknown) {
    const message = userSafeError(error);
    try {
      await input.repository.failDocument(document.id, message);
      await input.repository.updateJob(job.id, {
        status: "failed",
        currentStep: step,
        progress: 0,
        errorMessage: message,
      });
    } catch (stateError: unknown) {
      throw new PdfPipelineError(
        "PDF処理の失敗状態を保存できませんでした",
        step,
        { cause: new AggregateError([error, stateError]) },
      );
    }
    throw new PdfPipelineError(message, step, { cause: error });
  }
}

export function ocrMessage(reason: string | null): string {
  switch (reason) {
    case "no_text":
      return "埋め込みテキストが見つかりません。OCRが必要です";
    case "too_few_text_pages":
      return "テキストを取得できるページが少ないため、OCRが必要です";
    case "too_little_text":
      return "抽出テキスト量が少ないため、OCRが必要です";
    default:
      return "OCRが必要なPDFです";
  }
}
