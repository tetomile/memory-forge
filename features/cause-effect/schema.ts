import { z } from "zod";

export const CAUSE_EFFECT_SCHEMA_VERSION = "cause-effect-v1" as const;
export const GENERATION_PROVENANCE_SCHEMA_VERSION = "generation-provenance-v1" as const;

export const causeEffectDirectionSchema = z.enum(["cause_to_effect", "effect_to_cause"]);

export const generationProvenanceSchema = z.object({
  schemaVersion: z.literal(GENERATION_PROVENANCE_SCHEMA_VERSION),
  providerId: z.string().trim().min(1).max(80),
  modelId: z.string().trim().min(1).max(120),
  promptVersion: z.string().trim().min(1).max(80),
  routerVersion: z.string().trim().min(1).max(80).nullable(),
  routeDecisionId: z.uuid().nullable(),
}).strict();

export const causeEffectFieldsSchema = z.object({
  schemaVersion: z.literal(CAUSE_EFFECT_SCHEMA_VERSION),
  direction: causeEffectDirectionSchema,
  cause: z.string().trim().min(1).max(1000),
  effect: z.string().trim().min(1).max(1000),
  generationProvenance: generationProvenanceSchema,
}).strict();

export type CauseEffectDirection = z.infer<typeof causeEffectDirectionSchema>;
export type GenerationProvenance = z.infer<typeof generationProvenanceSchema>;
