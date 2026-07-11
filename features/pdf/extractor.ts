import { extractText, getDocumentProxy } from "unpdf";
import { MAX_PDF_PAGES } from "@/features/pdf/validation";
import { assessOcrRequirement } from "@/features/pdf/ocr";
import type {
  ExtractedPdfPage,
  PdfExtractionResult,
} from "@/features/pdf/types";

export interface PdfTextExtractor {
  extract(bytes: Uint8Array): Promise<PdfExtractionResult>;
}

export class PdfExtractionError extends Error {
  constructor(
    message: string,
    readonly code:
      | "encrypted"
      | "invalid_pdf"
      | "page_limit_exceeded"
      | "parse_failed",
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "PdfExtractionError";
  }
}

export function normalizePdfPageText(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[\t ]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export class UnpdfTextExtractor implements PdfTextExtractor {
  async extract(bytes: Uint8Array): Promise<PdfExtractionResult> {
    let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
    try {
      pdf = await getDocumentProxy(bytes, {
        isEvalSupported: false,
        stopAtErrors: true,
      });

      if (pdf.numPages < 1) {
        throw new PdfExtractionError(
          "PDFにページがありません",
          "invalid_pdf",
        );
      }
      if (pdf.numPages > MAX_PDF_PAGES) {
        throw new PdfExtractionError(
          `PDFは${MAX_PDF_PAGES}ページ以下にしてください`,
          "page_limit_exceeded",
        );
      }

      const extracted = await extractText(pdf, { mergePages: false });
      const pages: ExtractedPdfPage[] = extracted.text.map(
        (rawContent, index) => {
          const normalizedContent = normalizePdfPageText(rawContent);
          return {
            pageNumber: index + 1,
            rawContent,
            normalizedContent,
            characterCount: normalizedContent.length,
          };
        },
      );
      const ocr = assessOcrRequirement(pages);

      return {
        totalPages: extracted.totalPages,
        pages,
        totalCharacterCount: ocr.totalCharacterCount,
        textPageCount: ocr.textPageCount,
        ocrRequired: ocr.required,
        ocrReason: ocr.reason,
      };
    } catch (error: unknown) {
      if (error instanceof PdfExtractionError) throw error;
      const message = error instanceof Error ? error.message : "Unknown PDF error";
      const encrypted = /password|encrypted/i.test(message);
      throw new PdfExtractionError(
        encrypted
          ? "パスワードで保護されたPDFは解析できません"
          : "PDFを解析できませんでした。破損または未対応形式の可能性があります",
        encrypted ? "encrypted" : "parse_failed",
        { cause: error },
      );
    } finally {
      if (pdf) await pdf.destroy();
    }
  }
}
