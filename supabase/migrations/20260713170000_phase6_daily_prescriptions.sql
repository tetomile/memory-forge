-- Phase 6 P6-04: deterministic, owner-scoped daily learning prescriptions.
-- This layer selects and budgets work; it never changes FSRS scheduling fields.

create type public.daily_prescription_plan_status as enum (
  'on_track', 'at_risk', 'overloaded', 'no_exam_date', 'completed'
);

create type public.daily_prescription_queue_type as enum (
  'overdue_review', 'due_review', 'new_learning'
);

create type public.daily_prescription_reason_code as enum (
  'overdue', 'due_today', 'essential', 'important', 'repeated_again',
  'high_lapse_count', 'slow_response', 'low_retrievability', 'exam_soon',
  'chapter_undercovered', 'new_item_needed', 'prerequisite',
  'carryover_from_previous_plan'
);

create table public.study_prescriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  prescription_date date not null,
  timezone text not null check (char_length(timezone) between 1 and 80),
  profile_version integer not null check (profile_version >= 0),
  algorithm_version text not null check (char_length(algorithm_version) between 1 and 80),
  input_fingerprint text not null check (char_length(input_fingerprint) between 1 and 128),
  plan_status public.daily_prescription_plan_status not null,
  exam_date date,
  days_until_exam integer,
  daily_study_minutes integer not null check (daily_study_minutes between 5 and 720),
  estimated_minutes integer not null check (estimated_minutes >= 0),
  estimated_seconds integer not null check (estimated_seconds >= 0),
  available_seconds integer not null check (available_seconds > 0),
  due_count integer not null check (due_count >= 0),
  overdue_count integer not null check (overdue_count >= 0),
  new_count integer not null check (new_count >= 0),
  deferred_due_count integer not null check (deferred_due_count >= 0),
  priority_topics jsonb not null default '[]'::jsonb check (jsonb_typeof(priority_topics) = 'array'),
  seven_day_forecast jsonb not null default '[]'::jsonb
    check (jsonb_typeof(seven_day_forecast) = 'array' and jsonb_array_length(seven_day_forecast) = 7),
  generated_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint study_prescriptions_count_consistency check (overdue_count <= due_count),
  constraint study_prescriptions_time_order check (
    (started_at is null or started_at >= generated_at)
    and (completed_at is null or started_at is not null and completed_at >= started_at)
  ),
  unique (user_id, course_id, prescription_date, timezone, profile_version, algorithm_version, input_fingerprint)
);

create table public.study_prescription_items (
  id uuid primary key default gen_random_uuid(),
  prescription_id uuid not null references public.study_prescriptions(id) on delete cascade,
  learning_object_id uuid not null references public.learning_objects(id) on delete cascade,
  study_session_item_id uuid references public.study_session_items(id) on delete set null,
  queue_type public.daily_prescription_queue_type not null,
  queue_order integer not null check (queue_order > 0),
  estimated_seconds integer not null check (estimated_seconds > 0),
  reason_codes public.daily_prescription_reason_code[] not null check (cardinality(reason_codes) > 0),
  due_at_snapshot timestamptz,
  overdue_seconds_snapshot bigint not null default 0 check (overdue_seconds_snapshot >= 0),
  importance_snapshot public.importance_level not null,
  knowledge_item_id uuid not null references public.knowledge_items(id) on delete restrict,
  chapter_snapshot text not null default '' check (char_length(chapter_snapshot) <= 300),
  is_new boolean not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint study_prescription_items_queue_shape check (
    (queue_type = 'new_learning' and is_new)
    or (queue_type in ('overdue_review', 'due_review') and not is_new)
  ),
  unique (prescription_id, queue_order),
  unique (prescription_id, learning_object_id)
);

alter table public.study_sessions
  add column prescription_id uuid references public.study_prescriptions(id) on delete set null;

create index study_prescriptions_user_date_idx
  on public.study_prescriptions(user_id, prescription_date desc, generated_at desc);
