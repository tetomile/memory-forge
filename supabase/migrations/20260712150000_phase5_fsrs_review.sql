-- Phase 5: authenticated FSRS review sessions, append-only review logs, and RLS.

create type public.study_session_mode as enum (
  'today', 'new', 'review', 'course', 'minutes_5', 'minutes_10'
);
create type public.study_session_status as enum ('active', 'paused', 'completed', 'abandoned');

alter table public.review_states
  add column learning_steps integer not null default 0 check (learning_steps >= 0),
  add column fsrs_version text not null default 'ts-fsrs@5.4.1'
    check (char_length(fsrs_version) between 1 and 80);

alter table public.review_logs
  add column study_session_id uuid references public.study_sessions(id) on delete set null,
  add column automatic_judgement boolean,
  add column previous_state public.fsrs_state,
  add column next_state public.fsrs_state;

update public.review_logs
set automatic_judgement = ai_judgement
where automatic_judgement is null and ai_judgement is not null;

alter table public.study_sessions
  add column mode public.study_session_mode not null default 'today',
  add column status public.study_session_status not null default 'active',
  add column timezone text not null default 'Asia/Tokyo' check (char_length(timezone) between 1 and 80),
  add column total_items integer not null default 0 check (total_items >= 0),
  add column completed_items integer not null default 0 check (completed_items >= 0),
  add column again_count integer not null default 0 check (again_count >= 0),
  add column hard_count integer not null default 0 check (hard_count >= 0),
  add column good_count integer not null default 0 check (good_count >= 0),
  add column easy_count integer not null default 0 check (easy_count >= 0),
  add column last_activity_at timestamptz not null default now(),
  add constraint study_sessions_completed_within_total check (completed_items <= total_items);

-- Correctness and Again are independent signals: a learner may override the
-- automatic answer judgement while still choosing Again as the FSRS rating.
alter table public.study_sessions
  drop constraint session_counts_valid,
  add constraint study_sessions_counts_valid check (
    cards_correct <= cards_reviewed and cards_forgotten <= cards_reviewed
  );

create table public.study_session_items (
  id uuid primary key default gen_random_uuid(),
  study_session_id uuid not null references public.study_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  learning_object_id uuid not null references public.learning_objects(id) on delete cascade,
  position integer not null check (position > 0),
  completed_at timestamptz,
  review_log_id uuid references public.review_logs(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (study_session_id, position),
  unique (study_session_id, learning_object_id)
);

create index review_logs_session_reviewed_idx
  on public.review_logs(study_session_id, reviewed_at desc)
  where study_session_id is not null;
create index review_states_user_due_active_idx
  on public.review_states(user_id, due_at);
create index study_sessions_user_status_idx
  on public.study_sessions(user_id, status, last_activity_at desc);
create index study_session_items_pending_idx
  on public.study_session_items(study_session_id, position)
  where completed_at is null;

alter table public.study_session_items enable row level security;

create policy study_session_items_select_own
on public.study_session_items for select to authenticated
using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.study_sessions ss
    where ss.id = study_session_id and ss.user_id = (select auth.uid())
  )
  and public.owns_learning_object(learning_object_id)
);

-- State, log, and session writes are intentionally restricted to the RPCs below.
drop policy review_states_insert_own on public.review_states;
drop policy review_states_update_own on public.review_states;
drop policy review_states_delete_own on public.review_states;
drop policy review_logs_insert_own on public.review_logs;
drop policy study_sessions_insert_own on public.study_sessions;
drop policy study_sessions_update_own on public.study_sessions;
drop policy study_sessions_delete_own on public.study_sessions;

