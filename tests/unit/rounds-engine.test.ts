import { describe, expect, it } from "vitest";
import { FixtureRoundsEvaluationProvider } from "@/features/rounds/fallback-provider";
import { calculateRiskDelta, determineNextPhase, evaluateRoundTurn, validateEvaluationForPhase } from "@/features/rounds/engine";
import { getRoundPhase, localizeRoundPhase, ROUND_PHASES } from "@/features/rounds/case";
import { scheduleApprovedRoundCandidates } from "@/features/rounds/local-fsrs";
import type { RoundEvaluation, RoundReviewCandidate } from "@/features/rounds/schema";

describe("Rounds deterministic engine", () => {
  it("branches directly to diagnostic discrimination when aortic dissection is recognized", async () => {
    const result = await evaluateRoundTurn({
      phaseId: "initial-assessment",
      answer: "I would consider aortic dissection and ACS, compare both arm pulses, and obtain a 12-lead ECG.",
      sessionId: "00000000-0000-4000-8000-000000000001",
      modeRequested: "fallback",
      provider: new FixtureRoundsEvaluationProvider(),
    });
    expect(result.modeUsed).toBe("fallback");
    expect(result.recognized.map((item) => item.id)).toEqual(expect.arrayContaining([
      "consider_aortic_dissection", "consider_acs", "assess_pulse_bp_difference", "obtain_12_lead_ecg",
    ]));
    expect(result.nextPhase?.id).toBe("diagnostic-discrimination");
    expect(result.evidence.every((item) => ["AAS-01", "CP-01"].includes(item.id))).toBe(true);
  });

  it("uses the safety-pause branch for ACS anchoring and premature antithrombotic treatment", async () => {
    const result = await evaluateRoundTurn({
      phaseId: "initial-assessment",
      answer: "This is ACS. Give heparin immediately and obtain an ECG.",
      sessionId: "00000000-0000-4000-8000-000000000002",
      modeRequested: "fallback",
      provider: new FixtureRoundsEvaluationProvider(),
    });
    expect(result.evaluation.action_tags).toContain("premature_antithrombotic");
    expect(result.evaluation.unsafe_assumptions).toHaveLength(1);
    expect(result.nextPhase?.id).toBe("safety-pause");
    expect(result.riskDelta).toBeGreaterThan(0);
  });

  it("keeps the English demo path aligned with the existing phase rubric", async () => {
    const provider = new FixtureRoundsEvaluationProvider();
    const expectedMissing = {
      "initial-assessment": ["consider_aortic_dissection", "assess_pulse_bp_difference"],
      "safety-pause": ["assess_pulse_bp_difference"],
      "diagnostic-discrimination": [],
      "immediate-management": [],
      synthesis: [],
    } as const;
    for (const phase of Object.values(ROUND_PHASES)) {
      const result = await provider.evaluate({
        phase,
        answer: phase.demoAnswer,
        safetyIdentifier: "rounds-demo-answer-test",
      });
      expect(result.evaluation.missing_concepts, phase.id).toEqual(expectedMissing[phase.id]);
      expect(result.evaluation.evidence_ids.length, phase.id).toBeGreaterThan(0);
    }
  });

  it("keeps the Japanese demo path on the same fixed rubric and returns Japanese fallback feedback", async () => {
    const provider = new FixtureRoundsEvaluationProvider("ja");
    const initialPhase = getRoundPhase("initial-assessment");
    const localizedPhase = { ...initialPhase, ...localizeRoundPhase(initialPhase, "ja") };
    const result = await provider.evaluate({
      phase: localizedPhase,
      answer: localizedPhase.demoAnswer,
      safetyIdentifier: "rounds-japanese-demo-answer-test",
    });
    expect(result.evaluation.recognized_concepts).toEqual(expect.arrayContaining(["consider_acs", "obtain_12_lead_ecg"]));
    expect(result.evaluation.missing_concepts).toEqual(expect.arrayContaining(["consider_aortic_dissection", "assess_pulse_bp_difference"]));
    expect(result.evaluation.feedback).toContain("時間依存性");
  });

  it("rejects evidence and concepts outside the active phase", () => {
    const phase = getRoundPhase("initial-assessment");
    expect(() => validateEvaluationForPhase({
      recognized_concepts: ["urgent_surgical_consult"],
      missing_concepts: [],
      unsafe_assumptions: [],
      unsupported_claims: [],
      evidence_ids: ["AAS-04"],
      action_tags: [],
      confidence: 0.8,
      feedback: "Invalid boundary fixture",
      review_candidates: [],
    }, phase)).toThrow(/outside this phase/);
  });

  it("keeps branching and risk calculation deterministic", () => {
    const evaluation: RoundEvaluation = {
      recognized_concepts: ["consider_aortic_dissection"],
      missing_concepts: ["consider_acs"],
      unsafe_assumptions: [],
      unsupported_claims: [],
      evidence_ids: ["AAS-01"],
      action_tags: ["names_aortic_dissection"],
      confidence: 0.9,
      feedback: "Grounded",
      review_candidates: [],
    };
    expect(determineNextPhase("initial-assessment", evaluation)).toBe("diagnostic-discrimination");
    expect(calculateRiskDelta(evaluation, getRoundPhase("initial-assessment"))).toBe(1);
  });

  it("schedules only the candidates passed after approval through the existing FSRS adapter", () => {
    const candidate = reviewCandidate();
    const scheduledAt = new Date("2026-07-19T00:00:00.000Z");
    const schedule = scheduleApprovedRoundCandidates([candidate], scheduledAt);
    expect(schedule).toHaveLength(1);
    expect(schedule[0]?.candidateId).toBe(candidate.id);
    expect(new Date(schedule[0]!.dueAt).getTime()).toBeGreaterThan(scheduledAt.getTime());
    expect(scheduleApprovedRoundCandidates([], scheduledAt)).toEqual([]);
  });
});

function reviewCandidate(): RoundReviewCandidate {
  return {
    id: "round-review-order_ct_aorta",
    conceptId: "order_ct_aorta",
    conceptLabel: "Chooses urgent CT aortic imaging",
    type: "atomic_qa",
    prompt: "Which imaging test?",
    answer: "CT angiography of the aorta",
    explanation: "It defines the aortic anatomy.",
    rationale: "The imaging action was missed.",
    evidence: [{
      id: "AAS-02",
      title: "Guideline",
      locator: "Imaging",
      excerpt: "CT is recommended.",
      url: "https://example.com/guideline",
    }],
  };
}
