import { z } from "zod";
import {
  GENERATION_PROVENANCE_SCHEMA_VERSION,
  generationProvenanceSchema,
  type GenerationProvenance,
} from "@/features/generation-versioning/schema";

export const CAUSE_EFFECT_SCHEMA_VERSION = "cause-effect-v1" as const;

export const causeEffectDirectionSchema = z.enum(["cause_to_effect", "effect_to_cause"]);

export { GENERATION_PROVENANCE_SCHEMA_VERSION, generationProvenanceSchema };

export const causeEffectFieldsSchema = z.object({
  schemaVersion: z.literal(CAUSE_EFFECT_SCHEMA_VERSION),
  direction: causeEffectDirectionSchema,
  cause: z.string().trim().min(1).max(1000),
  effect: z.string().trim().min(1).max(1000),
  generationProvenance: generationProvenanceSchema,
}).strict();

export type CauseEffectDirection = z.infer<typeof causeEffectDirectionSchema>;
export type { GenerationProvenance };
