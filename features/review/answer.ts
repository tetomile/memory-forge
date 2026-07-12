import type { AnswerJudgement } from "@/features/review/types";

const PRESENTATION_NOISE = /[\s\p{P}\p{S}]/gu;

/**
 * MVP判定は表記の正規化と許容解答への完全一致だけを行う。
 * 編集距離や意味類似で専門用語を推測しない。
 */
export function normalizeAnswer(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("ja").replace(PRESENTATION_NOISE, "");
}

export function judgeAnswer(
  userAnswer: string,
  answer: string,
  acceptedAnswers: readonly string[],
): AnswerJudgement {
  const normalizedUserAnswer = normalizeAnswer(userAnswer);
  if (!normalizedUserAnswer) {
    return { correct: false, matchedAnswer: null, normalizedUserAnswer };
  }
  const candidates = [answer, ...acceptedAnswers];
  const matchedAnswer = candidates.find((candidate) => normalizeAnswer(candidate) === normalizedUserAnswer) ?? null;
  return { correct: matchedAnswer !== null, matchedAnswer, normalizedUserAnswer };
}
