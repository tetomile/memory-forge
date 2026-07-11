import type { ExtractedPdfPage } from "@/features/pdf/types";

export type PageChunkInsert = {
  document_id: string;
  page_start: number;
  page_end: number;
  heading_path: string[];
  raw_content: string;
  normalized_content: string;
  metadata: {
    kind: "page";
    pageNumber: number;
    characterCount: number;
    empty: boolean;
  };
};

export function toPageChunks(
  documentId: string,
  pages: readonly ExtractedPdfPage[],
): PageChunkInsert[] {
  return pages.map((page) => ({
    document_id: documentId,
    page_start: page.pageNumber,
    page_end: page.pageNumber,
    heading_path: [],
    raw_content: page.rawContent,
    normalized_content: page.normalizedContent,
    metadata: {
      kind: "page",
      pageNumber: page.pageNumber,
      characterCount: page.characterCount,
      empty: page.characterCount === 0,
    },
  }));
}
