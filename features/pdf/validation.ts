import { z } from "zod";

export const MAX_PDF_BYTES = 25 * 1024 * 1024;
export const PDF_MIME_TYPE = "application/pdf";
export const PDF_HEADER_BYTES = 5;
export const MAX_PDF_PAGES = 1_000;

const pdfMetadataSchema = z.object({
  name: z
    .string()
    .min(1, "ファイル名がありません")
    .refine((name) => name.toLocaleLowerCase().endsWith(".pdf"), {
      message: "拡張子が.pdfのファイルを選択してください",
    }),
  type: z.literal(PDF_MIME_TYPE, {
    error: "MIME typeがapplication/pdfではありません",
  }),
  size: z
    .number()
    .int()
    .positive("空のファイルはアップロードできません")
    .max(MAX_PDF_BYTES, "PDFは1ファイル25MB以下にしてください"),
});

export type PdfMetadata = z.infer<typeof pdfMetadataSchema>;

export type PdfValidationResult =
  | { ok: true; value: PdfMetadata }
  | { ok: false; errors: string[] };

export function validatePdfMetadata(input: unknown): PdfValidationResult {
  const result = pdfMetadataSchema.safeParse(input);
  if (!result.success) {
    return {
      ok: false,
      errors: result.error.issues.map((issue) => issue.message),
    };
  }
  return { ok: true, value: result.data };
}

export function hasPdfHeader(bytes: Uint8Array): boolean {
  const signature = [0x25, 0x50, 0x44, 0x46, 0x2d];
  return signature.every((byte, index) => bytes[index] === byte);
}

export function validatePdfFile(
  metadata: unknown,
  header: Uint8Array,
): PdfValidationResult {
  const metadataResult = validatePdfMetadata(metadata);
  if (!metadataResult.ok) return metadataResult;
  if (!hasPdfHeader(header)) {
    return {
      ok: false,
      errors: ["PDFヘッダー（%PDF-）を確認できませんでした"],
    };
  }
  return metadataResult;
}

export function safePdfFilename(filename: string): string {
  const stem = filename.replace(/\.pdf$/i, "");
  const normalized = stem
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, 100);
  return `${normalized || "document"}.pdf`;
}
