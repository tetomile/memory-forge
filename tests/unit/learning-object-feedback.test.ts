import { describe, expect, it } from "vitest";
import {
  feedbackOptionalCommentSchema,
  groupFeedbackMetrics,
  isGroundingRelatedFeedback,
  learningObjectFeedbackSourceContextSchema,
  learningObjectFeedbackTypeLabel,
  learningObjectFeedbackTypeSchema,
  nextFeedbackToggleState,
  type FeedbackMetricRecord,
} from "@/features/feedback/schema";

describe("Learning Object quality feedback schema", () => {
  it("accepts the ten supported feedback types and rejects unknown values", () => {
    expect(learningObjectFeedbackTypeSchema.options).toEqual([
      "good_question", "exam_important", "too_easy", "too_hard", "too_detailed",
      "exam_unimportant", "ambiguous", "weak_evidence", "wrong", "duplicate",
    ]);
    expect(learningObjectFeedbackTypeSchema.safeParse("source_mismatch").success).toBe(false);
  });

  it("keeps source contexts type-safe", () => {
    expect(learningObjectFeedbackSourceContextSchema.options).toEqual([
      "review_screen", "learning_session", "answer_reveal", "question_detail", "question_list",
    ]);
    expect(learningObjectFeedbackSourceContextSchema.safeParse("other").success).toBe(false);
  });

  it("trims optional comments and enforces the 1000 character privacy-safe limit", () => {
    expect(feedbackOptionalCommentSchema.parse("  根拠ページを確認したい  ")).toBe("根拠ページを確認したい");
    expect(feedbackOptionalCommentSchema.safeParse("x".repeat(1000)).success).toBe(true);
    expect(feedbackOptionalCommentSchema.safeParse("x".repeat(1001)).success).toBe(false);
  });

  it("uses labels separate from internal codes and toggles the same type off", () => {
    expect(learningObjectFeedbackTypeLabel.wrong).toBe("内容に誤りがある");
    expect(nextFeedbackToggleState([], "wrong")).toBe(true);
    expect(nextFeedbackToggleState(["wrong", "good_question"], "wrong")).toBe(false);
    expect(nextFeedbackToggleState(["wrong"], "good_question")).toBe(true);
  });

  it("identifies only feedback that can be correlated with deterministic grounding", () => {
    expect(isGroundingRelatedFeedback("weak_evidence")).toBe(true);
    expect(isGroundingRelatedFeedback("wrong")).toBe(true);
    expect(isGroundingRelatedFeedback("ambiguous")).toBe(true);
    expect(isGroundingRelatedFeedback("duplicate")).toBe(true);
    expect(isGroundingRelatedFeedback("too_hard")).toBe(false);
  });

  it("groups analysis-safe feedback dimensions without storing study content", () => {
    const grouped = groupFeedbackMetrics([
      metric({ feedbackType: "wrong", groundingStatus: "weak_evidence", userEdited: false }),
      metric({ feedbackType: "good_question", sourceContext: "answer_reveal", userEdited: true }),
    ]);
    expect(grouped.total).toBe(2);
    expect(grouped.byFeedbackType).toMatchObject({ wrong: 1, good_question: 1 });
    expect(grouped.bySourceContext).toMatchObject({ question_detail: 1, answer_reveal: 1 });
    expect(grouped.byGroundingStatus).toMatchObject({ weak_evidence: 1, grounded: 1 });
    expect(grouped.byUserEdited).toEqual({ edited: 1, notEdited: 1 });
  });
});

function metric(overrides: Partial<FeedbackMetricRecord> = {}): FeedbackMetricRecord {
  return {
    feedbackType: "wrong",
    sourceContext: "question_detail",
    learningObjectType: "atomic_qa",
    learningObjectStatus: "approved",
    groundingStatus: "grounded",
    userEdited: false,
    ...overrides,
  };
}
