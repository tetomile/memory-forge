-- Phase 6 P6-06: first-party, privacy-safe product event observations.
-- Product events never replace review logs/states, sessions, prescriptions,
-- feedback, or grounding records as the source of truth for domain state.

create type public.product_event_name as enum (
  'dashboard_viewed', 'dashboard_course_selected', 'quality_review_opened', 'recent_session_opened',
  'course_created', 'study_profile_created', 'study_profile_updated',
  'document_upload_started', 'document_upload_completed', 'document_processing_completed',
  'document_processing_failed', 'document_ocr_required',
  'learning_objects_generated', 'learning_object_approved', 'learning_object_edited',
  'learning_object_rejected', 'grounding_recheck_requested', 'grounding_recheck_completed',
  'study_prescription_viewed', 'study_prescription_started', 'study_prescription_regenerated',
  'study_prescription_completed', 'study_session_started', 'study_session_resumed',
  'study_session_completed', 'recall_attempt_completed', 'quality_feedback_submitted',
  'quality_feedback_removed', 'activation_milestone_reached', 'user_activated'
);

create type public.product_event_source as enum (
  'server_action', 'route_handler', 'rpc', 'background_job', 'client_interaction'
);

create type public.product_event_route_key as enum (
  'dashboard', 'course_detail', 'document_detail', 'learning_object_list',
  'learning_object_detail', 'study_session', 'study_result', 'quality_review',
  'onboarding', 'upload', 'materials', 'settings'
);

create or replace function public.product_event_properties_are_safe(value jsonb)
returns boolean
language plpgsql
immutable
strict
set search_path = ''
as $$
declare
  entry record;
