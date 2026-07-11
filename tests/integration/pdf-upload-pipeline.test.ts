import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { PageChunkInsert } from "@/features/pdf/chunks";
import { UnpdfTextExtractor, type PdfTextExtractor } from "@/features/pdf/extractor";
import {
  processPdfDocument,
  type DocumentExtractionSummary,
  type PdfProcessingRepository,
} from "@/features/pdf/pipeline";
import type {
  PdfProcessingStep,
  PersistedDocument,
  ProcessingJobSnapshot,
} from "@/features/pdf/types";
import {
  uploadPdfBatch,
  type CourseUploadInput,
  type PdfUploadGateway,
} from "@/features/pdf/upload";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const COURSE_ID = "22222222-2222-4222-8222-222222222222";
const DOCUMENT_ID = "33333333-3333-4333-8333-333333333333";
const JOB_ID = "44444444-4444-4444-8444-444444444444";

const course: CourseUploadInput = {
  title: "Memory Science",
  subject: "Psychology",
  learningMode: "general",
  examDate: null,
  level: "beginner",
  goal: "Remember the core principles",
  focus: "memory",
  desiredQuestionCount: 20,
};

async function createPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const text of [
    "Active recall strengthens durable memory by practicing retrieval repeatedly.",
    "Spaced repetition changes review timing according to the learner state.",
  ]) {
    const page = pdf.addPage([600, 800]);
    page.drawText(text, { x: 50, y: 720, size: 16, font });
  }
  return pdf.save();
}

class MemoryGateway implements PdfUploadGateway, PdfProcessingRepository {
  readonly objects = new Map<string, Uint8Array>();
  readonly chunks: PageChunkInsert[] = [];
  document: PersistedDocument | null = null;
  job: ProcessingJobSnapshot | null = null;
  courseCreated = false;
  documentStatus: "pending" | "processing" | "completed" | "failed" | "needs_review" = "pending";
  ocrRequired = false;
  failFinalizationOnce = false;

  constructor(readonly extractor: PdfTextExtractor = new UnpdfTextExtractor()) {}

  async createCourse(): Promise<void> { this.courseCreated = true; }
  async deleteCourse(): Promise<void> { this.courseCreated = false; }
  async uploadObject(path: string, bytes: Uint8Array): Promise<void> { this.objects.set(path, bytes); }
  async removeObject(path: string): Promise<void> { this.objects.delete(path); }

  async registerDocument(input: {
    documentId: string;
    courseId: string;
    filename: string;
    storagePath: string;
    mimeType: string;
    fileSize: number;
  }): Promise<void> {
    this.document = {
      id: input.documentId,
      filename: input.filename,
      storagePath: input.storagePath,
      mimeType: input.mimeType,
      fileSize: input.fileSize,
      pageCount: null,
      textCharacterCount: 0,
      textPageCount: 0,
    };
    this.job = {
      id: JOB_ID,
      documentId: input.documentId,
      status: "pending",
      currentStep: "queued",
      progress: 0,
      attemptCount: 0,
      errorMessage: null,
    };
  }

  async processDocument(documentId: string, onSnapshot: (snapshot: ProcessingJobSnapshot) => void) {
    const result = await processPdfDocument({
      documentId,
      repository: this,
      storage: {
        download: async (path) => {
          const bytes = this.objects.get(path);
          if (!bytes) throw new Error("Object missing");
          return bytes;
        },
      },
      extractor: this.extractor,
    });
    if (this.job) onSnapshot(this.job);
    return result;
  }

  async getDocument(): Promise<PersistedDocument | null> { return this.document; }
  async getExtractionJob(): Promise<ProcessingJobSnapshot | null> { return this.job; }

  async startJob(_jobId: string, step: PdfProcessingStep): Promise<void> {
    if (!this.job) throw new Error("Job missing");
    this.job = { ...this.job, status: "processing", currentStep: step, progress: 5, attemptCount: this.job.attemptCount + 1, errorMessage: null };
  }

  async updateJob(_jobId: string, update: {
    status: "processing" | "completed" | "failed" | "needs_review";
    currentStep: PdfProcessingStep;
    progress: number;
    errorMessage?: string | null;
  }): Promise<void> {
    if (!this.job) throw new Error("Job missing");
    this.job = { ...this.job, ...update, errorMessage: update.errorMessage ?? null };
  }

  async updateDocumentSummary(_id: string, summary: DocumentExtractionSummary): Promise<void> {
    if (!this.document) throw new Error("Document missing");
    this.document = {
      ...this.document,
      pageCount: summary.pageCount,
      textCharacterCount: summary.textCharacterCount,
      textPageCount: summary.textPageCount,
    };
    this.documentStatus = "processing";
  }

