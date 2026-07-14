import { describe, expect, it } from "vitest";
import { MEDICAL_GENERATION_BENCHMARK_VERSION, medicalGenerationBenchmarkCases, runMedicalGenerationBenchmark } from "@/features/medical-benchmark/benchmark";
import baseline from "@/tests/fixtures/medical-generation-benchmark-v1.baseline.json";

describe("medical generation benchmark", () => {
  it("runs the original deterministic v1 suite without external API calls", async () => {
    const report = await runMedicalGenerationBenchmark();
    console.log(JSON.stringify({
      version: report.version, total: report.total, passed: report.passed, failed: report.failed,
      pass_rate: report.passRate, route_accuracy: report.routeAccuracy, fallback_accuracy: report.fallbackAccuracy,
      schema_validity_rate: report.schemaValidityRate, grounding_pass_rate: report.groundingPassRate,
      failures: report.cases.filter((entry) => !entry.passed).map((entry) => ({ case_id: entry.caseId, failure_codes: entry.failureCodes })),
    }));
    expect(MEDICAL_GENERATION_BENCHMARK_VERSION).toBe("medical-generation-benchmark-v1");
    expect(medicalGenerationBenchmarkCases).toHaveLength(24);
    expect(report).toMatchObject({ total: 24, passed: 24, failed: 0, passRate: 1, routeAccuracy: 1, fallbackAccuracy: 1, schemaValidityRate: 1, groundingPassRate: 1, failureCodes: {} });
    expect(report.cases.map((entry) => ({ case_id: entry.caseId, status: entry.passed ? "passed" : "failed", failure_codes: entry.failureCodes }))).toEqual(baseline.cases);
  });
});
