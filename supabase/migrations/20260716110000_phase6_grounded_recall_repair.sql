-- Grounded Recall Repair: one optional, existing-object reinforcement after an
-- Again/Hard review. It never creates content and never changes the original
-- card's FSRS result.

create type public.recall_repair_reason as enum (
  'knowledge_gap', 'confusion', 'causal_gap', 'question_issue', 'skip'
);
create type public.recall_repair_status as enum (
  'started', 'completed', 'unavailable', 'question_issue', 'skipped'
);
create type public.recall_repair_scope as enum ('same_knowledge_item', 'taxonomy');

create table public.recall_repairs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  originating_review_log_id uuid not null unique references public.review_logs(id) on delete cascade,
  originating_learning_object_id uuid not null references public.learning_objects(id) on delete cascade,
  study_session_id uuid not null references public.study_sessions(id) on delete cascade,
  reason public.recall_repair_reason not null,
  status public.recall_repair_status not null,
  repair_learning_object_id uuid references public.learning_objects(id) on delete set null,
  repair_scope public.recall_repair_scope,
  repair_review_log_id uuid unique references public.review_logs(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (status = 'started' and repair_learning_object_id is not null and repair_scope is not null)
    or (status = 'completed' and repair_learning_object_id is not null and repair_scope is not null and repair_review_log_id is not null)
    or (status in ('unavailable', 'question_issue', 'skipped') and repair_learning_object_id is null and repair_scope is null)
  )
);

create index recall_repairs_user_created_idx on public.recall_repairs(user_id, created_at desc);
create index recall_repairs_session_idx on public.recall_repairs(study_session_id, status);

alter table public.study_session_items
  add column is_recall_repair boolean not null default false,
  add column recall_repair_id uuid unique references public.recall_repairs(id) on delete set null;

alter table public.recall_repairs enable row level security;
create policy recall_repairs_select_own on public.recall_repairs for select to authenticated
using (user_id = (select auth.uid()));
revoke all on table public.recall_repairs from anon, authenticated;
grant select on table public.recall_repairs to authenticated;

