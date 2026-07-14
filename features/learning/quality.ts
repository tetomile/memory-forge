import type { LearningObjectCandidate } from "@/features/learning/schema";
import type { LearningKnowledgeSource } from "@/features/learning/types";
import {
  detectCausalEvidence,
  expectedCauseEffectAnswer,
  hasExplicitCausalLink,
  hasLexicalSupport,
  isCauseEffectTargetVariant,
} from "@/features/cause-effect/validation";
import {
  axesApplyToBothSubjects,
  comparePointHasSupport,
  comparisonPointsHaveSupport,
  detectComparisonEvidence,
  hasComparisonAxisSupport,
} from "@/features/compare-contrast/validation";

export const LEARNING_OBJECT_QUALITY_CONFIG = Object.freeze({
  minimumAiConfidence: 0.75,
  duplicateSimilarityThreshold: 0.78,
  nearDuplicateSimilarityThreshold: 0.66,
  minimumClozeContextLength: 20,
  maximumClozeAnswerLength: 120,
  maximumAcceptedAnswers: 20,
});

export type LearningQualityIssue = {
  code: string;
  severity: "review" | "reject";
  message: string;
};

const AMBIGUOUS_REFERENCES = [
  /(?:^|[\s、。])(?:これ|それ|あれ|前述|上述|上記|以下の内容)(?:は|が|を|に|の|について)/u,
  /\b(?:this|that|it|the above|the following)\b/iu,
];
const NEGATIVE_QUESTION_PATTERNS = [/(?:誤っている|正しくない|該当しない|除く)/u, /\bnot\b/iu];
const UNIT_PATTERN = /(?:%|mg|g|kg|mL|L|mm|cm|m|秒|分|時間|日|週|月|年|回|倍|℃|°C|mmHg|mEq\/L|mmol\/L)/iu;

export function normalizeLearningText(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("ja-JP")
    .replace(/\{\{blank\}\}/g, " ")
    .replace(/[\s\p{P}\p{S}]+/gu, "")
    .trim();
}

export function normalizePrompt(value: string): string {
  return normalizeLearningText(value);
}

export function normalizeAcceptedAnswers(answer: string, values: readonly string[]): string[] {
  const answerKey = normalizeLearningText(answer);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const value = raw.normalize("NFKC").trim().replace(/\s+/g, " ");
    const key = normalizeLearningText(value);
    if (!value || !key || key === answerKey || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
    if (result.length >= LEARNING_OBJECT_QUALITY_CONFIG.maximumAcceptedAnswers) break;
  }
  return result;
}

export function promptLeaksAnswer(candidate: Pick<LearningObjectCandidate, "prompt" | "answer" | "acceptedAnswers">): boolean {
  const prompt = normalizeLearningText(candidate.prompt);
  const answers = [candidate.answer, ...candidate.acceptedAnswers]
    .map(normalizeLearningText)
    .filter((answer) => answer.length >= 2);
  return answers.some((answer) => prompt.includes(answer));
}

export function answerIsGrounded(
  candidate: Pick<LearningObjectCandidate, "answer" | "acceptedAnswers" | "sourceExcerpt">,
): boolean {
  const excerpt = normalizeLearningText(candidate.sourceExcerpt);
  const answer = normalizeLearningText(candidate.answer);
  return Boolean(answer) && excerpt.includes(answer);
}

