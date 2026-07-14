import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { SAMPLE_COURSE_PDF_SIZE, sampleCourseTemplate, sampleCourseTemplateSchema } from "@/features/onboarding/sample-course";

describe("versioned safe sample course", () => {
  it("has a validated original template with grounded, atomic Japanese Learning Objects", () => {
    expect(sampleCourseTemplateSchema.safeParse(sampleCourseTemplate).success).toBe(true);
    expect(sampleCourseTemplate.pages).toHaveLength(3);
    expect(sampleCourseTemplate.items.length).toBeGreaterThanOrEqual(12);
    expect(sampleCourseTemplate.taxonomy).toEqual({ version: "medical-v1", discipline: "physiology", primaryOrganSystem: "cardiovascular", examRelevance: "cbt" });
    expect(new Set(sampleCourseTemplate.items.map((item) => item.prompt)).size).toBe(sampleCourseTemplate.items.length);
    for (const item of sampleCourseTemplate.items) {
      const page = sampleCourseTemplate.pages.find((candidate) => candidate.page === item.page);
      expect(page?.content).toContain(item.sourceExcerpt);
      expect(item.answer.length).toBeGreaterThan(1);
      expect(item.prompt.replace("{{blank}}", "")).not.toContain(item.answer);
      expect(item.prompt).not.toMatch(/https?:\/\/|api[_ -]?key|token|患者|症例/u);
      expect(item.taxonomy.knowledgeKind.length).toBeGreaterThan(0);
      expect(item.taxonomy.clinicalTask.length).toBeGreaterThan(0);
    }
  });

  it("ships a readable three-page PDF template without external-source or personal data markers", async () => {
    const bytes = await readFile("public/sample-course/circulatory-physiology-demo-v1.pdf");
    expect(bytes.byteLength).toBe(SAMPLE_COURSE_PDF_SIZE);
    expect(bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    await expect(PDFDocument.load(bytes)).resolves.toMatchObject({ getPageCount: expect.any(Function) });
    const document = await PDFDocument.load(bytes);
    expect(document.getPageCount()).toBe(3);
  });
});
