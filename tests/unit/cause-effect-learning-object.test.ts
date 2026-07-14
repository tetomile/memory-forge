import { describe, expect, it } from "vitest";
import {
  CAUSE_EFFECT_SCHEMA_VERSION,
  causeEffectFieldsSchema,
} from "@/features/cause-effect/schema";
import { detectCausalEvidence } from "@/features/cause-effect/validation";
import { groundingQualityFlagLabel } from "@/features/grounding/quality";
import { learningObjectCandidateSchema } from "@/features/learning/schema";
import { validateLearningObjectQuality } from "@/features/learning/quality";
import type { LearningKnowledgeSource } from "@/features/learning/types";

const documentId = "10000000-0000-4000-8000-000000000001";
const chunkId = "20000000-0000-4000-8000-000000000001";
const excerpt = "後負荷が増加すると、一回拍出量が減少する。";
const source: LearningKnowledgeSource = {
  id: "30000000-0000-4000-8000-000000000001", courseId: "40000000-0000-4000-8000-000000000001",
  courseTitle: "循環器", title: "後負荷と一回拍出量", description: excerpt, category: "mechanism",
  importance: "important", estimatedDifficulty: 0.5, aiConfidence: 0.95, status: "approved",
  sourceDocumentId: documentId, sourceFilename: "cardiology.pdf", sourceStoragePath: "user/course/document.pdf",
  sourcePageStart: 3, sourcePageEnd: 3, sourceExcerpt: excerpt, sourceChunkIds: [chunkId], updatedAt: "2026-07-14T00:00:00Z",
};

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    localId: "ce-1", type: "cause_effect", schemaVersion: CAUSE_EFFECT_SCHEMA_VERSION,
    direction: "cause_to_effect", cause: "後負荷が増加する", effect: "一回拍出量が減少する",
    prompt: "後負荷が増加すると何が起こりますか。", answer: "一回拍出量が減少する", acceptedAnswers: [],
    explanation: "根拠文章は原因から結果への一つの関係を明示している。", hint: null, misconception: null,
    importance: "important", estimatedDifficulty: 0.5, aiConfidence: 0.95,
    sourceDocumentId: documentId, sourcePageStart: 3, sourcePageEnd: 3, sourceExcerpt: excerpt, sourceChunkIds: [chunkId],
    ...overrides,
  };
}

describe("Cause/Effect Learning Object", () => {
  it("validates the versioned fields and structured generation provenance", () => {
    expect(learningObjectCandidateSchema.safeParse(candidate()).success).toBe(true);
    expect(causeEffectFieldsSchema.safeParse({
      schemaVersion: CAUSE_EFFECT_SCHEMA_VERSION, direction: "cause_to_effect", cause: "後負荷増加", effect: "一回拍出量減少",
      generationProvenance: { schemaVersion: "generation-provenance-v1", providerId: "fake", modelId: "fake-v1", promptVersion: "learning-object-cause-effect-v1", routerVersion: "question-router-v2", routeDecisionId: crypto.randomUUID() },
    }).success).toBe(true);
  });

  it("requires direction, cause, effect, correct answer target, and no answer leak", () => {
    expect(learningObjectCandidateSchema.safeParse(candidate({ direction: null })).success).toBe(false);
    expect(learningObjectCandidateSchema.safeParse(candidate({ cause: null })).success).toBe(false);
    const wrongAnswer = learningObjectCandidateSchema.parse(candidate({ answer: "後負荷が増加する" }));
    expect(validateLearningObjectQuality(wrongAnswer, source).map((issue) => issue.code)).toContain("cause_effect_answer_mismatch");
    const leak = learningObjectCandidateSchema.parse(candidate({ prompt: "一回拍出量が減少するのはなぜですか。" }));
    expect(validateLearningObjectQuality(leak, source).map((issue) => issue.code)).toContain("answer_leak");
  });

  it("supports both direction mappings while testing one causal point", () => {
    const reverse = learningObjectCandidateSchema.parse(candidate({ direction: "effect_to_cause", prompt: "一回拍出量が減少する原因は何ですか。", answer: "後負荷が増加する" }));
    expect(validateLearningObjectQuality(reverse, source).map((issue) => issue.code)).not.toContain("cause_effect_answer_mismatch");
    const multiple = learningObjectCandidateSchema.parse(candidate({ sourceExcerpt: "後負荷が増加すると一回拍出量が減少し、心拍数が増加すると心拍出量が増加する。" }));
    expect(validateLearningObjectQuality(multiple, { ...source, sourceExcerpt: multiple.sourceExcerpt }).map((issue) => issue.code)).toContain("multiple_causal_claims");
  });

  it("distinguishes explicit causality from missing, ambiguous, and association-only evidence", () => {
    expect(detectCausalEvidence(excerpt)).toEqual({ status: "supported", direction: "cause_to_effect" });
    expect(detectCausalEvidence("後負荷と一回拍出量には関連がある。").status).toBe("association_only");
    expect(detectCausalEvidence("後負荷と一回拍出量を測定した。\n").status).toBe("missing");
    expect(detectCausalEvidence("この変化によって結果が変わる。さらに別の変化によって結果が変わる。").status).toBe("multiple");
  });

  it("rejects unsupported cause/effect and unsupported accepted answers", () => {
    const unsupported = learningObjectCandidateSchema.parse(candidate({ cause: "前負荷が増加する", acceptedAnswers: ["心拍数が低下する"] }));
    const codes = validateLearningObjectQuality(unsupported, source).map((issue) => issue.code);
    expect(codes).toContain("missing_cause_support");
    expect(codes).toContain("unsupported_accepted_answer");
  });

  it("requires the cited cause and effect to participate in the same explicit relation", () => {
    const unrelated = "前負荷と後負荷を測定した。感染は発熱を引き起こす。";
    const parsed = learningObjectCandidateSchema.parse(candidate({ cause: "前負荷", effect: "後負荷", answer: "後負荷", sourceExcerpt: unrelated }));
    expect(validateLearningObjectQuality(parsed, { ...source, sourceExcerpt: unrelated }).map((issue) => issue.code)).toContain("missing_causal_support");
  });

  it("provides Japanese labels for every Cause/Effect grounding flag", () => {
    for (const flag of ["missing_cause_support", "missing_effect_support", "missing_causal_support", "ambiguous_causal_direction", "association_not_causation", "multiple_causal_claims"] as const) {
      expect(groundingQualityFlagLabel(flag)).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
    }
  });
});