begin
  if pg_catalog.jsonb_typeof(value) <> 'object'
     or octet_length(value::text) > 4096 then
    return false;
  end if;
  for entry in select * from pg_catalog.jsonb_each(value) loop
    if entry.key !~ '^[a-z_][a-z0-9_]{0,47}$'
       or entry.key ~* '(email|name|pdf|file|path|url|excerpt|content|prompt|answer|comment|goal|token|secret|key|ip|agent|device_id|cookie|fingerprint|text|body)'
       or pg_catalog.jsonb_typeof(entry.value) not in ('string', 'number', 'boolean')
       or (pg_catalog.jsonb_typeof(entry.value) = 'string'
           and (char_length(entry.value #>> '{}') > 80 or entry.value #>> '{}' ~ '(https?://|www\\.|[\r\n])')) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

create or replace function public.product_event_property_is_allowed(
  p_event_name public.product_event_name,
  p_key text
)
returns boolean
language sql
immutable
strict
set search_path = ''
as $$
  select case p_event_name
    when 'dashboard_viewed' then p_key in ('device_class')
    when 'dashboard_course_selected' then false
    when 'quality_review_opened' then p_key in ('grounding_status')
    when 'recent_session_opened' then false
    when 'course_created' then p_key in ('exam_type', 'profile_version')
    when 'study_profile_created' then p_key in ('exam_type', 'profile_version')
    when 'study_profile_updated' then p_key in ('exam_type', 'profile_version')
    when 'document_upload_started' then p_key in ('count')
    when 'document_upload_completed' then p_key in ('count', 'duration_ms')
    when 'document_processing_completed' then p_key in ('duration_ms', 'count')
    when 'document_processing_failed' then p_key in ('error_category')
    when 'document_ocr_required' then false
    when 'learning_objects_generated' then p_key in ('generation_count', 'provider_id', 'model_id', 'prompt_version')
    when 'learning_object_approved' then p_key in ('question_type', 'grounding_status')
    when 'learning_object_edited' then p_key in ('question_type')
    when 'learning_object_rejected' then p_key in ('question_type', 'reason_code')
    when 'grounding_recheck_requested' then false
    when 'grounding_recheck_completed' then p_key in ('grounding_status', 'duration_ms')
    when 'study_prescription_viewed' then p_key in ('plan_status', 'estimated_minutes', 'queue_type')
    when 'study_prescription_started' then p_key in ('plan_status', 'estimated_minutes', 'reused')
    when 'study_prescription_regenerated' then p_key in ('plan_status', 'estimated_minutes')
    when 'study_prescription_completed' then p_key in ('plan_status', 'actual_minutes', 'completion_rate')
    when 'study_session_started' then p_key in ('queue_type', 'estimated_minutes')
    when 'study_session_resumed' then false
    when 'study_session_completed' then p_key in ('actual_minutes', 'completion_rate', 'recall_count')
    when 'recall_attempt_completed' then p_key in ('question_type', 'duration_ms', 'queue_type')
    when 'quality_feedback_submitted' then p_key in ('feedback_type', 'question_type', 'grounding_status')
    when 'quality_feedback_removed' then p_key in ('feedback_type', 'question_type')
    when 'activation_milestone_reached' then p_key in ('milestone')
    when 'user_activated' then p_key in ('milestone')
    else false
  end;
$$;

create table public.product_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_name public.product_event_name not null,
  event_version smallint not null check (event_version between 1 and 100),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  source public.product_event_source not null,
  route_key public.product_event_route_key not null,
  course_id uuid references public.courses(id) on delete set null,
  document_id uuid references public.documents(id) on delete set null,
  knowledge_item_id uuid references public.knowledge_items(id) on delete set null,
  learning_object_id uuid references public.learning_objects(id) on delete set null,
  prescription_id uuid references public.study_prescriptions(id) on delete set null,
  study_session_id uuid references public.study_sessions(id) on delete set null,
  review_log_id uuid references public.review_logs(id) on delete set null,
  feedback_id uuid references public.learning_object_feedback(id) on delete set null,
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 180 and idempotency_key ~ '^[A-Za-z0-9:_-]+$'),
  properties jsonb not null default '{}'::jsonb check (public.product_event_properties_are_safe(properties)),
  app_version text check (app_version is null or app_version ~ '^[A-Za-z0-9._+-]{1,80}$'),
  created_at timestamptz not null default now(),
  unique (user_id, event_name, idempotency_key)
);

create index product_events_user_occurred_idx on public.product_events(user_id, occurred_at desc);
create index product_events_name_occurred_idx on public.product_events(event_name, occurred_at desc);
create index product_events_course_occurred_idx on public.product_events(course_id, occurred_at desc) where course_id is not null;
create index product_events_session_idx on public.product_events(study_session_id) where study_session_id is not null;
create index product_events_prescription_idx on public.product_events(prescription_id) where prescription_id is not null;
create index product_events_milestone_idx on public.product_events(user_id, event_name, occurred_at)
  where event_name in ('activation_milestone_reached', 'user_activated');
create index product_events_retention_purge_idx on public.product_events(received_at);

alter table public.product_events enable row level security;
create policy product_events_select_own on public.product_events for select to authenticated
using (user_id = (select auth.uid()));

revoke all on table public.product_events from anon, authenticated;
grant select on table public.product_events to authenticated;

create or replace function public.record_product_event(
  p_event_name public.product_event_name,
  p_event_version smallint,
  p_occurred_at timestamptz,
  p_source public.product_event_source,
  p_route_key public.product_event_route_key,
  p_course_id uuid,
  p_document_id uuid,
  p_knowledge_item_id uuid,
  p_learning_object_id uuid,
  p_prescription_id uuid,
  p_study_session_id uuid,
  p_review_log_id uuid,
  p_feedback_id uuid,
  p_idempotency_key text,
  p_properties jsonb,
  p_app_version text default null
)
returns table(id uuid, inserted boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_id uuid;
  property_entry record;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_event_version not between 1 and 100
     or p_occurred_at is null
     or p_occurred_at < now() - interval '30 days'
     or p_occurred_at > now() + interval '5 minutes'
     or p_idempotency_key !~ '^[A-Za-z0-9:_-]{1,180}$'
     or not public.product_event_properties_are_safe(p_properties)
     or (p_app_version is not null and p_app_version !~ '^[A-Za-z0-9._+-]{1,80}$') then
    raise exception 'Product event is invalid';
  end if;
  for property_entry in select * from pg_catalog.jsonb_each(p_properties) loop
    if not public.product_event_property_is_allowed(p_event_name, property_entry.key) then
      raise exception 'Product event property is not allowed';
    end if;
  end loop;

  if p_course_id is not null and not public.owns_course(p_course_id) then raise exception 'Course not found'; end if;
  if p_document_id is not null and not public.owns_document(p_document_id) then raise exception 'Document not found'; end if;
  if p_knowledge_item_id is not null and not public.owns_knowledge_item(p_knowledge_item_id) then raise exception 'Knowledge Item not found'; end if;
  if p_learning_object_id is not null and not public.owns_learning_object(p_learning_object_id) then raise exception 'Learning Object not found'; end if;
  if p_prescription_id is not null and not exists (
    select 1 from public.study_prescriptions sp where sp.id = p_prescription_id and sp.user_id = v_user_id and public.owns_course(sp.course_id)
  ) then raise exception 'Prescription not found'; end if;
  if p_study_session_id is not null and not exists (
    select 1 from public.study_sessions ss where ss.id = p_study_session_id and ss.user_id = v_user_id
  ) then raise exception 'Study session not found'; end if;
  if p_review_log_id is not null and not exists (
    select 1 from public.review_logs rl where rl.id = p_review_log_id and rl.user_id = v_user_id
  ) then raise exception 'Review log not found'; end if;
  if p_feedback_id is not null and not exists (
    select 1 from public.learning_object_feedback lf where lf.id = p_feedback_id and lf.user_id = v_user_id and public.owns_learning_object(lf.learning_object_id)
  ) then raise exception 'Feedback not found'; end if;

  insert into public.product_events (
    user_id, event_name, event_version, occurred_at, source, route_key,
    course_id, document_id, knowledge_item_id, learning_object_id, prescription_id,
    study_session_id, review_log_id, feedback_id, idempotency_key, properties, app_version
  ) values (
    v_user_id, p_event_name, p_event_version, p_occurred_at, p_source, p_route_key,
    p_course_id, p_document_id, p_knowledge_item_id, p_learning_object_id, p_prescription_id,
    p_study_session_id, p_review_log_id, p_feedback_id, p_idempotency_key, p_properties, p_app_version
  ) on conflict (user_id, event_name, idempotency_key) do nothing
  returning product_events.id into v_id;
  if found then
    return query select v_id, true;
    return;
  end if;
  select pe.id into v_id from public.product_events pe
  where pe.user_id = v_user_id and pe.event_name = p_event_name and pe.idempotency_key = p_idempotency_key;
  return query select v_id, false;
end;
$$;

-- Snapshot only metadata needed to judge valid recall and WVRR. Existing raw
-- answer storage predates this migration; Product Events never copy it.
alter table public.review_logs
  add column learning_object_type_snapshot public.learning_object_type,
  add column approved_at_review boolean,
  add column grounding_status_at_review public.learning_object_grounding_status,
  add column answer_submitted_before_reveal boolean not null default false,
  add column previous_exposure_at timestamptz,
  add column immediate_relearning_at_review boolean not null default false,
  add column is_test_data boolean not null default false;

create or replace function public.capture_review_log_metric_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select lo.type, lo.status = 'approved'::public.learning_object_status, lo.grounding_status
  into new.learning_object_type_snapshot, new.approved_at_review, new.grounding_status_at_review
  from public.learning_objects lo where lo.id = new.learning_object_id;
  new.answer_submitted_before_reveal := char_length(btrim(new.user_answer)) > 0;
  new.immediate_relearning_at_review := coalesce(new.previous_state in ('learning', 'relearning'), false)
    or coalesce(new.next_state = 'relearning', false);
  select rl.reviewed_at into new.previous_exposure_at
  from public.review_logs rl
  where rl.user_id = new.user_id and rl.learning_object_id = new.learning_object_id and rl.reviewed_at < new.reviewed_at
  order by rl.reviewed_at desc, rl.created_at desc limit 1;
  return new;
end;
$$;

create trigger capture_review_log_metric_snapshot
before insert on public.review_logs
for each row execute function public.capture_review_log_metric_snapshot();

create index review_logs_valid_recall_metrics_idx
on public.review_logs(user_id, reviewed_at desc)
where approved_at_review and grounding_status_at_review = 'grounded' and answer_submitted_before_reveal and not is_test_data;

create or replace function public.refresh_own_activation_milestones()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_account_created_at timestamptz;
  v_course_configured boolean;
  v_document_uploaded boolean;
  v_document_processed boolean;
  v_approved_grounded_count integer;
  v_recall_attempt_count integer;
  v_first_value_at timestamptz;
  v_activated_at timestamptz;
  v_all_complete boolean;
  v_milestone text;
  v_completed text[] := '{}';
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select created_at into v_account_created_at from auth.users where id = v_user_id;
  if v_account_created_at is null then raise exception 'User not found'; end if;
  select exists(select 1 from public.courses c where c.user_id = v_user_id and c.status <> 'deleted') into v_course_configured;
  select exists(select 1 from public.documents d join public.courses c on c.id = d.course_id where c.user_id = v_user_id) into v_document_uploaded;
  select exists(
    select 1 from public.documents d join public.courses c on c.id = d.course_id
    where c.user_id = v_user_id and d.extraction_status = 'completed'
      and exists(select 1 from public.processing_jobs pj where pj.document_id = d.id and pj.job_type = 'extract_text' and pj.status = 'completed')
  ) into v_document_processed;
  select count(*) into v_approved_grounded_count
  from public.learning_objects lo join public.knowledge_items ki on ki.id = lo.knowledge_item_id join public.courses c on c.id = ki.course_id
  where c.user_id = v_user_id and lo.status = 'approved' and lo.grounding_status = 'grounded';
  select count(*), min(rl.reviewed_at) into v_recall_attempt_count, v_first_value_at
  from public.review_logs rl
  where rl.user_id = v_user_id and rl.approved_at_review and rl.grounding_status_at_review = 'grounded'
    and rl.answer_submitted_before_reveal and rl.study_session_id is not null and not rl.is_test_data;

  foreach v_milestone in array array['course_configured', 'document_uploaded', 'document_processed', 'ten_verified_objects', 'five_recall_attempts'] loop
    if (v_milestone = 'course_configured' and v_course_configured)
       or (v_milestone = 'document_uploaded' and v_document_uploaded)
       or (v_milestone = 'document_processed' and v_document_processed)
       or (v_milestone = 'ten_verified_objects' and v_approved_grounded_count >= 10)
       or (v_milestone = 'five_recall_attempts' and v_recall_attempt_count >= 5) then
      v_completed := array_append(v_completed, v_milestone);
      insert into public.product_events (user_id, event_name, event_version, occurred_at, source, route_key, idempotency_key, properties)
      values (v_user_id, 'activation_milestone_reached', 1, now(), 'rpc', 'onboarding', 'activation:' || v_milestone, jsonb_build_object('milestone', v_milestone))
      on conflict (user_id, event_name, idempotency_key) do nothing;
    end if;
  end loop;
  v_all_complete := cardinality(v_completed) = 5;
  if v_all_complete then
    insert into public.product_events (user_id, event_name, event_version, occurred_at, source, route_key, idempotency_key, properties)
    values (v_user_id, 'user_activated', 1, now(), 'rpc', 'onboarding', 'activation:activated', jsonb_build_object('milestone', 'activated'))
    on conflict (user_id, event_name, idempotency_key) do nothing;
    v_completed := array_append(v_completed, 'activated');
  end if;
  select pe.occurred_at into v_activated_at from public.product_events pe
  where pe.user_id = v_user_id and pe.event_name = 'user_activated' and pe.idempotency_key = 'activation:activated';
  return jsonb_build_object(
    'accountCreatedAt', v_account_created_at,
    'courseConfigured', v_course_configured,
    'documentUploaded', v_document_uploaded,
    'documentProcessed', v_document_processed,
    'approvedGroundedCount', v_approved_grounded_count,
    'recallAttemptCount', v_recall_attempt_count,
    'activated', v_all_complete,
    'activatedWithin24Hours', v_all_complete and v_activated_at <= v_account_created_at + interval '24 hours',
    'activatedAt', v_activated_at,
    'completedMilestones', v_completed,
    'missingMilestones', array(select value from unnest(array['course_configured', 'document_uploaded', 'document_processed', 'ten_verified_objects', 'five_recall_attempts', 'activated']) value where value <> all(v_completed)),
    'timeToFirstValueSeconds', case when v_first_value_at is null then null else floor(extract(epoch from v_first_value_at - v_account_created_at))::integer end,
    'timeToActivationSeconds', case when v_activated_at is null then null else floor(extract(epoch from v_activated_at - v_account_created_at))::integer end
  );
end;
$$;

create or replace function public.get_own_retention_metrics()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_account_created_at timestamptz;
  v_timezone text := 'Asia/Tokyo';
  v_d1 boolean;
  v_d7 boolean;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select au.created_at, coalesce(p.timezone, 'Asia/Tokyo') into v_account_created_at, v_timezone
  from auth.users au left join public.profiles p on p.id = au.id where au.id = v_user_id;
  if v_account_created_at is null then raise exception 'User not found'; end if;
  if not exists(select 1 from pg_catalog.pg_timezone_names where name = v_timezone) then v_timezone := 'Asia/Tokyo'; end if;
  select exists(
    select 1 from public.review_logs rl
    where rl.user_id = v_user_id and rl.approved_at_review and rl.grounding_status_at_review = 'grounded'
      and rl.answer_submitted_before_reveal and rl.study_session_id is not null and not rl.is_test_data
      and (rl.reviewed_at at time zone v_timezone)::date = ((v_account_created_at at time zone v_timezone)::date + 1)
    union all
    select 1 from public.study_sessions ss where ss.user_id = v_user_id and ss.status = 'completed' and ss.ended_at is not null
      and (ss.ended_at at time zone v_timezone)::date = ((v_account_created_at at time zone v_timezone)::date + 1)
  ) into v_d1;
  select exists(
    select 1 from public.review_logs rl
    where rl.user_id = v_user_id and rl.approved_at_review and rl.grounding_status_at_review = 'grounded'
      and rl.answer_submitted_before_reveal and rl.study_session_id is not null and not rl.is_test_data
      and (rl.reviewed_at at time zone v_timezone)::date = ((v_account_created_at at time zone v_timezone)::date + 7)
    union all
    select 1 from public.study_sessions ss where ss.user_id = v_user_id and ss.status = 'completed' and ss.ended_at is not null
      and (ss.ended_at at time zone v_timezone)::date = ((v_account_created_at at time zone v_timezone)::date + 7)
  ) into v_d7;
  return jsonb_build_object('timezone', v_timezone, 'd1Active', v_d1, 'd7Active', v_d7);
end;
$$;

create or replace function public.get_own_weekly_verified_retained_recalls()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_current_count integer;
  v_previous_count integer;
  v_courses jsonb;
  v_types jsonb;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  with qualified as (
    select rl.*, ki.course_id
    from public.review_logs rl join public.learning_objects lo on lo.id = rl.learning_object_id
    join public.knowledge_items ki on ki.id = lo.knowledge_item_id
    where rl.user_id = v_user_id and rl.approved_at_review and rl.grounding_status_at_review = 'grounded'
      and rl.answer_submitted_before_reveal and not rl.is_test_data and rl.rating in ('good', 'easy')
      and rl.previous_exposure_at is not null and rl.reviewed_at - rl.previous_exposure_at >= interval '24 hours'
      and not rl.immediate_relearning_at_review
  ), current_week as (select * from qualified where reviewed_at > now() - interval '7 days' and reviewed_at <= now()),
  previous_week as (select * from qualified where reviewed_at > now() - interval '14 days' and reviewed_at <= now() - interval '7 days')
  select (select count(*) from current_week), (select count(*) from previous_week),
    coalesce((select jsonb_agg(jsonb_build_object('courseId', course_id, 'count', count) order by course_id) from (select course_id, count(*)::integer as count from current_week group by course_id) grouped), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('questionType', learning_object_type_snapshot, 'count', count) order by learning_object_type_snapshot) from (select learning_object_type_snapshot, count(*)::integer as count from current_week group by learning_object_type_snapshot) grouped), '[]'::jsonb)
  into v_current_count, v_previous_count, v_courses, v_types;
  return jsonb_build_object(
    'currentWeekCount', coalesce(v_current_count, 0), 'previousWeekCount', coalesce(v_previous_count, 0),
    'weekOverWeekChange', case when coalesce(v_previous_count, 0) = 0 then null else (v_current_count - v_previous_count)::numeric / v_previous_count end,
    'courseBreakdown', v_courses, 'questionTypeBreakdown', v_types
  );
