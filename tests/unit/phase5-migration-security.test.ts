import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../supabase/migrations/20260712150000_phase5_fsrs_review.sql", import.meta.url),
  "utf8",
);

describe("Phase 5 migration security and persistence", () => {
  it("persists complete FSRS state, append-only logs, and session queue items", () => {
    expect(migration).toContain("add column learning_steps integer not null");
    expect(migration).toContain("add column fsrs_version text not null default 'ts-fsrs@5.4.1'");
    expect(migration).toContain("add column previous_state public.fsrs_state");
    expect(migration).toContain("add column next_state public.fsrs_state");
    expect(migration).toContain("create table public.study_session_items");
    expect(migration).toContain("unique (study_session_id, learning_object_id)");
    expect(migration).toContain("on delete cascade");
  });

  it("keeps review writes transactional and idempotent through authenticated RPCs", () => {
    expect(migration).toContain("create or replace function public.record_study_review");
    expect(migration).toContain("where user_id = v_user_id and idempotency_key = p_idempotency_key");
    expect(migration).toContain("'nextState', coalesce(v_existing_log.next_state");
    expect(migration).toContain("'scheduledDays', v_existing_log.scheduled_days");
    expect(migration).toContain("on conflict (user_id, learning_object_id) do update set");
    expect(migration).toContain("insert into public.review_logs");
    expect(migration).toContain("update public.study_sessions");
    expect(migration).toContain("and ss.status = 'active'");
    expect(migration).toContain("p_status = 'completed' and v_session.completed_items <> v_session.total_items");
    expect(migration).toContain("Finished study session cannot be reopened");
  });

  it("isolates every study row by auth.uid and removes direct mutation policies", () => {
    expect(migration).toContain("alter table public.study_session_items enable row level security");
    expect(migration).toContain("create policy study_session_items_select_own");
    expect(migration).toContain("user_id = (select auth.uid())");
    expect(migration).toContain("public.owns_learning_object(learning_object_id)");
    expect(migration).toContain("drop policy review_states_insert_own");
    expect(migration).toContain("drop policy review_states_update_own");
    expect(migration).toContain("drop policy review_logs_insert_own");
    expect(migration).toContain("drop policy study_sessions_update_own");
    expect(migration).toContain("revoke all on function public.record_study_review");
    expect(migration).toContain("grant execute on function public.record_study_review");
    expect(migration).not.toContain("to anon");
  });

  it("allows answer correctness and FSRS Again to be recorded independently", () => {
    expect(migration).toContain("drop constraint session_counts_valid");
    expect(migration).toContain("cards_correct <= cards_reviewed and cards_forgotten <= cards_reviewed");
    expect(migration).toContain("coalesce(p_user_corrected_judgement, p_automatic_judgement)");
  });
});
