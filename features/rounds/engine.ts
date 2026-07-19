import { createHash } from "node:crypto";
import {
  evidenceForIds,
  getRoundPhase,
  ROUND_CONCEPTS,
  toPublicRoundPhase,
  type RoundPhase,
} from "@/features/rounds/case";
import type { RoundsEvaluationProvider } from "@/features/rounds/provider";
import {
  ROUND_CASE_ID,
  ROUND_CASE_VERSION,
  ROUND_EVALUATION_SCHEMA_VERSION,
  roundApiResponseSchema,
  roundEvaluationSchema,
  type RoundApiResponse,
  type RoundConceptId,
  type RoundEvaluation,
  type RoundMode,
  type RoundPhaseId,
  type RoundReviewCandidate,
} from "@/features/rounds/schema";

export async function evaluateRoundTurn(input: {
  phaseId: RoundPhaseId;
  answer: string;
  sessionId: string;
  modeRequested: RoundMode;
  provider: RoundsEvaluationProvider;
}): Promise<RoundApiResponse> {
  const phase = getRoundPhase(input.phaseId);
  const providerResult = await input.provider.evaluate({
    phase,
    answer: input.answer,
    safetyIdentifier: createSafetyIdentifier(input.sessionId),
  });
  const evaluation = validateEvaluationForPhase(providerResult.evaluation, phase);
  const nextPhaseId = determineNextPhase(phase.id, evaluation);
  const response = {
    caseId: ROUND_CASE_ID,
    caseVersion: ROUND_CASE_VERSION,
    evaluationSchemaVersion: ROUND_EVALUATION_SCHEMA_VERSION,
    phaseId: phase.id,
    modeRequested: input.modeRequested,
    modeUsed: providerResult.mode,
    model: providerResult.model,
    evaluation,
    recognized: evaluation.recognized_concepts.map((id) => ({ id, label: ROUND_CONCEPTS[id].label })),
    missed: evaluation.missing_concepts.map((id) => ({ id, label: ROUND_CONCEPTS[id].label })),
    evidence: evidenceForIds(evaluation.evidence_ids),
    reviewCandidates: materializeReviewCandidates(evaluation, phase),
    riskDelta: calculateRiskDelta(evaluation, phase),
    nextPhase: nextPhaseId ? toPublicRoundPhase(getRoundPhase(nextPhaseId)) : null,
    completed: nextPhaseId === null,
  };
  return roundApiResponseSchema.parse(response);
}
export function validateEvaluationForPhase(value: RoundEvaluation, phase: RoundPhase): RoundEvaluation {
  const evaluation = roundEvaluationSchema.parse(value);
  const allowedConcepts = new Set<RoundConceptId>(phase.allowedConceptIds);
  const expectedConcepts = new Set<RoundConceptId>(phase.expectedConceptIds);
  const allowedEvidence = new Set(phase.allowedEvidenceIds);
  const recognized = unique(evaluation.recognized_concepts);
  const missing = unique(evaluation.missing_concepts);
  if (recognized.some((id) => !allowedConcepts.has(id))) throw new RoundEvaluationBoundaryError("recognized concept is outside this phase");
  if (missing.some((id) => !expectedConcepts.has(id))) throw new RoundEvaluationBoundaryError("missing concept is outside this phase");
  if (recognized.some((id) => missing.includes(id))) throw new RoundEvaluationBoundaryError("recognized and missing concepts overlap");
  if (evaluation.evidence_ids.some((id) => !allowedEvidence.has(id))) throw new RoundEvaluationBoundaryError("evidence ID is outside this phase");
  for (const candidate of evaluation.review_candidates) {
    if (!missing.includes(candidate.concept_id)) throw new RoundEvaluationBoundaryError("review candidate is not a missed concept");
    if (candidate.evidence_ids.some((id) => !allowedEvidence.has(id))) throw new RoundEvaluationBoundaryError("review candidate evidence is outside this phase");
    const conceptEvidence = new Set(ROUND_CONCEPTS[candidate.concept_id].evidenceIds);
    if (candidate.evidence_ids.some((id) => !conceptEvidence.has(id))) throw new RoundEvaluationBoundaryError("review candidate evidence does not support its concept");
  }
  return {
    ...evaluation,
    recognized_concepts: recognized,
    missing_concepts: missing,
    evidence_ids: unique(evaluation.evidence_ids),
    action_tags: unique(evaluation.action_tags),
    review_candidates: dedupeCandidates(evaluation.review_candidates),
  };
}

export function determineNextPhase(current: RoundPhaseId, evaluation: RoundEvaluation): RoundPhaseId | null {
  switch (current) {
    case "initial-assessment":
      return evaluation.action_tags.includes("premature_antithrombotic")
        || !evaluation.recognized_concepts.includes("consider_aortic_dissection")
        ? "safety-pause"
        : "diagnostic-discrimination";
    case "safety-pause": return "diagnostic-discrimination";
    case "diagnostic-discrimination": return "immediate-management";
    case "immediate-management": return "synthesis";
    case "synthesis": return null;
  }
}

export function calculateRiskDelta(evaluation: RoundEvaluation, phase: RoundPhase): number {
  const recognizedExpected = evaluation.recognized_concepts.filter((id) => phase.expectedConceptIds.includes(id)).length;
  const raw = evaluation.missing_concepts.length * 6
    + evaluation.unsafe_assumptions.length * 14
    + evaluation.unsupported_claims.length * 4
    - recognizedExpected * 5;
  return Math.max(-40, Math.min(40, raw));
}

function materializeReviewCandidates(evaluation: RoundEvaluation, phase: RoundPhase): RoundReviewCandidate[] {
  return evaluation.review_candidates.slice(0, 3).flatMap((suggestion) => {
    if (!phase.expectedConceptIds.includes(suggestion.concept_id)) return [];
    const concept = ROUND_CONCEPTS[suggestion.concept_id];
    const evidence = evidenceForIds(suggestion.evidence_ids);
    if (evidence.length === 0) return [];
    return [{
      id: `round-review-${suggestion.concept_id}`,
      conceptId: suggestion.concept_id,
      conceptLabel: concept.label,
      type: concept.review.type,
      prompt: concept.review.prompt,
      answer: concept.review.answer,
      explanation: concept.review.explanation,
      rationale: suggestion.rationale,
      evidence,
    }];
  });
}

function createSafetyIdentifier(sessionId: string): string {
  return `round_${createHash("sha256").update(sessionId).digest("hex").slice(0, 32)}`;
}

function dedupeCandidates(candidates: RoundEvaluation["review_candidates"]): RoundEvaluation["review_candidates"] {
  const seen = new Set<RoundConceptId>();
  return candidates.filter((candidate) => {
    if (seen.has(candidate.concept_id)) return false;
    seen.add(candidate.concept_id);
    return true;
  });
}

function unique<T extends string>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

export class RoundEvaluationBoundaryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RoundEvaluationBoundaryError";
  }
}