export function validateLearningObjectQuality(
  candidate: LearningObjectCandidate,
  source: LearningKnowledgeSource,
): LearningQualityIssue[] {
  const issues: LearningQualityIssue[] = [];
  if (candidate.sourceDocumentId !== source.sourceDocumentId
    || candidate.sourcePageStart !== source.sourcePageStart
    || candidate.sourcePageEnd !== source.sourcePageEnd
    || !sameSet(candidate.sourceChunkIds, source.sourceChunkIds)
    || normalizeLearningText(candidate.sourceExcerpt) !== normalizeLearningText(source.sourceExcerpt)) {
    issues.push({ code: "source_mismatch", severity: "reject", message: "元PDFの文書・ページ・chunk・根拠文章がKnowledge Itemと一致しません" });
  }
  if (!answerIsGrounded(candidate)) {
    issues.push({ code: "answer_not_grounded", severity: "reject", message: "答えまたは許容解答をsourceExcerptで確認できません" });
  }
  if (promptLeaksAnswer(candidate)) {
    issues.push({ code: "answer_leak", severity: "review", message: "問題文に正解または許容解答が露出しています" });
  }
  if (AMBIGUOUS_REFERENCES.some((pattern) => pattern.test(candidate.prompt))) {
    issues.push({ code: "ambiguous_reference", severity: "review", message: "問題文に単独では意味が定まらない指示語があります" });
  }
  if (NEGATIVE_QUESTION_PATTERNS.some((pattern) => pattern.test(candidate.prompt))) {
    issues.push({ code: "negative_question", severity: "review", message: "否定形式の問題は確認が必要です" });
  }
  if (candidate.aiConfidence < LEARNING_OBJECT_QUALITY_CONFIG.minimumAiConfidence) {
    issues.push({ code: "low_confidence", severity: "review", message: "AI confidenceが公開基準を下回っています" });
  }
  if (normalizeLearningText(candidate.explanation) === normalizeLearningText(candidate.answer)) {
    issues.push({ code: "weak_explanation", severity: "review", message: "解説が答えの繰り返しだけになっています" });
  }
  if (/\d/u.test(candidate.answer) && !UNIT_PATTERN.test(candidate.answer) && UNIT_PATTERN.test(candidate.sourceExcerpt)) {
    issues.push({ code: "missing_unit", severity: "review", message: "数値回答にsourceExcerpt上の単位がありません" });
  }
  if (candidate.type === "cloze") {
    const contextLength = normalizeLearningText(candidate.prompt).length;
    if (contextLength < LEARNING_OBJECT_QUALITY_CONFIG.minimumClozeContextLength) {
      issues.push({ code: "cloze_context_too_short", severity: "review", message: "Clozeの文脈が短すぎます" });
    }
    if (candidate.answer.length > LEARNING_OBJECT_QUALITY_CONFIG.maximumClozeAnswerLength) {
      issues.push({ code: "cloze_blank_too_large", severity: "review", message: "Clozeの空欄が大きすぎます" });
    }
  }
  if (candidate.type === "cause_effect" && candidate.direction && candidate.cause && candidate.effect) {
    const evidence = detectCausalEvidence(candidate.sourceExcerpt);
    if (!hasLexicalSupport(candidate.sourceExcerpt, candidate.cause)) {
      issues.push({ code: "missing_cause_support", severity: "reject", message: "causeを根拠文章で確認できません" });
    }
    if (!hasLexicalSupport(candidate.sourceExcerpt, candidate.effect)) {
      issues.push({ code: "missing_effect_support", severity: "reject", message: "effectを根拠文章で確認できません" });
    }
    if (evidence.status === "missing" || !hasExplicitCausalLink(candidate.sourceExcerpt, candidate.cause, candidate.effect)) issues.push({ code: "missing_causal_support", severity: "reject", message: "causeとeffectの因果関係を根拠文章で確認できません" });
    if (evidence.status === "association_only") issues.push({ code: "association_not_causation", severity: "reject", message: "関連・相関だけを因果関係として扱うことはできません" });
    if (evidence.status === "ambiguous") issues.push({ code: "ambiguous_causal_direction", severity: "review", message: "因果方向が一意に定まりません" });
    if (evidence.status === "multiple") issues.push({ code: "multiple_causal_claims", severity: "reject", message: "1つの問題に複数の因果関係が含まれています" });
    const expected = expectedCauseEffectAnswer(candidate.direction, candidate.cause, candidate.effect);
    const opposite = candidate.direction === "cause_to_effect" ? candidate.cause : candidate.effect;
    if (normalizeLearningText(candidate.answer) !== normalizeLearningText(expected)) {
      issues.push({ code: "cause_effect_answer_mismatch", severity: "reject", message: "方向と回答対象が一致しません" });
    }
    if (candidate.acceptedAnswers.some((answer) => !hasLexicalSupport(candidate.sourceExcerpt, answer)
      || !isCauseEffectTargetVariant(answer, expected, opposite))) {
      issues.push({ code: "unsupported_accepted_answer", severity: "reject", message: "許容解答に根拠外の内容があります" });
    }
    if (normalizeLearningText(candidate.cause) === normalizeLearningText(candidate.effect)) {
      issues.push({ code: "identical_cause_effect", severity: "reject", message: "causeとeffectが同一です" });
    }
    if ((candidate.prompt.match(/[?？]/gu)?.length ?? 0) > 1 || /(?:\n\s*[-*・]|(?:および|また).+(?:何|どの|なぜ))/u.test(candidate.prompt)) {
      issues.push({ code: "multiple_causal_claims", severity: "reject", message: "問題文は一つの因果関係だけを問う必要があります" });
    }
  }
  if (candidate.type === "compare_contrast" && candidate.comparisonMode && candidate.subjectA && candidate.subjectB) {
    const comparisonEvidence = detectComparisonEvidence(candidate.sourceExcerpt);
    if (!comparePointHasSupport(candidate.sourceExcerpt, candidate.subjectA)) {
      issues.push({ code: "missing_subject_a_support", severity: "reject", message: "subjectAを根拠文章で確認できません" });
    }
    if (!comparePointHasSupport(candidate.sourceExcerpt, candidate.subjectB)) {
      issues.push({ code: "missing_subject_b_support", severity: "reject", message: "subjectBを根拠文章で確認できません" });
    }
    if (candidate.comparisonAxes.some((axis) => !hasComparisonAxisSupport(candidate.sourceExcerpt, axis))) {
      issues.push({ code: "missing_comparison_axis", severity: "reject", message: "比較軸を根拠文章で確認できません" });
    }
    if (comparisonEvidence.status === "missing_axis" || comparisonEvidence.status === "axis_mismatch") {
      issues.push({ code: "comparison_axis_mismatch", severity: "reject", message: "明示的な共通比較軸が不足しています" });
    }
    if (comparisonEvidence.status === "insufficient_difference") {
      issues.push({ code: "insufficient_difference", severity: "reject", message: "有意味な差異を根拠文章で確認できません" });
    }
    if (comparisonEvidence.status === "missing_subject") {
      issues.push({ code: "comparison_subject_missing", severity: "reject", message: "2つの比較対象を根拠文章から特定できません" });
    }
    const support = comparisonPointsHaveSupport(candidate.sourceExcerpt, candidate.expectedSimilarities, candidate.expectedDifferences);
    if (!support.similarities) {
      issues.push({ code: "missing_similarity_support", severity: "reject", message: "類似点を根拠文章で確認できません" });
    }
    if (!support.differences) {
      issues.push({ code: "missing_difference_support", severity: "reject", message: "相違点を根拠文章で確認できません" });
    }
    if (!axesApplyToBothSubjects({
      evidence: candidate.sourceExcerpt,
      subjectA: candidate.subjectA,
      subjectB: candidate.subjectB,
      differences: candidate.expectedDifferences,
    })) {
      issues.push({ code: "axis_not_shared", severity: "reject", message: "比較軸を両対象へ適用できません" });
    }
    if (candidate.comparisonMode === "choose_distinguishing_feature") {
      const supportedFeatures = candidate.expectedDifferences.flatMap((point) => [point.subjectAFeature, point.subjectBFeature]);
      if (!supportedFeatures.some((feature) => normalizeLearningText(feature) === normalizeLearningText(candidate.answer))) {
        issues.push({ code: "insufficient_distinguishing_feature", severity: "reject", message: "回答が根拠内の識別点と一致しません" });
      }
    }
    if (candidate.expectedDifferences.length === 0) {
      issues.push({ code: "insufficient_difference", severity: "reject", message: "有意味な相違点がありません" });
    }
    if (candidate.comparisonAxes.length > 4
      || candidate.expectedSimilarities.length + candidate.expectedDifferences.length > 4) {
      issues.push({ code: "excessive_comparison_scope", severity: "reject", message: "比較範囲が一問として過剰です" });
    }
    if (promptLeaksAnswer(candidate)) {
      issues.push({ code: "comparison_answer_leak", severity: "review", message: "比較問題文に答えが露出しています" });
    }
    if (candidate.acceptedAnswers.some((answer) => !comparePointHasSupport(candidate.sourceExcerpt, answer))) {
      issues.push({ code: "unsupported_accepted_answer", severity: "reject", message: "許容解答に根拠外の比較内容があります" });
    }
  }
  return issues;
}

export function validationStatusForIssues(
  issues: readonly LearningQualityIssue[],
): "valid" | "needs_review" | "rejected" {
  if (issues.some((issue) => issue.severity === "reject")) return "rejected";
  if (issues.length > 0) return "needs_review";
  return "valid";
}

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  return leftSet.size === rightSet.size && [...leftSet].every((value) => rightSet.has(value));
}
