export type PdfProcessingStep =
  | "queued"
  | "validating_file"
  | "extracting_pages"
  | "checking_ocr"
  | "persisting_chunks"
  | "finalizing_document";

export type PdfPipelineStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed"
  | "needs_review";

export type OcrReason =
  | "no_text"
  | "too_few_text_pages"
  | "too_little_text"
  | null;

export type ExtractedPdfPage = {
  pageNumber: number;
  rawContent: string;
  normalizedContent: string;
  characterCount: number;
};

export type PdfExtractionResult = {
  totalPages: number;
  pages: ExtractedPdfPage[];
  totalCharacterCount: number;
  textPageCount: number;
  ocrRequired: boolean;
  ocrReason: OcrReason;
};

export type PersistedDocument = {
  id: string;
  filename: string;
  storagePath: string;
  mimeType: string;
  fileSize: number;
  pageCount: number | null;
  textCharacterCount: number;
  textPageCount: number;
};

export type ProcessingJobSnapshot = {
  id: string;
  documentId: string;
  status: PdfPipelineStatus;
  currentStep: PdfProcessingStep;
  progress: number;
  attemptCount: number;
  errorMessage: string | null;
};