create index study_prescriptions_course_date_idx
  on public.study_prescriptions(course_id, prescription_date desc, generated_at desc);
create index study_prescriptions_status_idx
  on public.study_prescriptions(user_id, plan_status, created_at desc);
create index study_prescription_items_pending_idx
  on public.study_prescription_items(prescription_id, queue_order)
  where completed_at is null;
create index study_sessions_prescription_idx
  on public.study_sessions(prescription_id)
  where prescription_id is not null;

create trigger study_prescriptions_set_updated_at
before update on public.study_prescriptions
for each row execute function public.set_updated_at();

alter table public.study_prescriptions enable row level security;
alter table public.study_prescription_items enable row level security;

create policy study_prescriptions_select_own
on public.study_prescriptions for select to authenticated
using (user_id = (select auth.uid()) and public.owns_course(course_id));
create policy study_prescriptions_insert_own
on public.study_prescriptions for insert to authenticated
with check (user_id = (select auth.uid()) and public.owns_course(course_id));
create policy study_prescriptions_update_own
on public.study_prescriptions for update to authenticated
using (user_id = (select auth.uid()) and public.owns_course(course_id))
with check (user_id = (select auth.uid()) and public.owns_course(course_id));
create policy study_prescriptions_delete_own
on public.study_prescriptions for delete to authenticated
using (user_id = (select auth.uid()) and public.owns_course(course_id));

create policy study_prescription_items_select_own
on public.study_prescription_items for select to authenticated
using (exists (
  select 1 from public.study_prescriptions sp
  where sp.id = prescription_id
    and sp.user_id = (select auth.uid())
    and public.owns_course(sp.course_id)
));
create policy study_prescription_items_insert_own
on public.study_prescription_items for insert to authenticated
with check (exists (
  select 1 from public.study_prescriptions sp
  where sp.id = prescription_id
    and sp.user_id = (select auth.uid())
    and public.owns_course(sp.course_id)
    and public.owns_learning_object(learning_object_id)
));
create policy study_prescription_items_update_own
on public.study_prescription_items for update to authenticated
using (exists (
  select 1 from public.study_prescriptions sp
  where sp.id = prescription_id
    and sp.user_id = (select auth.uid())
    and public.owns_course(sp.course_id)
))
with check (exists (
  select 1 from public.study_prescriptions sp
  where sp.id = prescription_id
    and sp.user_id = (select auth.uid())
    and public.owns_course(sp.course_id)
    and public.owns_learning_object(learning_object_id)
));
create policy study_prescription_items_delete_own
on public.study_prescription_items for delete to authenticated
using (exists (
  select 1 from public.study_prescriptions sp
  where sp.id = prescription_id
    and sp.user_id = (select auth.uid())
    and public.owns_course(sp.course_id)
));

-- Clients may read their snapshots. Mutation happens only through the RPCs
-- below, which derive ownership and reject stale profile versions/foreign rows.
revoke all on table public.study_prescriptions from anon, authenticated;
revoke all on table public.study_prescription_items from anon, authenticated;
grant select on table public.study_prescriptions to authenticated;
grant select on table public.study_prescription_items to authenticated;

