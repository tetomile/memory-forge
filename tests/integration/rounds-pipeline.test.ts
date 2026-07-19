import { describe, expect, it } from "vitest";
import { evaluateRoundTurn } from "@/features/rounds/engine";
import type { RoundsEvaluationProvider } from "@/features/rounds/provider";

describe("Rounds evaluation pipeline", () => {
  it("validates provider output, materializes a grounded candidate, and keeps branch control in code", async () => {
    const provider: RoundsEvaluationProvider = {
      async evaluate() {
        return {
          mode: "live",
          model: "gpt-5.6-sol",
          evaluation: {
            recognized_concepts: ["measure_serial_troponin"],
            missing_concepts: ["order_ct_aorta"],
            unsafe_assumptions: [],
            unsupported_claims: [],
            evidence_ids: ["CP-01"],
            action_tags: ["orders_troponin"],
            confidence: 0.91,
            feedback: "ACS assessment continues, but the aortic anatomy is unresolved.",
            review_candidates: [{
              concept_id: "order_ct_aorta",
              rationale: "The discriminating aortic imaging step was missing.",
              evidence_ids: ["AAS-02"],
            }],
          },
        };
      },
    };
    const result = await evaluateRoundTurn({
      phaseId: "diagnostic-discrimination",
      answer: "Continue troponin testing.",
      sessionId: "00000000-0000-4000-8000-000000000003",
      modeRequested: "live",
      provider,
    });
    expect(result.nextPhase?.id).toBe("immediate-management");
    expect(result.reviewCandidates).toHaveLength(1);
    expect(result.reviewCandidates[0]).toMatchObject({ conceptId: "order_ct_aorta", type: "atomic_qa" });
    expect(result.reviewCandidates[0]?.evidence.map((item) => item.id)).toEqual(["AAS-02"]);
    expect(result.reviewCandidates[0]?.answer).toBe("CT angiography of the aorta");
  });
});
