import { describe, expect, it } from "vitest";
import { assessOcrRequirement } from "@/features/pdf/ocr";

function page(pageNumber: number, text: string) {
  return {
    pageNumber,
    rawContent: text,
    normalizedContent: text,
    characterCount: text.length,
  };
}

describe("assessOcrRequirement", () => {
  it("marks image-only documents as OCR required", () => {
    expect(assessOcrRequirement([page(1, ""), page(2, "")])).toMatchObject({
      required: true,
      reason: "no_text",
    });
  });

  it("marks mostly textless multi-page documents as OCR required", () => {
    expect(
      assessOcrRequirement([
        page(1, "A sufficiently long extracted page of normal body text."),
        page(2, ""),
        page(3, ""),
      ]),
    ).toMatchObject({ required: true, reason: "too_few_text_pages" });
  });

  it("accepts documents with useful embedded text", () => {
    const text = "A useful embedded text page with enough characters for learning.";
    expect(assessOcrRequirement([page(1, text), page(2, text)])).toMatchObject({
      required: false,
      reason: null,
    });
  });
});
