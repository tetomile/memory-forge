import { describe, expect, it } from "vitest";
import {
  hasPdfHeader,
  MAX_PDF_BYTES,
  safePdfFilename,
  validatePdfMetadata,
} from "@/features/pdf/validation";

describe("PDF validation", () => {
  it("accepts PDF metadata within the limit", () => {
    expect(
      validatePdfMetadata({
        name: "講義資料.pdf",
        type: "application/pdf",
        size: 1024,
      }).ok,
    ).toBe(true);
  });

  it("rejects empty and oversized files", () => {
    expect(
      validatePdfMetadata({ name: "empty.pdf", type: "application/pdf", size: 0 })
        .ok,
    ).toBe(false);
    expect(
      validatePdfMetadata({
        name: "large.pdf",
        type: "application/pdf",
        size: MAX_PDF_BYTES + 1,
      }).ok,
    ).toBe(false);
  });

  it("checks the binary PDF signature", () => {
    expect(hasPdfHeader(new TextEncoder().encode("%PDF-1.7"))).toBe(true);
    expect(hasPdfHeader(new TextEncoder().encode("<html"))).toBe(false);
  });

  it("normalizes unsafe filenames", () => {
    expect(safePdfFilename("../My notes (final).PDF")).toBe("My-notes-final.pdf");
  });
});