create or replace function public.create_study_session(
  p_course_id uuid,
  p_mode public.study_session_mode,
  p_session_type text,
  p_planned_minutes integer,
  p_timezone text,
  p_learning_object_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_session_id uuid;
  v_owned_count integer;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if cardinality(p_learning_object_ids) is null or cardinality(p_learning_object_ids) = 0
     or cardinality(p_learning_object_ids) > 200 then
    raise exception 'Study session must contain 1 to 200 Learning Objects';
  end if;
  if p_planned_minutes < 1 or p_planned_minutes > 720 then
    raise exception 'Planned minutes are invalid';
  end if;
  if p_session_type not in ('new', 'review', 'mixed') then
    raise exception 'Study session type is invalid';
  end if;
  if p_course_id is not null and not public.owns_course(p_course_id) then
    raise exception 'Course not found';
  end if;

  select count(*) into v_owned_count
  from public.learning_objects lo
  join public.knowledge_items ki on ki.id = lo.knowledge_item_id
  join public.courses c on c.id = ki.course_id
  where lo.id = any(p_learning_object_ids)
    and lo.status = 'approved'
    and c.user_id = v_user_id
    and (p_course_id is null or c.id = p_course_id);
  if v_owned_count <> cardinality(p_learning_object_ids) then
    raise exception 'Learning Object is unavailable for study';
  end if;

  insert into public.study_sessions (
    user_id, course_id, session_type, planned_minutes, mode, timezone, total_items
  ) values (
    v_user_id, p_course_id, p_session_type, p_planned_minutes, p_mode, p_timezone,
    cardinality(p_learning_object_ids)
  ) returning id into v_session_id;

  insert into public.study_session_items (
    study_session_id, user_id, learning_object_id, position
  )
  select v_session_id, v_user_id, item_id, item_position
  from unnest(p_learning_object_ids) with ordinality as queue(item_id, item_position);

  return v_session_id;
end;
$$;

create or replace function public.record_study_review(
  p_session_id uuid,
  p_session_item_id uuid,
  p_learning_object_id uuid,
  p_rating public.review_rating,
  p_user_answer text,
  p_automatic_judgement boolean,
  p_user_corrected_judgement boolean,
  p_response_time_ms integer,
  p_confidence_level smallint,
  p_hint_used boolean,
  p_idempotency_key uuid,
  p_reviewed_at timestamptz,
  p_next_card jsonb,
  p_retrievability numeric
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
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_response_time_ms < 0 or p_response_time_ms > 7200000 then
    raise exception 'Response time is invalid';
  end if;
  if p_confidence_level is not null and p_confidence_level not between 1 and 5 then
    raise exception 'Confidence level is invalid';
  end if;
  if jsonb_typeof(p_next_card) <> 'object' then raise exception 'FSRS card is invalid'; end if;
  if not (p_next_card ?& array[
    'fsrsState', 'dueAt', 'stability', 'difficulty', 'lastReviewedAt',
    'scheduledDays', 'elapsedDays', 'learningSteps', 'reps', 'lapses'
  ]) then raise exception 'FSRS card is incomplete'; end if;
  v_next_state := (p_next_card ->> 'fsrsState')::public.fsrs_state;

  select * into v_existing_log
  from public.review_logs
  where user_id = v_user_id and idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'reviewLogId', v_existing_log.id,
      'nextDueAt', v_existing_log.next_due_at,
      'nextState', coalesce(v_existing_log.next_state, 'new'::public.fsrs_state),
      'scheduledDays', v_existing_log.scheduled_days,
      'duplicate', true
    );
  end if;

  if not exists (
    select 1
    from public.study_session_items ssi
    join public.study_sessions ss on ss.id = ssi.study_session_id
    join public.learning_objects lo on lo.id = ssi.learning_object_id
    where ssi.id = p_session_item_id
      and ssi.study_session_id = p_session_id
      and ssi.learning_object_id = p_learning_object_id
      and ssi.user_id = v_user_id
      and ss.user_id = v_user_id
      and ss.status = 'active'
      and ssi.completed_at is null
      and lo.status = 'approved'
      and public.owns_learning_object(lo.id)
  ) then
    raise exception 'Study item is unavailable';
  end if;

  select * into v_previous
  from public.review_states
  where user_id = v_user_id and learning_object_id = p_learning_object_id;

  insert into public.review_states (
    user_id, learning_object_id, fsrs_state, due_at, stability, difficulty,
    retrievability, last_reviewed_at, scheduled_days, elapsed_days,
    learning_steps, reps, lapses, review_count, average_response_time_ms
  ) values (
    v_user_id, p_learning_object_id, v_next_state,
    (p_next_card ->> 'dueAt')::timestamptz,
    (p_next_card ->> 'stability')::numeric,
    (p_next_card ->> 'difficulty')::numeric,
    p_retrievability,
    nullif(p_next_card ->> 'lastReviewedAt', '')::timestamptz,
    (p_next_card ->> 'scheduledDays')::integer,
    (p_next_card ->> 'elapsedDays')::integer,
    (p_next_card ->> 'learningSteps')::integer,
    (p_next_card ->> 'reps')::integer,
    (p_next_card ->> 'lapses')::integer,
    1,
    p_response_time_ms
  ) on conflict (user_id, learning_object_id) do update set
    fsrs_state = excluded.fsrs_state,
    due_at = excluded.due_at,
    stability = excluded.stability,
    difficulty = excluded.difficulty,
    retrievability = excluded.retrievability,
    last_reviewed_at = excluded.last_reviewed_at,
    scheduled_days = excluded.scheduled_days,
    elapsed_days = excluded.elapsed_days,
    learning_steps = excluded.learning_steps,
    reps = excluded.reps,
    lapses = excluded.lapses,
    review_count = public.review_states.review_count + 1,
    average_response_time_ms = round(
      ((public.review_states.average_response_time_ms * public.review_states.review_count)
        + p_response_time_ms)::numeric / (public.review_states.review_count + 1)
    ),
    updated_at = now()
  returning * into v_next;

  v_effective_judgement := coalesce(p_user_corrected_judgement, p_automatic_judgement);
  insert into public.review_logs (
    user_id, learning_object_id, study_session_id, reviewed_at, rating,
    user_answer, ai_judgement, automatic_judgement, user_corrected_judgement,
    response_time_ms, confidence_level, hint_used, scheduled_days, elapsed_days,
    previous_due_at, next_due_at, previous_state, next_state, idempotency_key
  ) values (
    v_user_id, p_learning_object_id, p_session_id, p_reviewed_at, p_rating,
    p_user_answer, p_automatic_judgement, p_automatic_judgement, p_user_corrected_judgement,
    p_response_time_ms, p_confidence_level, p_hint_used, v_next.scheduled_days, v_next.elapsed_days,
    coalesce(v_previous.due_at, p_reviewed_at), v_next.due_at,
    coalesce(v_previous.fsrs_state, 'new'::public.fsrs_state), v_next.fsrs_state, p_idempotency_key
  ) returning id into v_log_id;

  update public.study_session_items
  set completed_at = p_reviewed_at, review_log_id = v_log_id
  where id = p_session_item_id;

  update public.study_sessions
  set completed_items = completed_items + 1,
      cards_reviewed = cards_reviewed + 1,
      cards_correct = cards_correct + case when v_effective_judgement then 1 else 0 end,
      cards_forgotten = cards_forgotten + case when p_rating = 'again' then 1 else 0 end,
      again_count = again_count + case when p_rating = 'again' then 1 else 0 end,
      hard_count = hard_count + case when p_rating = 'hard' then 1 else 0 end,
      good_count = good_count + case when p_rating = 'good' then 1 else 0 end,
      easy_count = easy_count + case when p_rating = 'easy' then 1 else 0 end,
      last_activity_at = p_reviewed_at
  where id = p_session_id and user_id = v_user_id;

  return jsonb_build_object(
    'reviewLogId', v_log_id,
    'nextDueAt', v_next.due_at,
    'nextState', v_next.fsrs_state,
    'scheduledDays', v_next.scheduled_days,
    'duplicate', false
  );
end;
$$;

create or replace function public.finish_study_session(
  p_session_id uuid,
  p_status public.study_session_status
)
returns public.study_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.study_sessions%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_status not in ('active', 'paused', 'completed', 'abandoned') then
    raise exception 'Session status is invalid';
  end if;
  select * into v_session
  from public.study_sessions
  where id = p_session_id and user_id = auth.uid()
  for update;
  if not found then raise exception 'Study session not found'; end if;
  if p_status = 'completed' and v_session.completed_items <> v_session.total_items then
    raise exception 'Study session still has unanswered items';
  end if;
  if v_session.status in ('completed', 'abandoned') and p_status <> v_session.status then
    raise exception 'Finished study session cannot be reopened';
  end if;
  update public.study_sessions
  set status = p_status,
      ended_at = case when p_status in ('completed', 'abandoned') then now() else null end,
      actual_minutes = case when p_status in ('completed', 'abandoned')
        then greatest(0, floor(extract(epoch from (now() - started_at)) / 60)::integer)
        else actual_minutes end,
      last_activity_at = now()
  where id = p_session_id and user_id = auth.uid()
  returning * into v_session;
  return v_session;
end;
$$;

revoke all on function public.create_study_session(uuid, public.study_session_mode, text, integer, text, uuid[]) from public;
revoke all on function public.record_study_review(uuid, uuid, uuid, public.review_rating, text, boolean, boolean, integer, smallint, boolean, uuid, timestamptz, jsonb, numeric) from public;
revoke all on function public.finish_study_session(uuid, public.study_session_status) from public;
grant execute on function public.create_study_session(uuid, public.study_session_mode, text, integer, text, uuid[]) to authenticated;
grant execute on function public.record_study_review(uuid, uuid, uuid, public.review_rating, text, boolean, boolean, integer, smallint, boolean, uuid, timestamptz, jsonb, numeric) to authenticated;
grant execute on function public.finish_study_session(uuid, public.study_session_status) to authenticated;
grant select on public.study_session_items to authenticated;
