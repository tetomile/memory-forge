import { z } from "zod";
import { getPromptRegistryEntry, promptRegistryEntries } from "@/features/generation-versioning/prompt-registry";
import type { LearningObjectType } from "@/features/learning/schema";

export const LEGACY_GENERATION_PROVENANCE_SCHEMA_VERSION = "generation-provenance-v1" as const;
export const GENERATION_PROVENANCE_SCHEMA_VERSION = "generation-provenance-v2" as const;

const legacyGenerationProvenanceSchema = z.object({
  schemaVersion: z.literal(LEGACY_GENERATION_PROVENANCE_SCHEMA_VERSION),
  providerId: z.string().trim().min(1).max(80),
  modelId: z.string().trim().min(1).max(120),
  promptVersion: z.string().trim().min(1).max(80),
  routerVersion: z.string().trim().min(1).max(80).nullable(),
  routeDecisionId: z.uuid().nullable(),
}).strict();

const promptKeys = promptRegistryEntries.map((entry) => entry.promptKey) as [string, ...string[]];
const promptVersions = promptRegistryEntries.map((entry) => entry.promptVersion) as [string, ...string[]];
const outputSchemaVersions = ["learning-object-v1", "cause-effect-v1", "compare-contrast-v1"] as const;

export const generationVersionSnapshotSchema = z.object({
  schemaVersion: z.literal(GENERATION_PROVENANCE_SCHEMA_VERSION),
  provider: z.string().trim().min(1).max(80),
  model: z.string().trim().min(1).max(120),
  promptKey: z.enum(promptKeys),
  promptVersion: z.enum(promptVersions),
  promptTemplateHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  routerVersion: z.string().trim().min(1).max(80).nullable(),
  taxonomyVersion: z.string().trim().min(1).max(80).nullable(),
  learningObjectSchemaVersion: z.enum(outputSchemaVersions),
  groundingVersion: z.number().int().nonnegative(),
  generationStatus: z.literal("completed"),
  routeDecisionId: z.uuid().nullable(),
}).strict().superRefine((value, context) => {
  const registryEntry = promptRegistryEntries.find((entry) => entry.promptKey === value.promptKey);
  if (!registryEntry
    || registryEntry.promptVersion !== value.promptVersion
    || registryEntry.templateHash !== value.promptTemplateHash
    || registryEntry.outputSchemaVersion !== value.learningObjectSchemaVersion) {
    context.addIssue({ code: "custom", path: ["promptKey"], message: "Prompt registry snapshot is inconsistent" });
  }
});

export const generationProvenanceSchema = z.discriminatedUnion("schemaVersion", [
  legacyGenerationProvenanceSchema,
  generationVersionSnapshotSchema,
]);

export type GenerationProvenance = z.infer<typeof generationProvenanceSchema>;
export type GenerationVersionSnapshot = z.infer<typeof generationVersionSnapshotSchema>;

export type GenerationVersionContext = {
  provider: string;
  model: string;
  routerVersion: string | null;
  taxonomyVersion: string | null;
  routeDecisionId: string | null;
};

export function createGenerationVersionSnapshot(
  questionType: LearningObjectType,
  context: GenerationVersionContext,
): GenerationVersionSnapshot {
  const entry = getPromptRegistryEntry(questionType);
  return generationVersionSnapshotSchema.parse({
    schemaVersion: GENERATION_PROVENANCE_SCHEMA_VERSION,
    provider: context.provider,
    model: context.model,
    promptKey: entry.promptKey,
    promptVersion: entry.promptVersion,
    promptTemplateHash: entry.templateHash,
    routerVersion: context.routerVersion,
    taxonomyVersion: context.taxonomyVersion,
    learningObjectSchemaVersion: entry.outputSchemaVersion,
    groundingVersion: 0,
    generationStatus: "completed",
    routeDecisionId: context.routeDecisionId,
  });
}

export function isGenerationVersionSnapshot(value: GenerationProvenance): value is GenerationVersionSnapshot {
  return value.schemaVersion === GENERATION_PROVENANCE_SCHEMA_VERSION;
}