create or replace function public.save_study_prescription(
  p_course_id uuid,
  p_prescription_date date,
  p_timezone text,
  p_profile_version integer,
  p_algorithm_version text,
  p_input_fingerprint text,
  p_plan_status public.daily_prescription_plan_status,
  p_exam_date date,
  p_days_until_exam integer,
  p_daily_study_minutes integer,
  p_estimated_minutes integer,
  p_estimated_seconds integer,
  p_available_seconds integer,
  p_due_count integer,
  p_overdue_count integer,
  p_new_count integer,
  p_deferred_due_count integer,
  p_priority_topics jsonb,
  p_seven_day_forecast jsonb,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile_version integer := 0;
  v_existing_id uuid;
  v_prescription_id uuid;
  v_item record;
  v_object_knowledge_id uuid;
  v_seen_object_ids uuid[] := '{}';
  v_item_count integer := 0;
begin
  if v_user_id is null or not public.owns_course(p_course_id) then
    raise exception 'Course not found';
  end if;
  if not exists (select 1 from public.courses where id = p_course_id and status = 'active') then
    raise exception 'Course is unavailable';
  end if;
  select profile_version into v_profile_version
  from public.course_study_profiles where course_id = p_course_id;
  v_profile_version := coalesce(v_profile_version, 0);
  if p_profile_version <> v_profile_version then
    raise exception 'Study profile has changed; regenerate the prescription';
  end if;
  if p_daily_study_minutes not between 5 and 720 or p_available_seconds <> p_daily_study_minutes * 60 then
    raise exception 'Study time budget is invalid';
  end if;
  if p_estimated_minutes < 0 or p_estimated_seconds < 0 or p_due_count < 0
     or p_overdue_count < 0 or p_overdue_count > p_due_count or p_new_count < 0
     or p_deferred_due_count < 0 then
    raise exception 'Prescription counts are invalid';
  end if;
  if jsonb_typeof(p_priority_topics) <> 'array' or jsonb_typeof(p_seven_day_forecast) <> 'array'
     or jsonb_array_length(p_seven_day_forecast) <> 7 or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) > 200 then
    raise exception 'Prescription snapshot is invalid';
  end if;

  select id into v_existing_id
  from public.study_prescriptions
  where user_id = v_user_id
    and course_id = p_course_id
    and prescription_date = p_prescription_date
    and timezone = p_timezone
    and profile_version = p_profile_version
    and algorithm_version = p_algorithm_version
    and input_fingerprint = p_input_fingerprint;
  if found then
    return jsonb_build_object('prescriptionId', v_existing_id, 'reused', true);
  end if;

  insert into public.study_prescriptions (
    user_id, course_id, prescription_date, timezone, profile_version, algorithm_version,
    input_fingerprint, plan_status, exam_date, days_until_exam, daily_study_minutes,
    estimated_minutes, estimated_seconds, available_seconds, due_count, overdue_count,
    new_count, deferred_due_count, priority_topics, seven_day_forecast, generated_at
  ) values (
    v_user_id, p_course_id, p_prescription_date, p_timezone, p_profile_version, p_algorithm_version,
    p_input_fingerprint, p_plan_status, p_exam_date, p_days_until_exam, p_daily_study_minutes,
    p_estimated_minutes, p_estimated_seconds, p_available_seconds, p_due_count, p_overdue_count,
    p_new_count, p_deferred_due_count, p_priority_topics, p_seven_day_forecast, now()
  ) returning id into v_prescription_id;

  for v_item in
    select * from jsonb_to_recordset(p_items) as item(
      learning_object_id uuid,
      queue_type text,
      queue_order integer,
      estimated_seconds integer,
      reason_codes text[],
      due_at_snapshot timestamptz,
      overdue_seconds_snapshot bigint,
      importance_snapshot text,
      knowledge_item_id uuid,
      chapter_snapshot text,
      is_new boolean
    )
  loop
    v_item_count := v_item_count + 1;
    if v_item.learning_object_id is null or v_item.knowledge_item_id is null
       or v_item.queue_order is null or v_item.queue_order <= 0
       or v_item.estimated_seconds is null or v_item.estimated_seconds <= 0
       or v_item.overdue_seconds_snapshot is null or v_item.overdue_seconds_snapshot < 0
       or v_item.reason_codes is null or cardinality(v_item.reason_codes) = 0
       or v_item.queue_type not in ('overdue_review', 'due_review', 'new_learning')
       or v_item.importance_snapshot not in ('essential', 'important', 'standard', 'advanced', 'excluded')
       or v_item.is_new <> (v_item.queue_type = 'new_learning') then
      raise exception 'Prescription item is invalid';
    end if;
    if v_item.learning_object_id = any(v_seen_object_ids) then
      raise exception 'Duplicate Learning Object in prescription';
    end if;
    if exists (
      select 1 from unnest(v_item.reason_codes) as reason
      where reason not in (
        'overdue', 'due_today', 'essential', 'important', 'repeated_again',
        'high_lapse_count', 'slow_response', 'low_retrievability', 'exam_soon',
        'chapter_undercovered', 'new_item_needed', 'prerequisite',
        'carryover_from_previous_plan'
      )
    ) then
      raise exception 'Prescription reason code is invalid';
    end if;
    select lo.knowledge_item_id into v_object_knowledge_id
    from public.learning_objects lo
    join public.knowledge_items ki on ki.id = lo.knowledge_item_id
    join public.courses c on c.id = ki.course_id
    where lo.id = v_item.learning_object_id
      and ki.id = v_item.knowledge_item_id
      and ki.course_id = p_course_id
      and c.user_id = v_user_id
      and c.status = 'active'
      and lo.status = 'approved'
      and lo.grounding_status = 'grounded';
    if not found or v_object_knowledge_id <> v_item.knowledge_item_id then
      raise exception 'Learning Object is unavailable for prescription';
    end if;
    insert into public.study_prescription_items (
      prescription_id, learning_object_id, queue_type, queue_order, estimated_seconds,
      reason_codes, due_at_snapshot, overdue_seconds_snapshot, importance_snapshot,
      knowledge_item_id, chapter_snapshot, is_new
    ) values (
      v_prescription_id, v_item.learning_object_id,
      v_item.queue_type::public.daily_prescription_queue_type, v_item.queue_order,
      v_item.estimated_seconds, v_item.reason_codes::public.daily_prescription_reason_code[],
      v_item.due_at_snapshot, v_item.overdue_seconds_snapshot,
      v_item.importance_snapshot::public.importance_level, v_item.knowledge_item_id,
      coalesce(v_item.chapter_snapshot, ''), v_item.is_new
    );
    v_seen_object_ids := array_append(v_seen_object_ids, v_item.learning_object_id);
  end loop;
  if v_item_count <> jsonb_array_length(p_items) then
    raise exception 'Prescription item count is invalid';
  end if;
  return jsonb_build_object('prescriptionId', v_prescription_id, 'reused', false);
