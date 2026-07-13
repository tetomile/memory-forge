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
    expect(phase5).toContain("where lo.id = any(p_learning_object_ids)");
    expect(phase5).toContain("and lo.status = 'approved'");
  });
});