create or replace function public.start_own_recall_repair(
  p_review_log_id uuid,
  p_reason public.recall_repair_reason
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_origin_object_id uuid;
  v_origin_knowledge_item_id uuid;
  v_course_id uuid;
  v_session_id uuid;
  v_existing public.recall_repairs%rowtype;
  v_repair_id uuid;
  v_candidate_object_id uuid;
  v_repair_item_id uuid;
  v_scope public.recall_repair_scope;
  v_position integer;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;

  select rl.learning_object_id, lo.knowledge_item_id, ki.course_id, ssi.study_session_id
  into v_origin_object_id, v_origin_knowledge_item_id, v_course_id, v_session_id
  from public.review_logs rl
  join public.study_session_items ssi on ssi.review_log_id = rl.id
  join public.study_sessions ss on ss.id = ssi.study_session_id
  join public.learning_objects lo on lo.id = rl.learning_object_id
  join public.knowledge_items ki on ki.id = lo.knowledge_item_id
  where rl.id = p_review_log_id and rl.user_id = v_user_id
    and ssi.user_id = v_user_id and ss.user_id = v_user_id
    and ss.status = 'active' and not ssi.is_recall_repair
    and rl.rating in ('again', 'hard');
  if v_origin_object_id is null then raise exception 'Recall repair is unavailable for this review'; end if;

  select * into v_existing
  from public.recall_repairs rr
  where rr.originating_review_log_id = p_review_log_id and rr.user_id = v_user_id;
  if found then
    select ssi.id into v_repair_item_id
    from public.study_session_items ssi
    where ssi.recall_repair_id = v_existing.id and ssi.user_id = v_user_id;
    return pg_catalog.jsonb_build_object(
      'repairId', v_existing.id,
      'outcome', v_existing.status,
      'reason', v_existing.reason,
      'originatingLearningObjectId', v_existing.originating_learning_object_id,
      'studySessionId', v_existing.study_session_id,
      'learningObjectId', v_existing.repair_learning_object_id,
      'sessionItemId', v_repair_item_id,
      'repairScope', v_existing.repair_scope
    );
  end if;

  if p_reason = 'skip' then
    insert into public.recall_repairs (user_id, originating_review_log_id, originating_learning_object_id, study_session_id, reason, status)
    values (v_user_id, p_review_log_id, v_origin_object_id, v_session_id, p_reason, 'skipped')
    returning id into v_repair_id;
    return pg_catalog.jsonb_build_object('repairId', v_repair_id, 'outcome', 'skipped', 'reason', p_reason,
      'originatingLearningObjectId', v_origin_object_id, 'studySessionId', v_session_id,
      'learningObjectId', null, 'sessionItemId', null, 'repairScope', null);
  end if;

  if p_reason = 'question_issue' then
    insert into public.recall_repairs (user_id, originating_review_log_id, originating_learning_object_id, study_session_id, reason, status)
    values (v_user_id, p_review_log_id, v_origin_object_id, v_session_id, p_reason, 'question_issue')
    returning id into v_repair_id;
    return pg_catalog.jsonb_build_object('repairId', v_repair_id, 'outcome', 'question_issue', 'reason', p_reason,
      'originatingLearningObjectId', v_origin_object_id, 'studySessionId', v_session_id,
      'learningObjectId', null, 'sessionItemId', null, 'repairScope', null);
  end if;

  select lo.id,
    case when lo.knowledge_item_id = v_origin_knowledge_item_id
      then 'same_knowledge_item'::public.recall_repair_scope
      else 'taxonomy'::public.recall_repair_scope end
  into v_candidate_object_id, v_scope
  from public.learning_objects lo
  join public.knowledge_items candidate_ki on candidate_ki.id = lo.knowledge_item_id
  where candidate_ki.course_id = v_course_id
    and lo.id <> v_origin_object_id
    and lo.status = 'approved' and lo.grounding_status = 'grounded'
    and not exists (
      select 1 from public.study_session_items queued
      where queued.study_session_id = v_session_id and queued.learning_object_id = lo.id
    )
    and (
      lo.knowledge_item_id = v_origin_knowledge_item_id
      or exists (
        select 1
        from public.knowledge_item_taxonomy_assignments source_assignment
        join public.knowledge_item_taxonomy_assignments candidate_assignment
          on candidate_assignment.taxonomy_term_id = source_assignment.taxonomy_term_id
        where source_assignment.user_id = v_user_id
          and candidate_assignment.user_id = v_user_id
          and source_assignment.knowledge_item_id = v_origin_knowledge_item_id
          and candidate_assignment.knowledge_item_id = lo.knowledge_item_id
          and source_assignment.review_status <> 'rejected'
          and candidate_assignment.review_status <> 'rejected'
          and (source_assignment.review_status = 'confirmed' or source_assignment.assignment_source in ('deterministic_backfill', 'sample_template'))
          and (candidate_assignment.review_status = 'confirmed' or candidate_assignment.assignment_source in ('deterministic_backfill', 'sample_template'))
      )
    )
    and (
      (p_reason = 'knowledge_gap' and lo.type in ('cloze', 'atomic_qa'))
      or (p_reason = 'confusion' and lo.type = 'compare_contrast')
      or (p_reason = 'causal_gap' and lo.type = 'cause_effect')
    )
  order by
    case when lo.knowledge_item_id = v_origin_knowledge_item_id then 0 else 1 end,
    case
      when p_reason = 'knowledge_gap' and lo.type = 'cloze' then 0
      when p_reason = 'knowledge_gap' and lo.type = 'atomic_qa' then 1
      else 0
    end,
    lo.created_at asc
  limit 1;

  if v_candidate_object_id is null then
    insert into public.recall_repairs (user_id, originating_review_log_id, originating_learning_object_id, study_session_id, reason, status)
    values (v_user_id, p_review_log_id, v_origin_object_id, v_session_id, p_reason, 'unavailable')
    returning id into v_repair_id;
    return pg_catalog.jsonb_build_object('repairId', v_repair_id, 'outcome', 'unavailable', 'reason', p_reason,
      'originatingLearningObjectId', v_origin_object_id, 'studySessionId', v_session_id,
      'learningObjectId', null, 'sessionItemId', null, 'repairScope', null);
  end if;

  insert into public.recall_repairs (
    user_id, originating_review_log_id, originating_learning_object_id, study_session_id,
    reason, status, repair_learning_object_id, repair_scope
  ) values (
    v_user_id, p_review_log_id, v_origin_object_id, v_session_id,
    p_reason, 'started', v_candidate_object_id, v_scope
  ) returning id into v_repair_id;

  select coalesce(max(position), 0) + 1 into v_position
  from public.study_session_items where study_session_id = v_session_id;
  insert into public.study_session_items (
    study_session_id, user_id, learning_object_id, position, is_recall_repair, recall_repair_id
  ) values (
    v_session_id, v_user_id, v_candidate_object_id, v_position, true, v_repair_id
  ) returning id into v_repair_item_id;

  return pg_catalog.jsonb_build_object('repairId', v_repair_id, 'outcome', 'started', 'reason', p_reason,
    'originatingLearningObjectId', v_origin_object_id, 'studySessionId', v_session_id,
    'learningObjectId', v_candidate_object_id, 'sessionItemId', v_repair_item_id, 'repairScope', v_scope);
end;
$$;

create or replace function public.record_study_review(
  p_session_id uuid, p_session_item_id uuid, p_learning_object_id uuid,
  p_rating public.review_rating, p_user_answer text, p_automatic_judgement boolean,
  p_user_corrected_judgement boolean, p_response_time_ms integer,
  p_confidence_level smallint, p_hint_used boolean, p_idempotency_key uuid,
  p_reviewed_at timestamptz, p_next_card jsonb, p_retrievability numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_previous public.review_states%rowtype;
  v_next public.review_states%rowtype;
  v_log_id uuid;
  v_effective_judgement boolean;
  v_next_state public.fsrs_state;
  v_existing_log public.review_logs%rowtype;
  v_is_recall_repair boolean := false;
  v_repair_id uuid;
  v_repair_reason public.recall_repair_reason;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_response_time_ms < 0 or p_response_time_ms > 7200000 then raise exception 'Response time is invalid'; end if;
  if p_confidence_level is not null and p_confidence_level not between 1 and 5 then raise exception 'Confidence level is invalid'; end if;
  if jsonb_typeof(p_next_card) <> 'object' then raise exception 'FSRS card is invalid'; end if;
  if not (p_next_card ?& array['fsrsState', 'dueAt', 'stability', 'difficulty', 'lastReviewedAt', 'scheduledDays', 'elapsedDays', 'learningSteps', 'reps', 'lapses']) then
    raise exception 'FSRS card is incomplete';
  end if;
  v_next_state := (p_next_card ->> 'fsrsState')::public.fsrs_state;

  select * into v_existing_log from public.review_logs
  where user_id = v_user_id and idempotency_key = p_idempotency_key;
  if found then
    select coalesce(ssi.is_recall_repair, false), ssi.recall_repair_id
    into v_is_recall_repair, v_repair_id
    from public.study_session_items ssi
    where ssi.review_log_id = v_existing_log.id and ssi.user_id = v_user_id;
    if v_repair_id is not null then select reason into v_repair_reason from public.recall_repairs where id = v_repair_id and user_id = v_user_id; end if;
    return pg_catalog.jsonb_build_object('reviewLogId', v_existing_log.id, 'nextDueAt', v_existing_log.next_due_at,
      'nextState', coalesce(v_existing_log.next_state, 'new'::public.fsrs_state), 'scheduledDays', v_existing_log.scheduled_days,
      'duplicate', true, 'isRecallRepair', coalesce(v_is_recall_repair, false), 'recallRepairId', v_repair_id, 'repairReason', v_repair_reason);
  end if;

  select ssi.is_recall_repair, ssi.recall_repair_id
  into v_is_recall_repair, v_repair_id
  from public.study_session_items ssi
  join public.study_sessions ss on ss.id = ssi.study_session_id
  join public.learning_objects lo on lo.id = ssi.learning_object_id
  where ssi.id = p_session_item_id and ssi.study_session_id = p_session_id
    and ssi.learning_object_id = p_learning_object_id and ssi.user_id = v_user_id
    and ss.user_id = v_user_id and ss.status = 'active' and ssi.completed_at is null
    and lo.status = 'approved' and public.owns_learning_object(lo.id);
  if not found then raise exception 'Study item is unavailable'; end if;
  if v_repair_id is not null then select reason into v_repair_reason from public.recall_repairs where id = v_repair_id and user_id = v_user_id; end if;

  select * into v_previous from public.review_states where user_id = v_user_id and learning_object_id = p_learning_object_id;
  insert into public.review_states (
    user_id, learning_object_id, fsrs_state, due_at, stability, difficulty, retrievability,
    last_reviewed_at, scheduled_days, elapsed_days, learning_steps, reps, lapses, review_count, average_response_time_ms
  ) values (
    v_user_id, p_learning_object_id, v_next_state, (p_next_card ->> 'dueAt')::timestamptz,
    (p_next_card ->> 'stability')::numeric, (p_next_card ->> 'difficulty')::numeric, p_retrievability,
    nullif(p_next_card ->> 'lastReviewedAt', '')::timestamptz, (p_next_card ->> 'scheduledDays')::integer,
    (p_next_card ->> 'elapsedDays')::integer, (p_next_card ->> 'learningSteps')::integer,
    (p_next_card ->> 'reps')::integer, (p_next_card ->> 'lapses')::integer, 1, p_response_time_ms
  ) on conflict (user_id, learning_object_id) do update set
    fsrs_state = excluded.fsrs_state, due_at = excluded.due_at, stability = excluded.stability,
    difficulty = excluded.difficulty, retrievability = excluded.retrievability, last_reviewed_at = excluded.last_reviewed_at,
    scheduled_days = excluded.scheduled_days, elapsed_days = excluded.elapsed_days, learning_steps = excluded.learning_steps,
    reps = excluded.reps, lapses = excluded.lapses, review_count = public.review_states.review_count + 1,
    average_response_time_ms = round(((public.review_states.average_response_time_ms * public.review_states.review_count) + p_response_time_ms)::numeric / (public.review_states.review_count + 1)),
    updated_at = now()
  returning * into v_next;

  v_effective_judgement := coalesce(p_user_corrected_judgement, p_automatic_judgement);
  insert into public.review_logs (
    user_id, learning_object_id, study_session_id, reviewed_at, rating, user_answer, ai_judgement,
    automatic_judgement, user_corrected_judgement, response_time_ms, confidence_level, hint_used,
    scheduled_days, elapsed_days, previous_due_at, next_due_at, previous_state, next_state, idempotency_key
  ) values (
    v_user_id, p_learning_object_id, p_session_id, p_reviewed_at, p_rating, p_user_answer,
    p_automatic_judgement, p_automatic_judgement, p_user_corrected_judgement, p_response_time_ms,
    p_confidence_level, p_hint_used, v_next.scheduled_days, v_next.elapsed_days,
    coalesce(v_previous.due_at, p_reviewed_at), v_next.due_at,
    coalesce(v_previous.fsrs_state, 'new'::public.fsrs_state), v_next.fsrs_state, p_idempotency_key
  ) returning id into v_log_id;

  update public.study_session_items set completed_at = p_reviewed_at, review_log_id = v_log_id where id = p_session_item_id;
  if v_is_recall_repair then
    update public.recall_repairs set status = 'completed', repair_review_log_id = v_log_id, updated_at = now()
    where id = v_repair_id and user_id = v_user_id and status = 'started';
  else
    update public.study_sessions set
      completed_items = completed_items + 1, cards_reviewed = cards_reviewed + 1,
      cards_correct = cards_correct + case when v_effective_judgement then 1 else 0 end,
      cards_forgotten = cards_forgotten + case when p_rating = 'again' then 1 else 0 end,
      again_count = again_count + case when p_rating = 'again' then 1 else 0 end,
      hard_count = hard_count + case when p_rating = 'hard' then 1 else 0 end,
      good_count = good_count + case when p_rating = 'good' then 1 else 0 end,
      easy_count = easy_count + case when p_rating = 'easy' then 1 else 0 end,
      last_activity_at = p_reviewed_at
    where id = p_session_id and user_id = v_user_id;
  end if;

  return pg_catalog.jsonb_build_object('reviewLogId', v_log_id, 'nextDueAt', v_next.due_at,
    'nextState', v_next.fsrs_state, 'scheduledDays', v_next.scheduled_days, 'duplicate', false,
    'isRecallRepair', v_is_recall_repair, 'recallRepairId', v_repair_id, 'repairReason', v_repair_reason);
end;
$$;

alter type public.product_event_name add value if not exists 'recall_repair_reason_selected';
alter type public.product_event_name add value if not exists 'recall_repair_started';
alter type public.product_event_name add value if not exists 'recall_repair_completed';
alter type public.product_event_name add value if not exists 'recall_repair_unavailable';
alter type public.product_event_name add value if not exists 'recall_repair_question_issue';

alter function public.product_event_property_is_allowed(public.product_event_name, text)
  rename to product_event_property_is_allowed_v1;
create function public.product_event_property_is_allowed(
  p_event_name public.product_event_name, p_key text
)
returns boolean
language sql
immutable
strict
set search_path = ''
as $$
  select case p_event_name::text
    when 'recall_repair_reason_selected' then p_key in ('reason_code', 'original_question_type')
    when 'recall_repair_started' then p_key in ('reason_code', 'question_type', 'repair_scope')
    when 'recall_repair_completed' then p_key in ('reason_code', 'question_type')
    when 'recall_repair_unavailable' then p_key in ('reason_code')
    when 'recall_repair_question_issue' then p_key in ('reason_code', 'original_question_type')
    else public.product_event_property_is_allowed_v1(p_event_name, p_key)
  end;
$$;

revoke all on function public.start_own_recall_repair(uuid, public.recall_repair_reason) from public, anon;
grant execute on function public.start_own_recall_repair(uuid, public.recall_repair_reason) to authenticated;
