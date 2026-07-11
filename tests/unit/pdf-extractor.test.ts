import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  normalizePdfPageText,
  UnpdfTextExtractor,
} from "@/features/pdf/extractor";
import { toPageChunks } from "@/features/pdf/chunks";

async function createTwoPagePdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page1 = pdf.addPage([600, 800]);
  page1.drawText(
    "Active recall strengthens long term memory through retrieval practice.",
    { x: 50, y: 720, size: 16, font },
  );
  const page2 = pdf.addPage([600, 800]);
  page2.drawText(
    "Spaced repetition schedules each review from the learner memory state.",
    { x: 50, y: 720, size: 16, font },
  );
  return pdf.save();
}

describe("UnpdfTextExtractor", () => {
  it("extracts text as a page-indexed array without losing page numbers", async () => {
    const result = await new UnpdfTextExtractor().extract(await createTwoPagePdf());

    expect(result.totalPages).toBe(2);
    expect(result.pages.map((page) => page.pageNumber)).toEqual([1, 2]);
    expect(result.pages[0]?.normalizedContent).toContain("Active recall");
    expect(result.pages[1]?.normalizedContent).toContain("Spaced repetition");
    expect(result.ocrRequired).toBe(false);
  });

  it("normalizes whitespace without merging page content", () => {
    expect(normalizePdfPageText("Ａ\u00a0 B  \r\n\r\n\r\nC")).toBe("A  B\n\nC");
  });

  it("creates one chunk per source page, including empty pages", () => {
    const chunks = toPageChunks("11111111-1111-4111-8111-111111111111", [
      { pageNumber: 1, rawContent: "Cover", normalizedContent: "Cover", characterCount: 5 },
      { pageNumber: 2, rawContent: "", normalizedContent: "", characterCount: 0 },
      { pageNumber: 3, rawContent: "Body", normalizedContent: "Body", characterCount: 4 },
    ]);
    expect(chunks.map((chunk) => chunk.page_start)).toEqual([1, 2, 3]);
    expect(chunks[1]?.metadata.empty).toBe(true);
  });
});
