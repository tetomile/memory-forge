import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../supabase/migrations/20260711160000_phase3_knowledge_pipeline.sql", import.meta.url),
  "utf8",
);

describe("Phase 3 migration security and integrity", () => {
  it("creates batch checkpoints and one extract knowledge job per document", () => {
    expect(migration).toContain("create table public.knowledge_extraction_batches");
    expect(migration).toContain("processing_jobs_one_extract_knowledge_idx");
    expect(migration).toContain("unique (job_id, batch_index)");
  });

  it("enables RLS for new user-owned tables", () => {
    expect(migration).toContain("alter table public.knowledge_extraction_batches enable row level security");
    expect(migration).toContain("alter table public.knowledge_item_candidate_links enable row level security");
    expect(migration).toContain("knowledge_candidates_select_own");
    expect(migration).toContain("public.owns_knowledge_item(item_a_id)");
  });

  it("enforces chunk, page, document, batch, and same-course parent provenance", () => {
    expect(migration).toContain("validate_knowledge_item_integrity");
    expect(migration).toContain("v_chunk_page_start <> new.source_page_start");
    expect(migration).toContain("v_other_document_count > 0");
    expect(migration).toContain("Knowledge Item parent must belong to the same course");
  });

  it("adds the requested statuses and excluded importance", () => {
    expect(migration).toContain("'draft', 'needs_review', 'approved', 'hidden', 'deleted'");
    expect(migration).toContain("alter type public.importance_level add value if not exists 'excluded'");
    expect(migration).toContain("user_edited boolean not null default false");
  });
});
