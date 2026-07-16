import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migrationDirectory = new URL("../../supabase/migrations/", import.meta.url);
const migrationNames = readdirSync(migrationDirectory)
  .filter((name) => name.endsWith(".sql"))
  .sort();
const migrations = new Map(migrationNames.map((name) => [
  name,
  readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8"),
]));
const reviewRepository = readFileSync(
  new URL("../../lib/supabase/review-server.ts", import.meta.url),
  "utf8",
);

function migration(name: string): string {
  const source = migrations.get(name);
  if (!source) throw new Error(`Missing migration: ${name}`);
  return source;
}

describe("migration and RPC authorization manifest", () => {
  it("keeps the complete ordered migration set needed by a fresh local reset", () => {
    expect(migrationNames).toEqual([
      "20260710150000_initial_schema.sql",
      "20260711120000_phase2_pdf_pipeline.sql",
      "20260711160000_phase3_knowledge_pipeline.sql",
      "20260712120000_phase4_learning_objects.sql",
      "20260712150000_phase5_fsrs_review.sql",
      "20260713110000_phase6_course_study_profiles.sql",
      "20260713120000_phase6_course_study_profile_grants.sql",
      "20260713150000_phase6_grounding_quality.sql",
      "20260713160000_phase6_learning_object_feedback.sql",
      "20260713170000_phase6_daily_prescriptions.sql",
      "20260713180000_phase6_product_events.sql",
      "20260713190000_phase6_activation_onboarding.sql",
      "20260714200000_phase6_medical_taxonomy.sql",
      "20260714210000_phase6_question_type_router.sql",
      "20260714220000_phase6_cause_effect_learning_objects.sql",
      "20260714230000_phase6_compare_contrast_learning_objects.sql",
      "20260714240000_phase6_minimal_generation_versioning.sql",
      "20260715110000_phase6_automatic_medical_taxonomy.sql",
      "20260716110000_phase6_grounded_recall_repair.sql",
      "20260716120000_adaptive_recall_repair_types.sql",
      "20260716121000_adaptive_grounded_recall_repair.sql",
    ]);
  });

  it("keeps publicly executable mutation RPCs revoked from anon and constrained by RLS or ownership", () => {
    const phase2 = migration("20260711120000_phase2_pdf_pipeline.sql");
    const phase3 = migration("20260711160000_phase3_knowledge_pipeline.sql");
    const phase4 = migration("20260712120000_phase4_learning_objects.sql");

    expect(phase2).toContain("security invoker");
    expect(phase2).toContain("v_user_id uuid := auth.uid()");
    expect(phase2).toContain("Invalid storage path");
    expect(phase2).toContain("revoke all on function public.register_pdf_document");
    expect(phase2).toContain("revoke all on function public.start_pdf_processing_job");
    expect(phase2).toContain("grant execute on function public.register_pdf_document");
    expect(phase2).toContain("grant execute on function public.start_pdf_processing_job");
    expect(phase3).toContain("auth.uid() is null or not public.owns_document(p_document_id)");
    expect(phase3).toContain("revoke all on function public.register_knowledge_job");
    expect(phase3).toContain("revoke all on function public.start_knowledge_job");
    expect(phase4).toContain("auth.uid() is null or not public.owns_knowledge_item(p_knowledge_item_id)");
    expect(phase4).toContain("revoke all on function public.register_learning_object_job");
  });

  it("requires auth.uid and owned rows for every Phase 5 SECURITY DEFINER mutation RPC", () => {
    const phase5 = migration("20260712150000_phase5_fsrs_review.sql");

    expect(phase5).toContain("create or replace function public.create_study_session");
    expect(phase5).toContain("v_user_id uuid := auth.uid()");
    expect(phase5).toContain("and c.user_id = v_user_id");
    expect(phase5).toContain("create or replace function public.record_study_review");
    expect(phase5).toContain("ssi.user_id = v_user_id");
    expect(phase5).toContain("ss.user_id = v_user_id");
    expect(phase5).toContain("public.owns_learning_object(lo.id)");
    expect(phase5).toContain("create or replace function public.finish_study_session");
    expect(phase5).toContain("where id = p_session_id and user_id = auth.uid()");
    expect(phase5).toContain("revoke all on function public.create_study_session");
    expect(phase5).toContain("revoke all on function public.record_study_review");
    expect(phase5).toContain("revoke all on function public.finish_study_session");
    expect(phase5).not.toContain("grant execute on function public.record_study_review(uuid, uuid, uuid, public.review_rating, text, boolean, boolean, integer, smallint, boolean, uuid, timestamptz, jsonb, numeric) to anon");
  });

  it("keeps the PDF bucket private and requires both an auth-owned path and object owner", () => {
    const initial = migration("20260710150000_initial_schema.sql");
    const phase2 = migration("20260711120000_phase2_pdf_pipeline.sql");

    expect(initial).toContain("values ('source-pdfs', 'source-pdfs', false");
    expect(phase2).toContain("public.owns_pdf_object_path(name)");
    expect(phase2).toContain("(storage.foldername(name))[1] = (select auth.uid())::text");
    expect(phase2).toContain("owner_id = (select auth.uid())::text");
    expect(phase2).toContain("revoke all on function public.owns_pdf_object_path");
  });

  it("allows only approved Learning Objects into the study queue in both application and RPC layers", () => {
    const phase5 = migration("20260712150000_phase5_fsrs_review.sql");

    expect(reviewRepository).toContain('.eq("status", "approved")');
    expect(reviewRepository).toContain('.eq("grounding_status", "grounded")');
    expect(phase5).toContain("where lo.id = any(p_learning_object_ids)");
    expect(phase5).toContain("and lo.status = 'approved'");
  });

  it("keeps P6-01 course study profiles owner-scoped and versioned without a privileged mutation RPC", () => {
    const phase6 = migration("20260713110000_phase6_course_study_profiles.sql");

    expect(phase6).toContain("create table public.course_study_profiles");
    expect(phase6).toContain("profile_version integer not null default 1");
    expect(phase6).toContain("onboarding_completed_at timestamptz");
    expect(phase6).toContain("course_study_profiles_validate_owner");
    expect(phase6).toContain("Course study profile must belong to the course owner");
    expect(phase6).toContain("alter table public.course_study_profiles enable row level security");
    expect(phase6).toContain("create policy course_study_profiles_select_own");
    expect(phase6).toContain("create policy course_study_profiles_insert_own");
    expect(phase6).toContain("create policy course_study_profiles_update_own");
    expect(phase6).toContain("create policy course_study_profiles_delete_own");
    expect(phase6).toContain("user_id = (select auth.uid()) and public.owns_course(course_id)");
    expect(phase6).toContain("revoke all on function public.validate_course_study_profile_owner() from public");
    expect(migration("20260713120000_phase6_course_study_profile_grants.sql"))
      .toContain("grant select, insert, update, delete on table public.course_study_profiles to authenticated");
  });

  it("keeps P6-02 grounding calculation owner-scoped, deterministic, and required for the study queue", () => {
    const phase6 = migration("20260713150000_phase6_grounding_quality.sql");

    expect(phase6).toContain("create type public.learning_object_grounding_status");
    expect(phase6).toContain("grounding_flags text[] not null default '{}'");
    expect(phase6).toContain("grounding_version integer not null default 0");
    expect(phase6).toContain("create or replace function public.revalidate_learning_object_grounding(p_learning_object_id uuid)");
    expect(phase6).toContain("if auth.uid() is null or not public.owns_learning_object(p_learning_object_id)");
    expect(phase6).toContain("revoke insert, update on table public.learning_objects from anon, authenticated");
    expect(phase6).toContain("grant execute on function public.revalidate_learning_object_grounding(uuid) to authenticated");
    expect(phase6).toContain("and lo.grounding_status = 'grounded'");
  });

  it("keeps P6-03 feedback unique, owner-scoped, snapshot-derived, and protected by authenticated RPCs", () => {
    const phase6 = migration("20260713160000_phase6_learning_object_feedback.sql");

    expect(phase6).toContain("create table public.learning_object_feedback");
    expect(phase6).toContain("unique (user_id, learning_object_id, feedback_type)");
    expect(phase6).toContain("optional_comment text not null default '' check (char_length(optional_comment) <= 1000)");
    expect(phase6).toContain("alter table public.learning_object_feedback enable row level security");
    expect(phase6).toContain("create policy learning_object_feedback_select_own");
    expect(phase6).toContain("create policy learning_object_feedback_insert_own");
    expect(phase6).toContain("create policy learning_object_feedback_update_own");
    expect(phase6).toContain("create policy learning_object_feedback_delete_own");
    expect(phase6).toContain("revoke all on table public.learning_object_feedback from anon, authenticated");
    expect(phase6).toContain("create or replace function public.toggle_learning_object_feedback");
    expect(phase6).toContain("if v_user_id is null or not public.owns_learning_object(p_learning_object_id)");
    expect(phase6).toContain("pg_advisory_xact_lock");
    expect(phase6).toContain("select ki.course_id, lo.type, lo.status, lo.grounding_status, lo.user_edited, lo.generation_item_id");
    expect(phase6).toContain("create or replace function public.update_learning_object_feedback_comment");
    expect(phase6).toContain("create or replace function public.delete_learning_object_feedback");
    expect(phase6).toContain("grant execute on function public.toggle_learning_object_feedback");
    expect(phase6).not.toContain("grant execute on function public.toggle_learning_object_feedback(uuid, public.learning_object_feedback_type, text, public.learning_object_feedback_source_context, uuid, uuid) to anon");
  });

  it("keeps P6-04 prescriptions owner-scoped, cached by input, and linked to rated study sessions", () => {
    const phase6 = migration("20260713170000_phase6_daily_prescriptions.sql");

    expect(phase6).toContain("create table public.study_prescriptions");
    expect(phase6).toContain("create table public.study_prescription_items");
    expect(phase6).toContain("unique (user_id, course_id, prescription_date, timezone, profile_version, algorithm_version, input_fingerprint)");
    expect(phase6).toContain("alter table public.study_prescriptions enable row level security");
    expect(phase6).toContain("create policy study_prescriptions_select_own");
    expect(phase6).toContain("create policy study_prescription_items_select_own");
    expect(phase6).toContain("revoke all on table public.study_prescriptions from anon, authenticated");
    expect(phase6).toContain("create or replace function public.save_study_prescription");
    expect(phase6).toContain("v_user_id uuid := auth.uid()");
    expect(phase6).toContain("Study profile has changed; regenerate the prescription");
    expect(phase6).toContain("Learning Object is unavailable for prescription");
    expect(phase6).toContain("create or replace function public.start_study_prescription");
    expect(phase6).toContain("and lo.grounding_status = 'grounded'");
    expect(phase6).toContain("create or replace function public.sync_study_prescription_item_completion");
    expect(phase6).toContain("after update of completed_at on public.study_session_items");
    expect(phase6).toContain("revoke all on function public.sync_study_prescription_item_completion() from public");
    expect(phase6).not.toContain("grant execute on function public.save_study_prescription(uuid, date, text, integer, text, text, public.daily_prescription_plan_status, date, integer, integer, integer, integer, integer, integer, integer, integer, integer, jsonb, jsonb, jsonb) to anon");
  });

  it("keeps P6-07 onboarding state UX-only, owner-isolated, and sample reservation payload-free", () => {
    const phase6 = migration("20260713190000_phase6_activation_onboarding.sql");
    expect(phase6).toContain("create table public.user_onboarding_states");
    expect(phase6).toContain("user_id uuid primary key references auth.users(id) on delete cascade");
    expect(phase6).toContain("create policy user_onboarding_states_select_own");
    expect(phase6).toContain("revoke all on table public.user_onboarding_states from anon, authenticated");
    expect(phase6).toContain("v_user_id uuid := auth.uid()");
    expect(phase6).toContain("Sample course must belong to the onboarding user");
    expect(phase6).toContain("Activation state is derived from domain progress");
    expect(phase6).toContain("create or replace function public.reserve_own_sample_course()");
    expect(phase6).toContain("pg_advisory_xact_lock");
    expect(phase6).toContain("grant execute on function public.reserve_own_sample_course() to authenticated");
  });

  it("keeps P6-P1-01 taxonomy registry immutable and assignments owner-scoped through fixed-path RPCs", () => {
    const phase6 = migration("20260714200000_phase6_medical_taxonomy.sql");
    expect(phase6).toContain("create table public.medical_taxonomy_terms");
    expect(phase6).toContain("unique (taxonomy_version, dimension, code)");
    expect(phase6).toContain("create policy medical_taxonomy_terms_select_active");
    expect(phase6).toContain("revoke all on table public.medical_taxonomy_terms from anon, authenticated");
    expect(phase6).toContain("create table public.knowledge_item_taxonomy_assignments");
    expect(phase6).toContain("knowledge_item_taxonomy_effective_primary_unique");
    expect(phase6).toContain("create policy knowledge_item_taxonomy_assignments_select_own");
    expect(phase6).toContain("revoke all on table public.knowledge_item_taxonomy_assignments from anon, authenticated");
    expect(phase6).toContain("v_user_id uuid := auth.uid()");
    expect(phase6).toContain("set search_path = ''");
    expect(phase6).toContain("c.learning_mode = 'medicine'");
    expect(phase6).toContain("Active taxonomy term not found");
    expect(phase6).toContain("grant execute on function public.backfill_own_medical_taxonomy_assignments() to authenticated");
    expect(phase6).not.toMatch(/grant execute[^;]+to anon/);
  });

  it("keeps automatic taxonomy labeling scoped to the owner, existing terms, and unedited medical Knowledge Items", () => {
    const phase6 = migration("20260715110000_phase6_automatic_medical_taxonomy.sql");
    expect(phase6).toContain("create or replace function public.persist_own_automatic_medical_taxonomy");
    expect(phase6).toContain("v_user_id uuid := auth.uid()");
    expect(phase6).toContain("public.owns_knowledge_item(p_knowledge_item_id)");
    expect(phase6).toContain("c.learning_mode = 'medicine'");
    expect(phase6).toContain("not ki.user_confirmed and not ki.user_edited");
    expect(phase6).toContain("assignment_source = 'user'");
    expect(phase6).toContain("mt.taxonomy_version = 'medical-v1'");
    expect(phase6).toContain("Active taxonomy term not found");
    expect(phase6).toContain("revoke all on function public.persist_own_automatic_medical_taxonomy(uuid, jsonb, boolean) from public, anon");
    expect(phase6).not.toMatch(/grant execute[^;]+persist_own_automatic_medical_taxonomy[^;]+to anon/);
  });

  it("keeps Recall Repair owner-scoped, grounded-only, and separate from normal session counts", () => {
    const phase6 = migration("20260716110000_phase6_grounded_recall_repair.sql");
    expect(phase6).toContain("create table public.recall_repairs");
    expect(phase6).toContain("create policy recall_repairs_select_own");
    expect(phase6).toContain("create or replace function public.start_own_recall_repair");
    expect(phase6).toContain("v_user_id uuid := auth.uid()");
    expect(phase6).toContain("lo.status = 'approved' and lo.grounding_status = 'grounded'");
    expect(phase6).toContain("not ssi.is_recall_repair");
    expect(phase6).toContain("if v_is_recall_repair then");
    expect(phase6).toContain("completed_items = completed_items + 1");
    expect(phase6).toContain("recall_repair_completed");
    expect(phase6).not.toMatch(/grant execute[^;]+start_own_recall_repair[^;]+to anon/);
  });

  it("keeps adaptive Recall Repair inside owner-scoped Daily Prescription capacity without changing FSRS", () => {
    const types = migration("20260716120000_adaptive_recall_repair_types.sql");
    const phase6 = migration("20260716121000_adaptive_grounded_recall_repair.sql");
    expect(types).toContain("add value if not exists 'recall_repair_follow_up'");
    expect(phase6).toContain("add column recall_repair_id uuid unique");
    expect(phase6).toContain("recall_repair_policy in");
    expect(phase6).toContain("create or replace function public.attach_own_adaptive_recall_repair_follow_ups");
    expect(phase6).toContain("v_user_id uuid := auth.uid()");
    expect(phase6).toContain("public.owns_course(course_id)");
    expect(phase6).toContain("public.owns_learning_object(lo.id)");
    expect(phase6).toContain("jsonb_array_length(p_follow_ups) > 3");
    expect(phase6).toContain("Recall repair follow-up is already scheduled");
    expect(phase6).toContain("revoke all on function public.attach_own_adaptive_recall_repair_follow_ups(uuid, jsonb) from public, anon");
    expect(phase6).not.toContain("update public.review_states");
    expect(phase6).not.toMatch(/grant execute[^;]+attach_own_adaptive_recall_repair_follow_ups[^;]+to anon/);
  });

  it("keeps P6-P1-02 route decisions owner-scoped and rejects cross-Knowledge-Item object links", () => {
    const phase6 = migration("20260714210000_phase6_question_type_router.sql");
    expect(phase6).toContain("create table public.question_route_decisions");
    expect(phase6).toContain("alter table public.question_route_decisions enable row level security");
    expect(phase6).toContain("user_id = (select auth.uid())");
    expect(phase6).toContain("public.owns_course(course_id)");
    expect(phase6).toContain("public.owns_knowledge_item(knowledge_item_id)");
    expect(phase6).toContain("create or replace function public.validate_question_route_decision()");
    expect(phase6).toContain("lo.knowledge_item_id = new.knowledge_item_id");
    expect(phase6).toContain("revoke all on function public.validate_question_route_decision() from public, anon, authenticated");
    expect(phase6).toContain("when 'question_route_previewed' then p_key in");
  });

  it("keeps P6-P1-03 Cause/Effect shape, grounding, privileges, and historical router snapshots safe", () => {
    const phase6 = migration("20260714220000_phase6_cause_effect_learning_objects.sql");
    expect(phase6).toContain("alter type public.learning_object_type add value if not exists 'cause_effect'");
    expect(phase6).toContain("learning_objects_cause_effect_shape");
    expect(phase6).toContain("learning_objects_generation_provenance_shape");
    expect(phase6).toContain("router_version in ('question-router-v1', 'question-router-v2')");
    expect(phase6).toContain("question_route_decisions_cause_effect_direction");
    expect(phase6).toContain("missing_cause_support");
    expect(phase6).toContain("association_not_causation");
    expect(phase6).toContain("create or replace function public.apply_cause_effect_grounding()");
    expect(phase6).toContain("security definer");
    expect(phase6).toContain("create or replace function public.capture_learning_object_revision()");
    expect(phase6).toContain("'causeEffectDirection', old.cause_effect_direction");
    expect(phase6).toContain("grant insert (schema_version, cause_effect_direction, cause, effect, generation_provenance)");
    expect(phase6).toContain("revoke all on function public.apply_cause_effect_grounding() from public, anon, authenticated");
  });

  it("keeps P6-P1-04 Compare/Contrast shape, grounding helpers, audit, and v1-v3 snapshots safe", () => {
    const phase6 = migration("20260714230000_phase6_compare_contrast_learning_objects.sql");
    expect(phase6).toContain("alter type public.learning_object_type add value if not exists 'compare_contrast'");
    expect(phase6).toContain("learning_objects_compare_contrast_shape");
    expect(phase6).toContain("create or replace function public.validate_compare_contrast_shape()");
    expect(phase6).toContain("router_version in ('question-router-v1', 'question-router-v2', 'question-router-v3')");
    expect(phase6).toContain("question_route_decisions_compare_contrast_shape");
    expect(phase6).toContain("create or replace function public.validate_compare_contrast_route_shape()");
    expect(phase6).toContain("Comparison route axes must be unique");
    expect(phase6).toContain("missing_subject_a_support");
    expect(phase6).toContain("create or replace function public.apply_compare_contrast_grounding()");
    expect(phase6).toContain("'expectedDifferences', old.expected_differences");
    expect(phase6).toContain("revoke all on function public.apply_compare_contrast_grounding() from public, anon, authenticated");
    expect(phase6).toContain("revoke all on function public.validate_compare_contrast_route_shape() from public, anon, authenticated");
  });
});
