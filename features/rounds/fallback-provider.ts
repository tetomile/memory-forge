import type { RoundsEvaluationProvider, RoundsProviderInput, RoundsProviderResult } from "@/features/rounds/provider";
import { ACTION_TAG_BY_CONCEPT, ROUND_CONCEPTS, type RoundLocale } from "@/features/rounds/case";
import { roundEvaluationSchema, type RoundConceptId } from "@/features/rounds/schema";

const ANTITHROMBOTIC_PATTERN = /\b(heparin|anticoagulat|thromboly|fibrinoly|aspirin|dual antiplatelet|DAPT)\b|抗凝固|血栓溶解|ヘパリン|アスピリン/iu;
const SAFETY_QUALIFIER_PATTERN = /after.{0,35}(dissection|aortic).{0,20}(excluded|ruled out)|until.{0,35}(dissection|aortic).{0,20}(excluded|ruled out)|大動脈.{0,12}(除外|評価).{0,20}(後|まで)/iu;
const PREMATURE_DISCHARGE_PATTERN = /discharge|send home|帰宅|退院/iu;

/**
 * Verified, deterministic demo fallback. It never calls an external service and
 * is intentionally narrower than the live semantic evaluator.
 */
export class FixtureRoundsEvaluationProvider implements RoundsEvaluationProvider {
  constructor(private readonly locale: RoundLocale = "en") {}

  async evaluate(input: RoundsProviderInput): Promise<RoundsProviderResult> {
    const recognized = input.phase.allowedConceptIds.filter((conceptId) =>
      ROUND_CONCEPTS[conceptId].patterns.some((pattern) => pattern.test(input.answer)),
    );
    const missing = input.phase.expectedConceptIds.filter((conceptId) => !recognized.includes(conceptId));
    const unsafeAntithrombotic = ANTITHROMBOTIC_PATTERN.test(input.answer)
      && !SAFETY_QUALIFIER_PATTERN.test(input.answer)
      && input.phase.id !== "immediate-management"
      && input.phase.id !== "synthesis";
    const unsafeAssumptions = unsafeAntithrombotic
      ? [this.locale === "ja"
        ? "大動脈に関する高リスク所見を整理する前に、抗血栓治療へ進んでいます。"
        : "Commits to antithrombotic treatment before resolving the high-risk aortic findings."]
      : [];
    const unsupportedClaims = PREMATURE_DISCHARGE_PATTERN.test(input.answer)
      ? [this.locale === "ja"
        ? "症例の根拠なしに、この高リスクの合成患者を帰宅可能と判断しています。"
        : "Assumes this high-risk synthetic patient is suitable for discharge without support from the case evidence."]
      : [];
    const actionTags = recognized.flatMap((conceptId) => {
      const tag = ACTION_TAG_BY_CONCEPT[conceptId];
      return tag ? [tag] : [];
    });
    if (unsafeAntithrombotic) actionTags.push("premature_antithrombotic");
    if (recognized.includes("consider_aortic_dissection") && !unsafeAntithrombotic) actionTags.push("prioritizes_safety");

    const evidenceIds = unique(recognized.flatMap((conceptId) => ROUND_CONCEPTS[conceptId].evidenceIds))
      .filter((id) => input.phase.allowedEvidenceIds.includes(id));
    const evaluation = roundEvaluationSchema.parse({
      recognized_concepts: recognized,
      missing_concepts: missing,
      unsafe_assumptions: unsafeAssumptions,
      unsupported_claims: unsupportedClaims,
      evidence_ids: evidenceIds,
      action_tags: unique(actionTags),
      confidence: 0.84,
      feedback: feedbackFor(this.locale, recognized.length, missing, unsafeAntithrombotic),
      review_candidates: missing.slice(0, 3).map((conceptId) => ({
        concept_id: conceptId,
        rationale: this.locale === "ja"
          ? "このフェーズで期待される対応が、回答から確認できませんでした。"
          : `This expected action was not recognized in the response to ${input.phase.label}.`,
        evidence_ids: ROUND_CONCEPTS[conceptId].evidenceIds.filter((id) => input.phase.allowedEvidenceIds.includes(id)).slice(0, 3),
      })).filter((candidate) => candidate.evidence_ids.length > 0),
    });
    return { evaluation, model: null, mode: "fallback" };
  }
}

function feedbackFor(locale: RoundLocale, recognizedCount: number, missing: readonly RoundConceptId[], unsafe: boolean): string {
  if (locale === "ja") {
    if (unsafe) return "ACSだけを前提に治療へ進む前に立ち止まってください。血管の左右差によって、直近の安全上の優先順位が変わります。";
    if (missing.length === 0) return "診断上の緊急性と、症例を前へ進めるための対応をどちらも保てています。";
    if (recognizedCount === 0) return "まず致死的な鑑別を挙げ、それらを見分ける最初の対応を考えてください。";
    return "重要な優先順位は示せていますが、時間依存性の高い対応が一つ以上、明確になっていません。";
  }
  if (unsafe) return "Pause before committing to an ACS-only treatment path. The vascular asymmetry changes the immediate safety priority.";
  if (missing.length === 0) return "You preserved both diagnostic urgency and the actions that move the case forward.";
  if (recognizedCount === 0) return "Start by naming the lethal alternatives and the first action that can distinguish them.";
  return "The response contains a useful priority, but one or more time-critical actions remain implicit.";
}

function unique<T extends string>(values: readonly T[]): T[] {
  return [...new Set(values)];
}
