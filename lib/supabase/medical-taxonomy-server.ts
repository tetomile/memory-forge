import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MEDICAL_TAXONOMY_VERSION } from "@/features/medical-taxonomy/definitions";
import {
  knowledgeItemTaxonomyAssignmentSchema,
  medicalTaxonomyTermSchema,
  type KnowledgeItemTaxonomyAssignment,
  type MedicalTaxonomyTerm,
} from "@/features/medical-taxonomy/schema";

const termRowSchema = z.object({
  id: z.uuid(), taxonomy_version: z.string(), dimension: z.string(), code: z.string(),
  parent_term_id: z.uuid().nullable(), label_ja: z.string(), label_en: z.string(),
  description: z.string(), sort_order: z.number().int(), is_active: z.boolean(),
});
const assignmentRowSchema = z.object({
  id: z.uuid(), knowledge_item_id: z.uuid(), taxonomy_term_id: z.uuid(),
  assignment_role: z.string(), assignment_source: z.string(), review_status: z.string(),
  confidence: z.number().nullable(), classifier_version: z.string().nullable(),
  created_at: z.string(), updated_at: z.string(), term: termRowSchema,
});
const rpcIdSchema = z.uuid();
const backfillResultSchema = z.object({ taxonomyVersion: z.literal(MEDICAL_TAXONOMY_VERSION), insertedCount: z.number().int().nonnegative() });
export const medicalTaxonomySummarySchema = z.object({
  classifiedCount: z.number().int().nonnegative(),
  unclassifiedCount: z.number().int().nonnegative(),
  suggestedPendingCount: z.number().int().nonnegative(),
  organSystemCounts: z.record(z.string(), z.number().int().nonnegative()),
  knowledgeKindCounts: z.record(z.string(), z.number().int().nonnegative()),
});

const TERM_SELECT = "id, taxonomy_version, dimension, code, parent_term_id, label_ja, label_en, description, sort_order, is_active";
const ASSIGNMENT_SELECT = `id, knowledge_item_id, taxonomy_term_id, assignment_role, assignment_source, review_status, confidence, classifier_version, created_at, updated_at, term:medical_taxonomy_terms!knowledge_item_taxonomy_assignments_taxonomy_term_id_fkey(${TERM_SELECT})`;

export async function listMedicalTaxonomyTerms(supabase: SupabaseClient): Promise<MedicalTaxonomyTerm[]> {
  const { data, error } = await supabase.from("medical_taxonomy_terms").select(TERM_SELECT)
    .eq("taxonomy_version", MEDICAL_TAXONOMY_VERSION).eq("is_active", true)
    .order("dimension").order("sort_order");
  if (error) throw new Error(`医学分類用語を取得できませんでした: ${error.message}`);
  const parsed = z.array(termRowSchema).safeParse(data as unknown);
  if (!parsed.success) throw new Error("医学分類用語の形式が不正です");
  return parsed.data.map(mapTerm);
}

export async function listMedicalTaxonomyAssignments(input: {
  supabase: SupabaseClient;
  courseId?: string | undefined;
  knowledgeItemId?: string | undefined;
}): Promise<KnowledgeItemTaxonomyAssignment[]> {
  let knowledgeItemIds: string[] | null = null;
  if (input.courseId) {
    const { data, error } = await input.supabase.from("knowledge_items").select("id").eq("course_id", input.courseId).neq("status", "deleted");
    if (error) throw new Error(`Knowledge Itemを取得できませんでした: ${error.message}`);
    const parsed = z.array(z.object({ id: z.uuid() })).safeParse(data as unknown);
    if (!parsed.success) throw new Error("Knowledge Itemの形式が不正です");
    knowledgeItemIds = parsed.data.map((row) => row.id);
    if (knowledgeItemIds.length === 0) return [];
  }
  let query = input.supabase.from("knowledge_item_taxonomy_assignments").select(ASSIGNMENT_SELECT);
  if (knowledgeItemIds) query = query.in("knowledge_item_id", knowledgeItemIds);
  if (input.knowledgeItemId) query = query.eq("knowledge_item_id", input.knowledgeItemId);
  const { data, error } = await query.order("created_at");
  if (error) throw new Error(`医学分類を取得できませんでした: ${error.message}`);
  const parsed = z.array(assignmentRowSchema).safeParse(data as unknown);
  if (!parsed.success) throw new Error("医学分類の形式が不正です");
  return parsed.data.map(mapAssignment);
}

