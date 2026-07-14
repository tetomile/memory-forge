import { describe, expect, it } from "vitest";
import { deterministicMedicalBackfillForCategory } from "@/features/medical-taxonomy/backfill";
import {
  MEDICAL_TAXONOMY_VERSION,
  medicalTaxonomyCodes,
  medicalTaxonomyTerms,
} from "@/features/medical-taxonomy/definitions";
import { matchesMedicalTaxonomyFilter } from "@/features/medical-taxonomy/filter";
import { medicalTaxonomyPriorityWeight } from "@/features/medical-taxonomy/prescription";
import { knowledgeItemTaxonomyAssignmentSchema, medicalTaxonomyTermSchema } from "@/features/medical-taxonomy/schema";

describe("versioned medical taxonomy", () => {
  it("has exactly the 63 medical-v1 terms across the five stable dimensions", () => {
    expect(MEDICAL_TAXONOMY_VERSION).toBe("medical-v1");
    expect(medicalTaxonomyTerms).toHaveLength(63);
    expect(Object.fromEntries(Object.entries(medicalTaxonomyCodes).map(([key, value]) => [key, value.length]))).toEqual({
      discipline: 8, organ_system: 20, knowledge_kind: 22, clinical_task: 8, exam_relevance: 5,
    });
    expect(new Set(medicalTaxonomyTerms.map((term) => `${term.dimension}:${term.code}`)).size).toBe(63);
  });

  it("validates terms and assignments without accepting free-form values", () => {
    expect(medicalTaxonomyTermSchema.safeParse(term("knowledge_kind", "definition")).success).toBe(true);
    expect(medicalTaxonomyTermSchema.safeParse(term("knowledge_kind", "invented_content")).success).toBe(false);
    expect(knowledgeItemTaxonomyAssignmentSchema.safeParse(assignment("item-a", "knowledge_kind", "definition")).success).toBe(true);
  });

  it("backfills only safe legacy category mappings and marks ambiguous mappings suggested", () => {
    expect(deterministicMedicalBackfillForCategory("definition")).toEqual({ code: "definition", reviewStatus: "confirmed", confidence: 1 });
    expect(deterministicMedicalBackfillForCategory("mechanism")).toEqual({ code: "mechanism_pathophysiology", reviewStatus: "confirmed", confidence: 1 });
    expect(deterministicMedicalBackfillForCategory("cause")).toMatchObject({ code: "etiology_risk_factor", reviewStatus: "suggested" });
    expect(deterministicMedicalBackfillForCategory("number")).toMatchObject({ code: "numeric_threshold", reviewStatus: "suggested" });
    expect(deterministicMedicalBackfillForCategory("feature")).toBeNull();
  });

  it("uses OR within a dimension, AND across dimensions, and supports unclassified", () => {
    const assignments = [
      assignment("item-a", "organ_system", "cardiovascular"),
      assignment("item-a", "knowledge_kind", "definition"),
    ];
    expect(matchesMedicalTaxonomyFilter(itemId("item-a"), assignments, { organSystem: ["cardiovascular", "respiratory"], knowledgeKind: ["definition"], clinicalTask: [], reviewStatus: [], unclassified: false })).toBe(true);
    expect(matchesMedicalTaxonomyFilter(itemId("item-a"), assignments, { organSystem: ["cardiovascular"], knowledgeKind: ["procedure"], clinicalTask: [], reviewStatus: [], unclassified: false })).toBe(false);
    expect(matchesMedicalTaxonomyFilter(itemId("item-b"), assignments, { organSystem: [], knowledgeKind: [], clinicalTask: [], reviewStatus: [], unclassified: true })).toBe(true);
  });

  it("prioritizes only confirmed or deterministic suggested taxonomy for medical new items", () => {
    const profile = { learningMode: "medicine", examType: "cbt" } as const;
    expect(medicalTaxonomyPriorityWeight([signal("definition", "confirmed", "user")], profile)).toEqual({ hasEffectiveTaxonomy: true, weight: 12 });
    expect(medicalTaxonomyPriorityWeight([signal("definition", "suggested", "generation")], profile)).toEqual({ hasEffectiveTaxonomy: false, weight: 0 });
    expect(medicalTaxonomyPriorityWeight([signal("numeric_threshold", "suggested", "deterministic_backfill")], profile)).toEqual({ hasEffectiveTaxonomy: true, weight: 12 });
    expect(medicalTaxonomyPriorityWeight([signal("definition", "confirmed", "user")], { learningMode: "general", examType: "cbt" })).toEqual({ hasEffectiveTaxonomy: false, weight: 0 });
  });
});

function itemId(value: string): string { return value === "item-a" ? "00000000-0000-4000-8000-000000000001" : "00000000-0000-4000-8000-000000000002"; }
function term(dimension: "organ_system" | "knowledge_kind", code: "cardiovascular" | "definition" | "procedure" | "invented_content") {
  return { id: "10000000-0000-4000-8000-000000000001", taxonomyVersion: MEDICAL_TAXONOMY_VERSION, dimension, code, parentTermId: null, labelJa: "分類", labelEn: "Term", description: "", sortOrder: 1, isActive: true };
}
function assignment(item: "item-a" | "item-b", dimension: "organ_system" | "knowledge_kind", code: "cardiovascular" | "definition" | "procedure") {
  return knowledgeItemTaxonomyAssignmentSchema.parse({ id: crypto.randomUUID(), knowledgeItemId: itemId(item), taxonomyTermId: crypto.randomUUID(), assignmentRole: "primary", assignmentSource: "user", reviewStatus: "confirmed", confidence: 1, classifierVersion: "user:manual-v1", createdAt: "2026-07-14T00:00:00.000Z", updatedAt: "2026-07-14T00:00:00.000Z", term: term(dimension, code) });
}
function signal(code: string, reviewStatus: "suggested" | "confirmed", assignmentSource: "deterministic_backfill" | "generation" | "user") { return { taxonomyVersion: MEDICAL_TAXONOMY_VERSION, dimension: "knowledge_kind" as const, code, reviewStatus, assignmentSource }; }
