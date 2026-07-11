import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL(
    "../../supabase/migrations/20260710150000_initial_schema.sql",
    import.meta.url,
  ),
  "utf8",
);
const phase2Migration = readFileSync(
  new URL(
    "../../supabase/migrations/20260711120000_phase2_pdf_pipeline.sql",
    import.meta.url,
  ),
  "utf8",
);

const userOwnedTables = [
  "profiles",
  "courses",
  "documents",
  "document_chunks",
  "knowledge_items",
  "knowledge_item_prerequisites",
  "knowledge_item_relations",
  "knowledge_item_sources",
  "learning_objects",
  "review_states",
  "review_logs",
  "study_sessions",
  "processing_jobs",
] as const;

describe("initial migration security invariants", () => {
  it.each(userOwnedTables)("enables RLS for %s", (table) => {
    expect(migration).toContain(
      `alter table public.${table} enable row level security;`,
    );
  });

  it("creates a private, MIME-restricted PDF bucket", () => {
    expect(migration).toMatch(
      /values \('source-pdfs', 'source-pdfs', false, 26214400, array\['application\/pdf'\]\)/,
    );
  });

  it("isolates every storage operation by the authenticated user folder", () => {
    for (const operation of ["select", "insert", "update", "delete"]) {
      expect(migration).toContain(`source_pdfs_${operation}_own`);
    }
    expect(
      migration.match(
        /\(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/g,
      ),
    ).toHaveLength(5);
  });

  it("keeps review logs append-only for authenticated users", () => {
    expect(migration).toContain("review_logs_insert_own");
    expect(migration).not.toContain("review_logs_update_own");
    expect(migration).not.toContain("review_logs_delete_own");
  });

  it("strengthens Phase 2 document and Storage ownership", () => {
    expect(phase2Migration).toContain("create policy documents_insert_own");
    expect(phase2Migration).toContain("storage_path like (select auth.uid())::text || '/%'");
    expect(phase2Migration).toContain("public.owns_pdf_object_path(name)");
    expect(phase2Migration).toContain("owner_id = (select auth.uid())::text");
  });

  it("registers document and extraction job in one database function", () => {
    expect(phase2Migration).toContain("function public.register_pdf_document");
    expect(phase2Migration).toContain("insert into public.documents");
    expect(phase2Migration).toContain("insert into public.processing_jobs");
  });

  it("allows page-preserving empty chunks and cascade deletion", () => {
    expect(phase2Migration).toContain("document_chunks_raw_content_check");
    expect(phase2Migration).toContain("document_chunks_page_range_unique");
    expect(phase2Migration.match(/on delete cascade;/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
