import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../supabase/migrations/20260712120000_phase4_learning_objects.sql", import.meta.url),
  "utf8",
);

describe("Phase 4 migration security", () => {
  it("enables RLS on every new user-owned table", () => {
    expect(migration).toContain("alter table public.learning_object_generation_items enable row level security");
    expect(migration).toContain("alter table public.learning_object_candidate_links enable row level security");
    expect(migration).toContain("alter table public.learning_object_revisions enable row level security");
    expect(migration).toContain("public.owns_learning_object(object_a_id)");
    expect(migration).toContain("public.owns_knowledge_item(knowledge_item_id)");
  });

  it("enforces source provenance and edit history in PostgreSQL", () => {
    expect(migration).toContain("Learning Object provenance must exactly match its Knowledge Item");
    expect(migration).toContain("capture_learning_object_revision_trigger");
    expect(migration).toContain("new.user_edited := true");
    expect(migration).toContain("new.status := 'needs_review'");
  });

  it("limits job registration to approved owned Knowledge Items", () => {
    expect(migration).toContain("not public.owns_knowledge_item(p_knowledge_item_id)");
    expect(migration).toContain("where id = p_knowledge_item_id and status = 'approved'");
    expect(migration).toContain("grant execute on function public.register_learning_object_job(uuid) to authenticated");
  });
});
