import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL(
    "../../supabase/migrations/20260710150000_initial_schema.sql",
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
});
