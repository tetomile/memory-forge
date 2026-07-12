import { describe, expect, it } from "vitest";
import { judgeAnswer, normalizeAnswer } from "@/features/review/answer";

describe("review answer judgement", () => {
  it("normalizes width, case, whitespace, punctuation, and symbols", () => {
    expect(normalizeAnswer(" ＡＴＰ（Atp）！ ")).toBe("atpatp");
    expect(judgeAnswer(" ナトリウム・カリウム ", "ナトリウムカリウム", [])).toMatchObject({
      correct: true,
      matchedAnswer: "ナトリウムカリウム",
    });
  });

  it("accepts an explicitly configured alternative answer", () => {
    expect(judgeAnswer("Ca製剤", "カルシウム製剤", ["Ca 製剤", "グルコン酸カルシウム"])).toMatchObject({
      correct: true,
      matchedAnswer: "Ca 製剤",
    });
  });

  it("does not guess empty, partial, or semantically similar answers", () => {
    expect(judgeAnswer("", "カルシウム製剤", [])).toMatchObject({ correct: false, matchedAnswer: null });
    expect(judgeAnswer("カルシウム", "カルシウム製剤", [])).toMatchObject({ correct: false, matchedAnswer: null });
  });
});
