import { describe, expect, it } from "vitest";
import {
  learningObjectActionUpdate,
  learningObjectEditUpdate,
  mayReplaceGeneratedObjects,
} from "@/features/learning/editor";

describe("Learning Object edit protection", () => {
  it("marks edits as userEdited and returns them to needs_review", () => {
    const update = learningObjectEditUpdate({
      type: "atomic_qa",
      prompt: " 定義は何か。 ",
      answer: "答え",
      acceptedAnswers: [" 答え ", "別表記"],
      explanation: "根拠を説明する。",
      hint: " 先頭文字 ",
      misconception: null,
      importance: "important",
      status: "approved",
    });
    expect(update.user_edited).toBe(true);
    expect(update.user_confirmed).toBe(false);
    expect(update.status).toBe("needs_review");
    expect(update.validation_status).toBe("needs_review");
    expect(update.accepted_answers).toEqual(["別表記"]);
  });

  it("approves only through an explicit action", () => {
    expect(learningObjectActionUpdate("approve")).toEqual({ status: "approved", user_confirmed: true });
  });

  it("prevents batch replacement of user-edited, confirmed, or approved objects", () => {
    expect(mayReplaceGeneratedObjects([{ userEdited: false, userConfirmed: false, status: "draft" }])).toBe(true);
    expect(mayReplaceGeneratedObjects([{ userEdited: true, userConfirmed: false, status: "needs_review" }])).toBe(false);
    expect(mayReplaceGeneratedObjects([{ userEdited: false, userConfirmed: true, status: "approved" }])).toBe(false);
    expect(mayReplaceGeneratedObjects([{ userEdited: false, userConfirmed: false, status: "approved" }])).toBe(false);
  });
});