end;
$$;

create or replace function public.start_study_prescription(p_prescription_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_prescription public.study_prescriptions%rowtype;
  v_existing_session_id uuid;
  v_session_id uuid;
  v_object_ids uuid[];
  v_pending_count integer;
  v_available_count integer;
  v_session_type text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select * into v_prescription
  from public.study_prescriptions
  where id = p_prescription_id and user_id = v_user_id and public.owns_course(course_id)
  for update;
  if not found then raise exception 'Prescription not found'; end if;
  if v_prescription.completed_at is not null then raise exception 'Prescription is already complete'; end if;
  select id into v_existing_session_id
  from public.study_sessions
  where prescription_id = v_prescription.id and user_id = v_user_id
    and status in ('active', 'paused')
  order by started_at desc limit 1;
  if found then
    return jsonb_build_object('sessionId', v_existing_session_id, 'reused', true);
  end if;

  select count(*), array_agg(spi.learning_object_id order by spi.queue_order)
  into v_pending_count, v_object_ids
  from public.study_prescription_items spi
  where spi.prescription_id = v_prescription.id and spi.completed_at is null;
  if v_pending_count = 0 then raise exception 'Prescription has no pending items'; end if;
  select count(*) into v_available_count
  from public.study_prescription_items spi
  join public.learning_objects lo on lo.id = spi.learning_object_id
  join public.knowledge_items ki on ki.id = lo.knowledge_item_id
  join public.courses c on c.id = ki.course_id
  where spi.prescription_id = v_prescription.id
    and spi.completed_at is null
    and lo.status = 'approved'
    and lo.grounding_status = 'grounded'
    and ki.course_id = v_prescription.course_id
    and c.user_id = v_user_id
    and c.status = 'active';
  if v_available_count <> v_pending_count then
    raise exception 'Prescription changed; regenerate before starting';
  end if;
  select case when bool_and(is_new) then 'new'
              when bool_and(not is_new) then 'review'
              else 'mixed' end
  into v_session_type
  from public.study_prescription_items
  where prescription_id = v_prescription.id and completed_at is null;

  v_session_id := public.create_study_session(
    v_prescription.course_id,
    'course'::public.study_session_mode,
    v_session_type,
    greatest(1, least(720, v_prescription.estimated_minutes)),
    v_prescription.timezone,
    v_object_ids
  );
  update public.study_sessions
  set prescription_id = v_prescription.id
  where id = v_session_id and user_id = v_user_id;
  update public.study_prescription_items spi
  set study_session_item_id = ssi.id
  from public.study_session_items ssi
  where spi.prescription_id = v_prescription.id
    and spi.completed_at is null
    and ssi.study_session_id = v_session_id
    and ssi.learning_object_id = spi.learning_object_id;
  update public.study_prescriptions
  set started_at = coalesce(started_at, now())
  where id = v_prescription.id;
  return jsonb_build_object('sessionId', v_session_id, 'reused', false);
end;
$$;

create or replace function public.delete_study_prescription(p_prescription_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_deleted_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  delete from public.study_prescriptions
  where id = p_prescription_id
    and user_id = v_user_id
    and started_at is null
    and public.owns_course(course_id)
  returning id into v_deleted_id;
  if v_deleted_id is null then raise exception 'Prescription not found or already started'; end if;
  return v_deleted_id;
end;
$$;

create or replace function public.sync_study_prescription_item_completion()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_prescription_id uuid;
begin
  if old.completed_at is not null or new.completed_at is null then return new; end if;
  select prescription_id into v_prescription_id from public.study_sessions where id = new.study_session_id;
  if v_prescription_id is null then return new; end if;
  update public.study_prescription_items
  set completed_at = new.completed_at
  where prescription_id = v_prescription_id
    and study_session_item_id = new.id
    and completed_at is null;
  if not exists (
    select 1 from public.study_prescription_items
    where prescription_id = v_prescription_id and completed_at is null
  ) then
    update public.study_prescriptions
    set completed_at = coalesce(completed_at, new.completed_at)
    where id = v_prescription_id;
  end if;
  return new;
end;
$$;

create trigger sync_study_prescription_item_completion_trigger
after update of completed_at on public.study_session_items
for each row execute function public.sync_study_prescription_item_completion();

revoke all on function public.save_study_prescription(uuid, date, text, integer, text, text, public.daily_prescription_plan_status, date, integer, integer, integer, integer, integer, integer, integer, integer, integer, jsonb, jsonb, jsonb) from public;
revoke all on function public.start_study_prescription(uuid) from public;
revoke all on function public.delete_study_prescription(uuid) from public;
revoke all on function public.save_study_prescription(uuid, date, text, integer, text, text, public.daily_prescription_plan_status, date, integer, integer, integer, integer, integer, integer, integer, integer, integer, jsonb, jsonb, jsonb) from anon;
revoke all on function public.start_study_prescription(uuid) from anon;
revoke all on function public.delete_study_prescription(uuid) from anon;
revoke all on function public.sync_study_prescription_item_completion() from public;
grant execute on function public.save_study_prescription(uuid, date, text, integer, text, text, public.daily_prescription_plan_status, date, integer, integer, integer, integer, integer, integer, integer, integer, integer, jsonb, jsonb, jsonb) to authenticated;
grant execute on function public.start_study_prescription(uuid) to authenticated;
grant execute on function public.delete_study_prescription(uuid) to authenticated;
