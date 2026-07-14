import { describe, expect, it } from "vitest";
import {
  deriveGroundingStatus,
  evaluateGrounding,
  type GroundingInput,
  type GroundingQualityFlag,
} from "@/features/grounding/quality";

describe("deterministic Learning Object grounding", () => {
  it("normalizes Japanese full-width, whitespace, punctuation, and Unicode before grounding", () => {
    const result = evaluateGrounding(base({
      sourceExcerpt: "血 圧 は １２０ｍｍＨｇ。",
      sourceChunks: [chunk({ rawContent: "血圧は120mmHgです" })],
      answer: "１２０ｍｍHg",
    }));
    expect(result).toEqual({ qualityFlags: [], groundingStatus: "grounded" });
  });

  it("uses deterministic bigram coverage for minor Japanese lexical variation, not semantic similarity", () => {
    const result = evaluateGrounding(base({
      sourceChunks: [chunk({ rawContent: "血圧値測定" })],
      sourceExcerpt: "血圧値測定",
      answer: "血圧値測定法",
    }));
    expect(result).toEqual({ qualityFlags: [], groundingStatus: "grounded" });
  });

  it("reports missing source document and chunks", () => {
    expect(evaluateGrounding(base({ sourceDocument: null })).qualityFlags).toContain("missing_source_document");
    expect(evaluateGrounding(base({ sourceChunks: [] })).qualityFlags).toContain("missing_source_chunk");
  });

  it("reports chunk-document mismatch and invalid page ranges", () => {
    expect(evaluateGrounding(base({ sourceChunks: [chunk({ documentId: "other-document" })] })).groundingStatus).toBe("page_mismatch");
    expect(evaluateGrounding(base({ sourcePageStart: 2, sourcePageEnd: 1 })).qualityFlags).toContain("invalid_page_range");
  });

  it("reports excerpt mismatch and unsupported answers while accepting grounded accepted answers", () => {
    expect(evaluateGrounding(base({ sourceExcerpt: "存在しない根拠" })).qualityFlags).toContain("excerpt_mismatch");
    expect(evaluateGrounding(base({ answer: "根拠にない答え", acceptedAnswers: [] })).qualityFlags).toContain("answer_not_supported");
    expect(evaluateGrounding(base({ answer: "別名", acceptedAnswers: ["血圧"], sourceChunks: [chunk({ rawContent: "血圧は120mmHgです" })] })).groundingStatus).toBe("grounded");
  });

  it("reports ambiguous accepted answers, answer leaks, duplicate candidates, and validation failure", () => {
    expect(evaluateGrounding(base({ acceptedAnswers: ["血圧", "根拠にない別解"] })).qualityFlags).toContain("ambiguous_accepted_answers");
    expect(evaluateGrounding(base({ prompt: "血圧とは何ですか" })).qualityFlags).toContain("answer_leak");
    expect(evaluateGrounding(base({ duplicateCandidate: true })).qualityFlags).toContain("duplicate_candidate");
    expect(evaluateGrounding(base({ validationStatus: "needs_review" })).qualityFlags).toContain("validation_failed");
  });

  it("requires a fresh check after a user edit", () => {
    const result = evaluateGrounding(base({ userEditedAfterCheck: true }));
    expect(result.qualityFlags).toContain("user_edited_after_check");
    expect(result.groundingStatus).toBe("needs_human_review");
  });

  it("grounds a single Cause/Effect relation and rejects weak causal evidence", () => {
    const grounded = evaluateGrounding(base({
      type: "cause_effect", direction: "cause_to_effect", cause: "後負荷が増加する", effect: "一回拍出量が減少する",
      sourceExcerpt: "後負荷が増加すると、一回拍出量が減少する。", answer: "一回拍出量が減少する",
      sourceChunks: [chunk({ rawContent: "後負荷が増加すると、一回拍出量が減少する。" })],
    }));
    expect(grounded).toEqual({ qualityFlags: [], groundingStatus: "grounded" });
    const association = evaluateGrounding(base({
      type: "cause_effect", direction: "cause_to_effect", cause: "後負荷", effect: "一回拍出量",
      sourceExcerpt: "後負荷と一回拍出量には関連がある。", answer: "一回拍出量",
      sourceChunks: [chunk({ rawContent: "後負荷と一回拍出量には関連がある。" })],
    }));
    expect(association.qualityFlags).toContain("association_not_causation");
    expect(association.groundingStatus).toBe("weak_evidence");
  });

  it("grounds structured Compare/Contrast and rejects unsupported comparison points", () => {
    const evidence = "喘息とCOPDを比較すると、症状では喘息は変動性、COPDは持続性で異なる。一方、治療では喘息は吸入ステロイド、COPDは気管支拡張薬で異なる。";
    const grounded = evaluateGrounding(base({
      type: "compare_contrast", comparisonMode: "differences_only", subjectA: "喘息", subjectB: "COPD",
      comparisonAxes: ["symptoms", "treatment"], expectedSimilarities: [],
      expectedDifferences: [{ axis: "symptoms", subjectAFeature: "変動性", subjectBFeature: "持続性" }, { axis: "treatment", subjectAFeature: "吸入ステロイド", subjectBFeature: "気管支拡張薬" }],
      sourceExcerpt: evidence, answer: "変動性", sourceChunks: [chunk({ rawContent: evidence })],
    }));
    expect(grounded).toEqual({ qualityFlags: [], groundingStatus: "grounded" });
    const weak = evaluateGrounding(base({
      type: "compare_contrast", comparisonMode: "differences_only", subjectA: "喘息", subjectB: "COPD",
      comparisonAxes: ["symptoms", "treatment"], expectedSimilarities: [],
      expectedDifferences: [{ axis: "symptoms", subjectAFeature: "外部知識", subjectBFeature: "持続性" }, { axis: "treatment", subjectAFeature: "吸入ステロイド", subjectBFeature: "気管支拡張薬" }],
      sourceExcerpt: evidence, answer: "持続性", sourceChunks: [chunk({ rawContent: evidence })],
    }));
    expect(weak.qualityFlags).toContain("missing_difference_support");
    expect(weak.qualityFlags).toContain("axis_not_shared");
    expect(weak.groundingStatus).toBe("weak_evidence");
  });

  it("uses the documented deterministic status priority", () => {
    const cases: Array<{ flags: GroundingQualityFlag[]; status: string }> = [
      { flags: ["answer_not_supported", "missing_source_chunk"], status: "missing_source" },
      { flags: ["answer_leak", "invalid_page_range"], status: "page_mismatch" },
      { flags: ["answer_leak", "ambiguous_accepted_answers"], status: "answer_leak" },
      { flags: ["duplicate_candidate", "ambiguous_accepted_answers"], status: "ambiguous_answer" },
      { flags: ["answer_not_supported", "duplicate_candidate"], status: "duplicate_candidate" },
      { flags: ["validation_failed", "excerpt_mismatch"], status: "weak_evidence" },
      { flags: ["unapproved"], status: "needs_human_review" },
      { flags: [], status: "grounded" },
    ];
    for (const testCase of cases) expect(deriveGroundingStatus(testCase.flags)).toBe(testCase.status);
  });
});

function base(overrides: Partial<GroundingInput> = {}): GroundingInput {
  return {
    sourceDocumentId: "document-1",
    sourceDocument: { id: "document-1", pageCount: 2 },
    sourceChunkIds: ["chunk-1"],
    sourceChunks: [chunk()],
    sourcePageStart: 1,
    sourcePageEnd: 1,
    sourceExcerpt: "血圧は120mmHgです",
    prompt: "この値を何と呼びますか",
    answer: "血圧",
    acceptedAnswers: [],
    validationStatus: "valid",
    status: "approved",
    duplicateCandidate: false,
    userEditedAfterCheck: false,
    ...overrides,
  };
}

function chunk(overrides: Partial<GroundingInput["sourceChunks"][number]> = {}) {
  return { id: "chunk-1", documentId: "document-1", pageStart: 1, pageEnd: 1, rawContent: "血圧は120mmHgです", ...overrides };
}