end;
$$;

-- Raw events are retained for 180 days. This operation has no automatic cron;
-- run it from a protected service-role maintenance environment.
create or replace function public.purge_product_events(p_before timestamptz default now() - interval '180 days')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_deleted integer;
begin
  delete from public.product_events where received_at < p_before;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

-- Service-role-only aggregate for a protected operational job. It exposes no
-- user rows or raw content; domain tables remain authoritative where noted.
create or replace function public.get_product_metric_summary(p_start timestamptz, p_end timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_users integer;
  v_activated integer;
  v_activated_24h integer;
  v_dashboard_users integer;
  v_prescription_start_users integer;
  v_prescriptions integer;
  v_completed_prescriptions integer;
  v_feedback integer;
  v_wrong integer;
  v_weak integer;
  v_median_ttfv numeric;
  v_median_activation numeric;
  v_wvrr integer;
  v_course_recall jsonb;
  v_type_recall jsonb;
  v_plan_completion jsonb;
begin
  if p_start is null or p_end is null or p_end <= p_start or p_end - p_start > interval '366 days' then
    raise exception 'Metric range is invalid';
  end if;
  select count(*) into v_users from auth.users au where au.created_at >= p_start and au.created_at < p_end;
  select count(*) into v_activated from public.product_events pe where pe.event_name = 'user_activated' and pe.occurred_at >= p_start and pe.occurred_at < p_end;
  select count(*) into v_activated_24h from public.product_events pe join auth.users au on au.id = pe.user_id
  where pe.event_name = 'user_activated' and pe.occurred_at >= p_start and pe.occurred_at < p_end and pe.occurred_at <= au.created_at + interval '24 hours';
  select count(distinct user_id) into v_dashboard_users from public.product_events where event_name = 'dashboard_viewed' and occurred_at >= p_start and occurred_at < p_end;
  select count(distinct user_id) into v_prescription_start_users from public.product_events where event_name = 'study_prescription_started' and occurred_at >= p_start and occurred_at < p_end;
  select count(*), count(*) filter (where completed_at is not null) into v_prescriptions, v_completed_prescriptions from public.study_prescriptions where generated_at >= p_start and generated_at < p_end;
  select count(*), count(*) filter (where feedback_type = 'wrong'), count(*) filter (where feedback_type = 'weak_evidence')
  into v_feedback, v_wrong, v_weak from public.learning_object_feedback where created_at >= p_start and created_at < p_end;
  select percentile_cont(0.5) within group (order by extract(epoch from first_recall_at - account_created_at)) into v_median_ttfv from (
    select au.id, au.created_at as account_created_at, min(rl.reviewed_at) as first_recall_at
    from auth.users au join public.review_logs rl on rl.user_id = au.id
    where rl.approved_at_review and rl.grounding_status_at_review = 'grounded' and rl.answer_submitted_before_reveal and rl.study_session_id is not null and not rl.is_test_data
      and rl.reviewed_at >= p_start and rl.reviewed_at < p_end
    group by au.id, au.created_at
  ) values;
  select percentile_cont(0.5) within group (order by extract(epoch from pe.occurred_at - au.created_at)) into v_median_activation
  from public.product_events pe join auth.users au on au.id = pe.user_id where pe.event_name = 'user_activated' and pe.occurred_at >= p_start and pe.occurred_at < p_end;
  select count(*) into v_wvrr from public.review_logs rl where rl.reviewed_at >= greatest(p_start, now() - interval '7 days') and rl.reviewed_at < least(p_end, now())
    and rl.approved_at_review and rl.grounding_status_at_review = 'grounded' and rl.answer_submitted_before_reveal and not rl.is_test_data
    and rl.rating in ('good', 'easy') and rl.previous_exposure_at is not null and rl.reviewed_at - rl.previous_exposure_at >= interval '24 hours' and not rl.immediate_relearning_at_review;
  select coalesce(jsonb_agg(jsonb_build_object('courseId', course_id, 'recallCount', recall_count) order by course_id), '[]'::jsonb) into v_course_recall from (
    select ki.course_id, count(*)::integer as recall_count from public.review_logs rl join public.learning_objects lo on lo.id = rl.learning_object_id join public.knowledge_items ki on ki.id = lo.knowledge_item_id
    where rl.reviewed_at >= p_start and rl.reviewed_at < p_end group by ki.course_id
  ) grouped;
  select coalesce(jsonb_agg(jsonb_build_object('questionType', learning_object_type_snapshot, 'recallCount', recall_count) order by learning_object_type_snapshot), '[]'::jsonb) into v_type_recall from (
    select learning_object_type_snapshot, count(*)::integer as recall_count from public.review_logs where reviewed_at >= p_start and reviewed_at < p_end and learning_object_type_snapshot is not null group by learning_object_type_snapshot
  ) grouped;
  select coalesce(jsonb_agg(jsonb_build_object('planStatus', plan_status, 'total', total, 'completed', completed, 'completionRate', case when total = 0 then 0 else completed::numeric / total end) order by plan_status), '[]'::jsonb) into v_plan_completion from (
    select plan_status, count(*)::integer as total, count(*) filter (where completed_at is not null)::integer as completed from public.study_prescriptions where generated_at >= p_start and generated_at < p_end group by plan_status
  ) grouped;
  return jsonb_build_object(
    'activationRate', case when v_users = 0 then 0 else v_activated::numeric / v_users end,
    'activationWithin24HoursRate', case when v_users = 0 then 0 else v_activated_24h::numeric / v_users end,
    'medianTimeToFirstValueSeconds', v_median_ttfv,
    'medianTimeToActivationSeconds', v_median_activation,
    'dashboardToPrescriptionStartConversion', case when v_dashboard_users = 0 then 0 else v_prescription_start_users::numeric / v_dashboard_users end,
    'prescriptionCompletionRate', case when v_prescriptions = 0 then 0 else v_completed_prescriptions::numeric / v_prescriptions end,
    'qualityFeedbackSubmissionRate', case when v_prescriptions = 0 then 0 else v_feedback::numeric / v_prescriptions end,
    'wrongReportRate', case when v_feedback = 0 then 0 else v_wrong::numeric / v_feedback end,
    'weakEvidenceReportRate', case when v_feedback = 0 then 0 else v_weak::numeric / v_feedback end,
    'weeklyVerifiedRetainedRecalls', v_wvrr,
    'courseRecall', v_course_recall, 'questionTypeRecall', v_type_recall, 'planStatusCompletion', v_plan_completion
  );
end;
$$;

revoke all on function public.record_product_event(public.product_event_name, smallint, timestamptz, public.product_event_source, public.product_event_route_key, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, jsonb, text) from public, anon;
grant execute on function public.record_product_event(public.product_event_name, smallint, timestamptz, public.product_event_source, public.product_event_route_key, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, jsonb, text) to authenticated;
revoke all on function public.refresh_own_activation_milestones() from public, anon;
grant execute on function public.refresh_own_activation_milestones() to authenticated;
revoke all on function public.get_own_retention_metrics() from public, anon;
grant execute on function public.get_own_retention_metrics() to authenticated;
revoke all on function public.get_own_weekly_verified_retained_recalls() from public, anon;
grant execute on function public.get_own_weekly_verified_retained_recalls() to authenticated;
revoke all on function public.purge_product_events(timestamptz) from public, anon, authenticated;
grant execute on function public.purge_product_events(timestamptz) to service_role;
revoke all on function public.get_product_metric_summary(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.get_product_metric_summary(timestamptz, timestamptz) to service_role;
