import type { KnowledgeItemTaxonomyAssignment, MedicalTaxonomyFilter } from "@/features/medical-taxonomy/schema";

export function isEffectiveMedicalTaxonomyAssignment(assignment: KnowledgeItemTaxonomyAssignment): boolean {
  return assignment.reviewStatus !== "rejected" && assignment.term.isActive;
}

export function matchesMedicalTaxonomyFilter(
  knowledgeItemId: string,
  assignments: readonly KnowledgeItemTaxonomyAssignment[],
  filter: MedicalTaxonomyFilter,
): boolean {
  const own = assignments.filter((assignment) => assignment.knowledgeItemId === knowledgeItemId && isEffectiveMedicalTaxonomyAssignment(assignment));
  if (filter.unclassified && own.length > 0) return false;
  const matchesDimension = (dimension: KnowledgeItemTaxonomyAssignment["term"]["dimension"], codes: readonly string[]) =>
    codes.length === 0 || own.some((assignment) => assignment.term.dimension === dimension && codes.includes(assignment.term.code));
  return matchesDimension("organ_system", filter.organSystem)
    && matchesDimension("knowledge_kind", filter.knowledgeKind)
    && matchesDimension("clinical_task", filter.clinicalTask)
    && (filter.reviewStatus.length === 0 || own.some((assignment) => filter.reviewStatus.includes(assignment.reviewStatus)));
}