export async function addMedicalTaxonomyAssignment(input: {
  supabase: SupabaseClient;
  knowledgeItemId: string;
  taxonomyTermId: string;
  assignmentRole: "primary" | "secondary";
  replacePrimary: boolean;
}): Promise<KnowledgeItemTaxonomyAssignment> {
  const { data, error } = await input.supabase.rpc("upsert_own_medical_taxonomy_assignment", {
    p_knowledge_item_id: input.knowledgeItemId,
    p_taxonomy_term_id: input.taxonomyTermId,
    p_assignment_role: input.assignmentRole,
    p_replace_primary: input.replacePrimary,
  });
  if (error) throw new Error(`医学分類を保存できませんでした: ${error.message}`);
  const id = rpcIdSchema.safeParse(data as unknown);
  if (!id.success) throw new Error("医学分類の保存結果が不正です");
  return requireAssignment(input.supabase, id.data);
}

export async function reviewMedicalTaxonomyAssignment(input: {
  supabase: SupabaseClient;
  assignmentId: string;
  reviewStatus: "confirmed" | "rejected";
}): Promise<KnowledgeItemTaxonomyAssignment> {
  const { data, error } = await input.supabase.rpc("review_own_medical_taxonomy_assignment", {
    p_assignment_id: input.assignmentId,
    p_review_status: input.reviewStatus,
  });
  if (error) throw new Error(`医学分類を確認できませんでした: ${error.message}`);
  const id = rpcIdSchema.safeParse(data as unknown);
  if (!id.success) throw new Error("医学分類の確認結果が不正です");
  return requireAssignment(input.supabase, id.data);
}

export async function deleteMedicalTaxonomyAssignment(supabase: SupabaseClient, assignmentId: string): Promise<void> {
  const { data, error } = await supabase.rpc("delete_own_medical_taxonomy_assignment", { p_assignment_id: assignmentId });
  if (error) throw new Error(`医学分類を削除できませんでした: ${error.message}`);
  if (!rpcIdSchema.safeParse(data as unknown).success) throw new Error("医学分類の削除結果が不正です");
}

export async function backfillMedicalTaxonomy(supabase: SupabaseClient): Promise<z.infer<typeof backfillResultSchema>> {
  const { data, error } = await supabase.rpc("backfill_own_medical_taxonomy_assignments");
  if (error) throw new Error(`既存分類を移行できませんでした: ${error.message}`);
  const parsed = backfillResultSchema.safeParse(data as unknown);
  if (!parsed.success) throw new Error("既存分類の移行結果が不正です");
  return parsed.data;
}

export async function getMedicalTaxonomySummary(supabase: SupabaseClient, courseId: string) {
  const { data, error } = await supabase.rpc("get_own_medical_taxonomy_summary", { p_course_id: courseId });
  if (error) throw new Error(`医学分類の集計を取得できませんでした: ${error.message}`);
  const parsed = medicalTaxonomySummarySchema.safeParse(data as unknown);
  if (!parsed.success) throw new Error("医学分類の集計形式が不正です");
  return parsed.data;
}

async function requireAssignment(supabase: SupabaseClient, assignmentId: string): Promise<KnowledgeItemTaxonomyAssignment> {
  const { data, error } = await supabase.from("knowledge_item_taxonomy_assignments").select(ASSIGNMENT_SELECT).eq("id", assignmentId).maybeSingle();
  if (error) throw new Error(`医学分類を再取得できませんでした: ${error.message}`);
  const parsed = assignmentRowSchema.safeParse(data as unknown);
  if (!parsed.success) throw new Error("医学分類を再取得できませんでした");
  return mapAssignment(parsed.data);
}

function mapTerm(row: z.infer<typeof termRowSchema>): MedicalTaxonomyTerm {
  return medicalTaxonomyTermSchema.parse({
    id: row.id, taxonomyVersion: row.taxonomy_version, dimension: row.dimension, code: row.code,
    parentTermId: row.parent_term_id, labelJa: row.label_ja, labelEn: row.label_en,
    description: row.description, sortOrder: row.sort_order, isActive: row.is_active,
  });
}

function mapAssignment(row: z.infer<typeof assignmentRowSchema>): KnowledgeItemTaxonomyAssignment {
  return knowledgeItemTaxonomyAssignmentSchema.parse({
    id: row.id, knowledgeItemId: row.knowledge_item_id, taxonomyTermId: row.taxonomy_term_id,
    assignmentRole: row.assignment_role, assignmentSource: row.assignment_source, reviewStatus: row.review_status,
    confidence: row.confidence, classifierVersion: row.classifier_version,
    createdAt: row.created_at, updatedAt: row.updated_at, term: mapTerm(row.term),
  });
}
