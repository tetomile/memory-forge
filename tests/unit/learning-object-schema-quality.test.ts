import { describe, expect, it } from "vitest";
import {
  learningObjectCandidateSchema,
  learningObjectSchema,
} from "@/features/learning/schema";
import {
  answerIsGrounded,
  normalizeAcceptedAnswers,
  normalizePrompt,
  promptLeaksAnswer,
  validateLearningObjectQuality,
  validationStatusForIssues,
} from "@/features/learning/quality";
import type { LearningKnowledgeSource } from "@/features/learning/types";

const documentId = "10000000-0000-4000-8000-000000000001";
const chunkId = "20000000-0000-4000-8000-000000000001";

const source: LearningKnowledgeSource = {
  id: "30000000-0000-4000-8000-000000000001",
  courseId: "40000000-0000-4000-8000-000000000001",
  courseTitle: "循環器",
  title: "高カリウム血症の初期治療",
  description: "心電図変化がある場合はカルシウム製剤を投与する。",
  category: "application",
  importance: "essential",
  estimatedDifficulty: 0.55,
  aiConfidence: 0.95,
  status: "approved",
  sourceDocumentId: documentId,
  sourceFilename: "cardiology.pdf",
  sourceStoragePath: "user/course/document/cardiology.pdf",
  sourcePageStart: 12,
  sourcePageEnd: 12,
  sourceExcerpt: "高カリウム血症で心電図変化を認める場合、まずカルシウム製剤を投与する。",
  sourceChunkIds: [chunkId],
  updatedAt: "2026-07-12T00:00:00.000Z",
};

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    localId: "card-1",
    type: "atomic_qa",
    prompt: "高カリウム血症で心電図変化を認める場合、最初に投与する薬剤は何か。",
    answer: "カルシウム製剤",
    acceptedAnswers: ["カルシウム剤"],
    explanation: "心筋膜を安定化させる目的で最初に投与する。",
    hint: null,
    misconception: null,
    importance: "essential",
    estimatedDifficulty: 0.55,
    aiConfidence: 0.92,
    sourceDocumentId: documentId,
    sourcePageStart: 12,
    sourcePageEnd: 12,
    sourceExcerpt: source.sourceExcerpt,
    sourceChunkIds: [chunkId],
    ...overrides,
  };
}

describe("Learning Object schema and quality", () => {
  it("validates Atomic Q&A and the persisted minimum shape", () => {
    expect(learningObjectCandidateSchema.safeParse(candidate()).success).toBe(true);
    const persisted = learningObjectSchema.safeParse({
      id: crypto.randomUUID(),
      knowledgeItemId: source.id,
      type: "atomic_qa",
      prompt: candidate().prompt,
      answer: candidate().answer,
      acceptedAnswers: [],
      explanation: candidate().explanation,
      hint: null,
      misconception: null,
      importance: "essential",
      estimatedDifficulty: 0.5,
      aiConfidence: 0.9,
      validationStatus: "valid",
      validationIssues: [],
      sourceDocumentId: documentId,
      sourcePageStart: 12,
      sourcePageEnd: 12,
      sourceExcerpt: source.sourceExcerpt,
      sourceChunkIds: [chunkId],
      status: "draft",
      userEdited: false,
      generatedAt: "2026-07-12T00:00:00Z",
      createdAt: "2026-07-12T00:00:00Z",
      updatedAt: "2026-07-12T00:00:00Z",
    });
    expect(persisted.success).toBe(true);
  });

  it("requires exactly one placeholder for Cloze", () => {
    expect(learningObjectCandidateSchema.safeParse(candidate({
      type: "cloze",
      prompt: "高カリウム血症で心電図変化がある場合、まず{{blank}}を投与する。",
    })).success).toBe(true);
    expect(learningObjectCandidateSchema.safeParse(candidate({ type: "cloze" })).success).toBe(false);
    expect(learningObjectCandidateSchema.safeParse(candidate({
      type: "cloze",
      prompt: "{{blank}}の後に{{blank}}を投与する。",
    })).success).toBe(false);
  });

  it("normalizes accepted answers and prompt variants deterministically", () => {
    expect(normalizeAcceptedAnswers("Ca製剤", [" Ca 製剤 ", "Ｃａ製剤", "Ca製剤", "カルシウム剤"]))
      .toEqual(["カルシウム剤"]);
    expect(normalizePrompt("  高K血症？ ")).toBe(normalizePrompt("高Ｋ血症?"));
  });

  it("detects answer leakage and source grounding", () => {
    expect(promptLeaksAnswer(candidate({ prompt: "カルシウム製剤を投与する疾患は何か。" }))).toBe(true);
    expect(promptLeaksAnswer(candidate())).toBe(false);
    expect(answerIsGrounded(candidate())).toBe(true);
    expect(answerIsGrounded(candidate({ answer: "インスリン" }))).toBe(false);
  });

  it("maps low confidence and grounding failures to review/rejected", () => {
    const lowConfidence = learningObjectCandidateSchema.parse(candidate({ aiConfidence: 0.5 }));
    expect(validationStatusForIssues(validateLearningObjectQuality(lowConfidence, source))).toBe("needs_review");
    const unsupported = learningObjectCandidateSchema.parse(candidate({ answer: "インスリン", acceptedAnswers: [] }));
    expect(validationStatusForIssues(validateLearningObjectQuality(unsupported, source))).toBe("rejected");
  });
});
