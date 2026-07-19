import { describe, expect, it, vi } from "vitest";
import { getRoundPhase } from "@/features/rounds/case";
import { OpenAIRoundsEvaluationProvider, RoundsProviderError } from "@/features/rounds/provider";

describe("GPT-5.6 Rounds provider", () => {
  it("uses Responses strict Structured Outputs with bounded GPT-5.6 settings", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as unknown;
      expect(request).toMatchObject({
        model: "gpt-5.6-sol",
        store: false,
        reasoning: { effort: "low" },
        max_output_tokens: 900,
        text: { format: { type: "json_schema", name: "round_semantic_evaluation", strict: true } },
      });
      return responseWith(validEvaluation());
    });
    const provider = new OpenAIRoundsEvaluationProvider("test-key", "gpt-5.6-sol", fetcher);
    const result = await provider.evaluate({
      phase: getRoundPhase("diagnostic-discrimination"),
      answer: "Order CTA and continue serial troponin assessment.",
      safetyIdentifier: "round_test",
    });
    expect(result.mode).toBe("live");
    expect(result.model).toBe("gpt-5.6-sol");
    expect(result.evaluation.recognized_concepts).toEqual(["order_ct_aorta", "measure_serial_troponin"]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("fails closed when structured output is invalid", async () => {
    const fetcher = async (): Promise<Response> => responseWith({ recognized_concepts: ["invented"] });
    const provider = new OpenAIRoundsEvaluationProvider("test-key", "gpt-5.6-sol", fetcher);
    await expect(provider.evaluate({
      phase: getRoundPhase("diagnostic-discrimination"),
      answer: "CTA",
      safetyIdentifier: "round_test",
    })).rejects.toMatchObject({ name: "RoundsProviderError", code: "invalid_response" } satisfies Partial<RoundsProviderError>);
  });
});

function validEvaluation() {
  return {
    recognized_concepts: ["order_ct_aorta", "measure_serial_troponin"],
    missing_concepts: [],
    unsafe_assumptions: [],
    unsupported_claims: [],
    evidence_ids: ["AAS-02", "CP-01"],
    action_tags: ["orders_ct_aorta", "orders_troponin"],
    confidence: 0.94,
    feedback: "The response distinguishes anatomy while continuing ACS assessment.",
    review_candidates: [],
  };
}
function responseWith(output: unknown): Response {
  return new Response(JSON.stringify({
    status: "completed",
    model: "gpt-5.6-sol",
    error: null,
    incomplete_details: null,
    output: [{ content: [{ type: "output_text", text: JSON.stringify(output) }] }],
  }), { status: 200, headers: { "content-type": "application/json" } });
}