  async replacePageChunks(_id: string, chunks: readonly PageChunkInsert[]): Promise<void> {
    this.chunks.splice(0, this.chunks.length, ...chunks);
  }
  async countPageChunks(): Promise<number> { return this.chunks.length; }
  async completeDocument(): Promise<void> {
    if (this.failFinalizationOnce) {
      this.failFinalizationOnce = false;
      throw new Error("Temporary finalize failure");
    }
    this.documentStatus = "completed";
  }
  async markOcrRequired(): Promise<void> { this.ocrRequired = true; this.documentStatus = "needs_review"; }
  async failDocument(): Promise<void> { this.documentStatus = "failed"; }
}

function idFactory() {
  const ids = [COURSE_ID, DOCUMENT_ID];
  return () => ids.shift() ?? crypto.randomUUID();
}

describe("PDF upload pipeline", () => {
  it("connects upload, private path, document/job registration, extraction, and page chunks", async () => {
    const bytes = await createPdf();
    const gateway = new MemoryGateway();
    const output = await uploadPdfBatch({
      userId: USER_ID,
      course,
      files: [{
        key: "memory.pdf-1",
        name: "memory.pdf",
        type: "application/pdf",
        size: bytes.byteLength,
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
      }],
      gateway,
      idFactory: idFactory(),
    });

    expect(output.courseId).toBe(COURSE_ID);
    expect(output.results[0]).toMatchObject({ documentId: DOCUMENT_ID, status: "completed" });
    expect(output.results[0]?.storagePath).toBe(
      `${USER_ID}/${COURSE_ID}/${DOCUMENT_ID}/memory.pdf`,
    );
    expect(gateway.job).toMatchObject({ status: "completed", progress: 100, attemptCount: 1 });
    expect(gateway.documentStatus).toBe("completed");
    expect(gateway.chunks.map((chunk) => chunk.page_start)).toEqual([1, 2]);
    expect(gateway.chunks[0]?.normalized_content).toContain("Active recall");
  });

  it("resumes finalization without extracting the PDF again", async () => {
    const bytes = await createPdf();
    let extractions = 0;
    const realExtractor = new UnpdfTextExtractor();
    const extractor: PdfTextExtractor = {
      extract: async (input) => {
        extractions += 1;
        return realExtractor.extract(input);
      },
    };
    const gateway = new MemoryGateway(extractor);
    gateway.objects.set(`${USER_ID}/${COURSE_ID}/${DOCUMENT_ID}/memory.pdf`, bytes);
    await gateway.registerDocument({
      documentId: DOCUMENT_ID,
      courseId: COURSE_ID,
      filename: "memory.pdf",
      storagePath: `${USER_ID}/${COURSE_ID}/${DOCUMENT_ID}/memory.pdf`,
      mimeType: "application/pdf",
      fileSize: bytes.byteLength,
    });
    gateway.failFinalizationOnce = true;

    await expect(gateway.processDocument(DOCUMENT_ID, () => undefined)).rejects.toThrow("Temporary finalize failure");
    expect(gateway.job?.currentStep).toBe("finalizing_document");
    expect(extractions).toBe(1);

    const retried = await gateway.processDocument(DOCUMENT_ID, () => undefined);
    expect(retried.resumedFromFinalization).toBe(true);
    expect(extractions).toBe(1);
    expect(gateway.job?.attemptCount).toBe(2);
  });

  it("marks image-only PDFs for OCR and does not publish partial chunks", async () => {
    const gateway = new MemoryGateway({
      extract: async () => ({
        totalPages: 2,
        pages: [
          { pageNumber: 1, rawContent: "", normalizedContent: "", characterCount: 0 },
          { pageNumber: 2, rawContent: "", normalizedContent: "", characterCount: 0 },
        ],
        totalCharacterCount: 0,
        textPageCount: 0,
        ocrRequired: true,
        ocrReason: "no_text",
      }),
    });
    const bytes = new TextEncoder().encode("%PDF-placeholder");
    gateway.objects.set(`${USER_ID}/${COURSE_ID}/${DOCUMENT_ID}/scan.pdf`, bytes);
    await gateway.registerDocument({
      documentId: DOCUMENT_ID,
      courseId: COURSE_ID,
      filename: "scan.pdf",
      storagePath: `${USER_ID}/${COURSE_ID}/${DOCUMENT_ID}/scan.pdf`,
      mimeType: "application/pdf",
      fileSize: bytes.byteLength,
    });

    const result = await gateway.processDocument(DOCUMENT_ID, () => undefined);
    expect(result.status).toBe("needs_review");
    expect(gateway.ocrRequired).toBe(true);
    expect(gateway.chunks).toHaveLength(0);
    expect(gateway.job).toMatchObject({ status: "needs_review", progress: 100 });
  });
});
