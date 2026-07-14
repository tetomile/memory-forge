import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { promptRegistryEntries } from "@/features/generation-versioning/prompt-registry";
import {
  GENERATION_PROVENANCE_SCHEMA_VERSION,
  createGenerationVersionSnapshot,
  generationProvenanceSchema,
} from "@/features/generation-versioning/schema";

const migration = readFileSync(
  new URL("../../supabase/migrations/20260714240000_phase6_minimal_generation_versioning.sql", import.meta.url),
  "utf8",
);

describe("minimal generation version tracking", () => {
  it("registers each supported question type with a reproducible template hash", () => {
    expect(promptRegistryEntries.map((entry) => entry.promptKey)).toEqual([
      "atomic-qa-v1", "cloze-v1", "cause-effect-v1", "compare-contrast-v1",
    ]);
    for (const entry of promptRegistryEntries) {
      expect(entry.templateHash).toBe(`sha256:${createHash("sha256").update(entry.template).digest("hex")}`);
      expect(entry.promptVersion).toBe(entry.promptKey);
    }
  });

  it.each([
    ["atomic_qa", "atomic-qa-v1", "learning-object-v1"],
    ["cloze", "cloze-v1", "learning-object-v1"],
    ["cause_effect", "cause-effect-v1", "cause-effect-v1"],
    ["compare_contrast", "compare-contrast-v1", "compare-contrast-v1"],
  ] as const)("snapshots version data for %s", (questionType, promptKey, schemaVersion) => {
    const snapshot = createGenerationVersionSnapshot(questionType, {
      provider: "fake-provider",
      model: "fake-model-v1",
      routerVersion: "question-router-v3",
      taxonomyVersion: "medical-v1",
      routeDecisionId: "90000000-0000-4000-8000-000000000001",
    });
    expect(snapshot).toMatchObject({
      schemaVersion: GENERATION_PROVENANCE_SCHEMA_VERSION,
      provider: "fake-provider",
      model: "fake-model-v1",
      promptKey,
      promptVersion: promptKey,
      learningObjectSchemaVersion: schemaVersion,
      groundingVersion: 0,
      generationStatus: "completed",
    });
  });

  it("rejects a prompt key, version, hash, or output schema combination outside the registry", () => {
    const valid = createGenerationVersionSnapshot("atomic_qa", {
      provider: "fake-provider", model: "fake-model-v1", routerVersion: null, taxonomyVersion: null, routeDecisionId: null,
    });
    expect(generationProvenanceSchema.safeParse({ ...valid, promptTemplateHash: "sha256:0000000000000000000000000000000000000000000000000000000000000000" }).success).toBe(false);
    expect(generationProvenanceSchema.safeParse({ ...valid, learningObjectSchemaVersion: "cause-effect-v1" }).success).toBe(false);
  });

  it("keeps the historical v1 provenance readable while the database protects saved snapshots", () => {
    expect(generationProvenanceSchema.safeParse({
      schemaVersion: "generation-provenance-v1", providerId: "legacy", modelId: "legacy", promptVersion: "learning-object-v1", routerVersion: null, routeDecisionId: null,
    }).success).toBe(true);
    expect(migration).toContain("generation-provenance-v2");
    expect(migration).toContain("protect_generation_provenance_snapshot_trigger");
    expect(migration).toContain("Generation provenance is immutable once a Learning Object is saved");
  });
});
