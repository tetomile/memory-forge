import type { ExtractedPdfPage, OcrReason } from "@/features/pdf/types";

const MIN_PAGE_CHARACTERS = 20;
const MIN_TEXT_PAGE_RATIO = 0.6;
const MIN_AVERAGE_CHARACTERS = 30;

export type OcrAssessment = {
  required: boolean;
  reason: OcrReason;
  textPageCount: number;
  totalCharacterCount: number;
};

export function assessOcrRequirement(
  pages: readonly ExtractedPdfPage[],
): OcrAssessment {
  const totalCharacterCount = pages.reduce(
    (sum, page) => sum + page.characterCount,
    0,
  );
  const textPageCount = pages.filter(
    (page) => page.characterCount >= MIN_PAGE_CHARACTERS,
  ).length;

  if (totalCharacterCount === 0) {
    return { required: true, reason: "no_text", textPageCount, totalCharacterCount };
  }

  const pageCount = pages.length;
  const textPageRatio = pageCount === 0 ? 0 : textPageCount / pageCount;
  if (pageCount >= 2 && textPageRatio < MIN_TEXT_PAGE_RATIO) {
    return {
      required: true,
      reason: "too_few_text_pages",
      textPageCount,
      totalCharacterCount,
    };
  }

  const averageCharacters = pageCount === 0 ? 0 : totalCharacterCount / pageCount;
  if (averageCharacters < MIN_AVERAGE_CHARACTERS) {
    return {
      required: true,
      reason: "too_little_text",
      textPageCount,
      totalCharacterCount,
    };
  }

  return { required: false, reason: null, textPageCount, totalCharacterCount };
}
