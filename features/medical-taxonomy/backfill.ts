import type { KnowledgeCategory } from "@/features/knowledge/types";
import type { MedicalTaxonomyCode } from "@/features/medical-taxonomy/definitions";

export type DeterministicMedicalBackfill = {
  code: MedicalTaxonomyCode;
  reviewStatus: "suggested" | "confirmed";
  confidence: number;
};

const mappings: Partial<Record<KnowledgeCategory, DeterministicMedicalBackfill>> = {
  definition: { code: "definition", reviewStatus: "confirmed", confidence: 1 },
  mechanism: { code: "mechanism_pathophysiology", reviewStatus: "confirmed", confidence: 1 },
  cause: { code: "etiology_risk_factor", reviewStatus: "suggested", confidence: 0.75 },
  number: { code: "numeric_threshold", reviewStatus: "suggested", confidence: 0.65 },
};

export function deterministicMedicalBackfillForCategory(category: KnowledgeCategory): DeterministicMedicalBackfill | null {
  return mappings[category] ?? null;
}
