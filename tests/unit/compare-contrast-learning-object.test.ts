import { describe, expect, it } from "vitest";
import {
  COMPARE_CONTRAST_SCHEMA_VERSION,
  compareContrastFieldsSchema,
  comparisonModeSchema,
} from "@/features/compare-contrast/schema";
import { detectComparisonEvidence } from "@/features/compare-contrast/validation";
import { groundingQualityFlagLabel } from "@/features/grounding/quality";
import { learningObjectCandidateSchema } from "@/features/learning/schema";
import { validateLearningObjectQuality } from "@/features/learning/quality";
import type { LearningKnowledgeSource } from "@/features/learning/types";

const documentId = "10000000-0000-4000-8000-000000000011";
const chunkId = "20000000-0000-4000-8000-000000000011";
const excerpt = "喘息とCOPDを比較すると、共通点として気流制限がある。症状では喘息は変動性、COPDは持続性で異なる。一方、治療では喘息は吸入ステロイド、COPDは気管支拡張薬で異なる。";
const source: LearningKnowledgeSource = {
  id: "30000000-0000-4000-8000-000000000011", courseId: "40000000-0000-4000-8000-000000000011",
  courseTitle: "呼吸器", title: "喘息とCOPD", description: excerpt, category: "comparison",
  importance: "important", estimatedDifficulty: 0.6, aiConfidence: 0.95, status: "approved",
  sourceDocumentId: documentId, sourceFilename: "respiratory.pdf", sourceStoragePath: "user/course/document.pdf",
  sourcePageStart: 4, sourcePageEnd: 4, sourceExcerpt: excerpt, sourceChunkIds: [chunkId], updatedAt: "2026-07-14T00:00:00Z",
};

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    localId: "compare-1", type: "compare_contrast", schemaVersion: COMPARE_CONTRAST_SCHEMA_VERSION,
    direction: null, cause: null, effect: null, comparisonMode: "similarities_and_differences",
    subjectA: "喘息", subjectB: "COPD", comparisonAxes: ["symptoms", "treatment"],
    expectedSimilarities: [{ axis: "symptoms", sharedFeature: "気流制限" }],
    expectedDifferences: [{ axis: "treatment", subjectAFeature: "吸入ステロイド", subjectBFeature: "気管支拡張薬" }],
    prompt: "喘息とCOPDを症状と治療の観点で比較してください。", answer: "吸入ステロイド", acceptedAnswers: [],
    explanation: "根拠文章は共通点と治療上の相違点を示す。", hint: null, misconception: null,
    importance: "important", estimatedDifficulty: 0.6, aiConfidence: 0.95,
    sourceDocumentId: documentId, sourcePageStart: 4, sourcePageEnd: 4, sourceExcerpt: excerpt, sourceChunkIds: [chunkId],
    ...overrides,
  };
}

describe("Compare/Contrast Learning Object", () => {
  it("validates the versioned schema and all three comparison modes", () => {
    for (const mode of comparisonModeSchema.options) expect(comparisonModeSchema.safeParse(mode).success).toBe(true);
    expect(learningObjectCandidateSchema.safeParse(candidate()).success).toBe(true);
    expect(compareContrastFieldsSchema.safeParse({
      schemaVersion: COMPARE_CONTRAST_SCHEMA_VERSION, comparisonMode: "differences_only", subjectA: "喘息", subjectB: "COPD",
      comparisonAxes: ["symptoms", "treatment"], expectedSimilarities: [],
      expectedDifferences: [{ axis: "symptoms", subjectAFeature: "変動性", subjectBFeature: "持続性" }, { axis: "treatment", subjectAFeature: "吸入ステロイド", subjectBFeature: "気管支拡張薬" }],
    }).success).toBe(true);
  });

  it("requires two distinct subjects, two-to-four unique shared axes, and supported differences", () => {
    expect(learningObjectCandidateSchema.safeParse(candidate({ subjectB: "喘息" })).success).toBe(false);
    expect(learningObjectCandidateSchema.safeParse(candidate({ subjectA: null })).success).toBe(false);
    expect(learningObjectCandidateSchema.safeParse(candidate({ comparisonAxes: ["symptoms"] })).success).toBe(false);
    expect(learningObjectCandidateSchema.safeParse(candidate({ comparisonAxes: ["symptoms", "symptoms"] })).success).toBe(false);
    expect(learningObjectCandidateSchema.safeParse(candidate({ expectedDifferences: [] })).success).toBe(false);
    expect(learningObjectCandidateSchema.safeParse(candidate({
      type: "cause_effect", schemaVersion: "cause-effect-v1", direction: "cause_to_effect",
      cause: "気道炎症", effect: "気流制限",
    })).success).toBe(false);
  });

  it("detects explicit comparison evidence and rejects missing subjects, axes, and differences", () => {
    expect(detectComparisonEvidence(excerpt)).toMatchObject({ status: "supported", subjectA: "喘息", subjectB: "COPD", axes: ["symptoms", "treatment"], recommendedMode: "similarities_and_differences" });
    expect(detectComparisonEvidence("喘息の症状を説明する。").status).toBe("missing_subject");
    expect(detectComparisonEvidence("喘息とCOPDを比較すると、両者は異なる。").status).toBe("missing_axis");
    expect(detectComparisonEvidence("喘息とCOPDを比較すると、症状と治療を記載する。").status).toBe("insufficient_difference");
  });

  it("validates source support, shared axes, accepted answers, scope, and answer leak", () => {
    const unsupported = learningObjectCandidateSchema.parse(candidate({ subjectA: "肺炎", acceptedAnswers: ["外部知識"] }));
    const unsupportedCodes = validateLearningObjectQuality(unsupported, source).map((issue) => issue.code);
    expect(unsupportedCodes).toContain("missing_subject_a_support");
    expect(unsupportedCodes).toContain("unsupported_accepted_answer");
    const leak = learningObjectCandidateSchema.parse(candidate({ prompt: "吸入ステロイドを使う対象とCOPDを比較してください。" }));
    expect(validateLearningObjectQuality(leak, source).map((issue) => issue.code)).toContain("comparison_answer_leak");
    expect(learningObjectCandidateSchema.safeParse(candidate({ comparisonAxes: ["mechanism", "symptoms", "diagnosis", "tests", "treatment"] })).success).toBe(false);
  });

  it("requires a grounded distinguishing feature for choose mode", () => {
    const distinguishing = learningObjectCandidateSchema.parse(candidate({
      comparisonMode: "choose_distinguishing_feature", expectedSimilarities: [],
      expectedDifferences: [{ axis: "symptoms", subjectAFeature: "変動性", subjectBFeature: "持続性" }, { axis: "treatment", subjectAFeature: "吸入ステロイド", subjectBFeature: "気管支拡張薬" }],
      answer: "変動性",
    }));
    expect(validateLearningObjectQuality(distinguishing, source).map((issue) => issue.code)).not.toContain("insufficient_distinguishing_feature");
    expect(validateLearningObjectQuality({ ...distinguishing, answer: "気流制限" }, source).map((issue) => issue.code)).toContain("insufficient_distinguishing_feature");
  });

  it("provides Japanese labels for all comparison grounding flags", () => {
    for (const flag of ["missing_subject_a_support", "missing_subject_b_support", "missing_comparison_axis", "axis_not_shared", "missing_similarity_support", "missing_difference_support", "insufficient_distinguishing_feature", "excessive_comparison_scope", "comparison_answer_leak"] as const) {
      expect(groundingQualityFlagLabel(flag)).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
    }
  });
});
