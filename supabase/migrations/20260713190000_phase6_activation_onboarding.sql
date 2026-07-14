-- Phase 6 P6-07: UX-only onboarding state and owner-isolated sample-course reservation.
-- Activation remains derived from the P6-06 domain tables; this state never decides it.

create type public.onboarding_selected_path as enum ('own_document', 'sample_course');
create type public.onboarding_step as enum (
  'welcome', 'path_selection', 'profile_setup', 'course_ready',
  'document_uploaded', 'document_processing', 'document_processed',
  'verified_objects_ready', 'first_study_ready', 'recall_in_progress', 'activated'
);

alter type public.product_event_name add value if not exists 'onboarding_started';
alter type public.product_event_name add value if not exists 'onboarding_path_selected';
alter type public.product_event_name add value if not exists 'onboarding_step_viewed';
alter type public.product_event_name add value if not exists 'onboarding_step_completed';
alter type public.product_event_name add value if not exists 'onboarding_resumed';
alter type public.product_event_name add value if not exists 'onboarding_dismissed';
alter type public.product_event_name add value if not exists 'sample_course_created';
alter type public.product_event_name add value if not exists 'onboarding_completed';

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
       or (entry.key ~* '(email|name|pdf|file|path|url|excerpt|content|prompt|answer|comment|goal|token|secret|key|ip|agent|device_id|cookie|fingerprint|text|body)'
           and entry.key <> 'selected_path')
       or pg_catalog.jsonb_typeof(entry.value) not in ('string', 'number', 'boolean')
       or (pg_catalog.jsonb_typeof(entry.value) = 'string'
           and (char_length(entry.value #>> '{}') > 80 or entry.value #>> '{}' ~ '(https?://|www\\.|[\r\n])')) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

alter table public.courses
  add column sample_version smallint check (sample_version between 1 and 100);

create unique index courses_user_sample_version_unique
  on public.courses(user_id, sample_version)
  where sample_version is not null;

create table public.user_onboarding_states (
  user_id uuid primary key references auth.users(id) on delete cascade,
  onboarding_version smallint not null default 1 check (onboarding_version between 1 and 100),
  selected_path public.onboarding_selected_path,
  last_step public.onboarding_step not null default 'welcome',
  sample_course_id uuid references public.courses(id) on delete set null,
  started_at timestamptz,
  dismissed_at timestamptz,
  resumed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index user_onboarding_states_active_idx
  on public.user_onboarding_states(updated_at desc)
  where completed_at is null;

create or replace function public.validate_onboarding_sample_course_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.sample_course_id is not null and not exists (
    select 1 from public.courses c
    where c.id = new.sample_course_id
      and c.user_id = new.user_id
      and c.sample_version is not null
  ) then
    raise exception 'Sample course must belong to the onboarding user';
  end if;
  return new;
end;
$$;

create trigger user_onboarding_states_validate_sample_course
before insert or update of user_id, sample_course_id on public.user_onboarding_states
for each row execute function public.validate_onboarding_sample_course_owner();

create trigger user_onboarding_states_set_updated_at
before update on public.user_onboarding_states
for each row execute function public.set_updated_at();

alter table public.user_onboarding_states enable row level security;
create policy user_onboarding_states_select_own on public.user_onboarding_states for select to authenticated
using (user_id = (select auth.uid()));

-- State mutation is RPC-only so a browser cannot forge another user's state,
-- set completion itself, or attach a foreign/non-sample course.
revoke all on table public.user_onboarding_states from anon, authenticated;
grant select on table public.user_onboarding_states to authenticated;

create or replace function public.save_own_onboarding_state(
  p_onboarding_version smallint,
  p_selected_path public.onboarding_selected_path,
  p_last_step public.onboarding_step,
  p_sample_course_id uuid,
  p_action text
)
returns public.user_onboarding_states
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_state public.user_onboarding_states%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_onboarding_version not between 1 and 100
     or p_action not in ('start', 'select_path', 'view_step', 'dismiss', 'resume', 'progress') then
    raise exception 'Onboarding state is invalid';
  end if;
  if p_last_step = 'activated' then
    raise exception 'Activation state is derived from domain progress';
  end if;
  if p_selected_path = 'sample_course' and p_sample_course_id is not null and not exists (
    select 1 from public.courses c
    where c.id = p_sample_course_id and c.user_id = v_user_id and c.sample_version is not null
  ) then
    raise exception 'Sample course not found';
  end if;
  if p_selected_path = 'own_document' and p_sample_course_id is not null then
    raise exception 'Own-document onboarding cannot attach a sample course';
  end if;

  insert into public.user_onboarding_states (
    user_id, onboarding_version, selected_path, last_step, sample_course_id,
    started_at, dismissed_at, resumed_at
  ) values (
    v_user_id, p_onboarding_version, p_selected_path, p_last_step, p_sample_course_id,
    now(), case when p_action = 'dismiss' then now() else null end,
    case when p_action = 'resume' then now() else null end
  ) on conflict (user_id) do update set
    onboarding_version = excluded.onboarding_version,
    selected_path = coalesce(excluded.selected_path, user_onboarding_states.selected_path),
    last_step = excluded.last_step,
    sample_course_id = case
      when excluded.selected_path = 'own_document' then null
      else coalesce(excluded.sample_course_id, user_onboarding_states.sample_course_id)
    end,
    started_at = coalesce(user_onboarding_states.started_at, now()),
    dismissed_at = case when p_action = 'dismiss' then now()
                        when p_action = 'resume' then null
                        else user_onboarding_states.dismissed_at end,
    resumed_at = case when p_action = 'resume' then now() else user_onboarding_states.resumed_at end
  returning * into v_state;
  return v_state;
end;
$$;

create or replace function public.reconcile_own_onboarding_completion()
returns public.user_onboarding_states
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_activation jsonb;
  v_state public.user_onboarding_states%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  v_activation := public.refresh_own_activation_milestones();
  if coalesce((v_activation ->> 'activated')::boolean, false) then
    update public.user_onboarding_states
    set completed_at = coalesce(completed_at, now()), last_step = 'activated', dismissed_at = null
    where user_id = v_user_id
    returning * into v_state;
  else
    select * into v_state from public.user_onboarding_states where user_id = v_user_id;
  end if;
  return v_state;
end;
$$;

-- This reservation contains no template payload and receives no user ID or
-- arbitrary course data. The route handler fills only the version-controlled
-- template through ordinary caller-scoped RLS writes.
create or replace function public.reserve_own_sample_course()
returns table(course_id uuid, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_course_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text || ':sample-course:v1', 0));
  select id into v_course_id from public.courses
  where user_id = v_user_id and sample_version = 1;
  if v_course_id is not null then
    return query select v_course_id, false;
    return;
  end if;
  insert into public.courses (
    user_id, title, subject, learning_mode, level, goal, focus,
    desired_question_count, status, sample_version
  ) values (
    v_user_id, '循環生理の基礎（準備済みデモ）', '基礎生理学', 'medicine', 'beginner',
    'Memory Forgeの学習体験用デモ', 'understanding', 12, 'active', 1
  ) returning id into v_course_id;
  return query select v_course_id, true;
end;
$$;

revoke all on function public.validate_onboarding_sample_course_owner() from public;
revoke all on function public.save_own_onboarding_state(smallint, public.onboarding_selected_path, public.onboarding_step, uuid, text) from public;
revoke all on function public.reconcile_own_onboarding_completion() from public;
revoke all on function public.reserve_own_sample_course() from public;
revoke all on function public.save_own_onboarding_state(smallint, public.onboarding_selected_path, public.onboarding_step, uuid, text) from anon;
revoke all on function public.reconcile_own_onboarding_completion() from anon;
revoke all on function public.reserve_own_sample_course() from anon;
grant execute on function public.save_own_onboarding_state(smallint, public.onboarding_selected_path, public.onboarding_step, uuid, text) to authenticated;
grant execute on function public.reconcile_own_onboarding_completion() to authenticated;
grant execute on function public.reserve_own_sample_course() to authenticated;

-- Uses text comparisons so enum values added above are not used until this
-- migration has committed. The existing event allowlist remains unchanged.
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
  select case p_event_name::text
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
    when 'quality_feedback_submitted' then p_key in ('feedback_type', 'question_type', 'grounding_status')
    when 'quality_feedback_removed' then p_key in ('feedback_type', 'question_type')
    when 'activation_milestone_reached' then p_key in ('milestone')
    when 'user_activated' then p_key in ('milestone')
    when 'onboarding_started' then p_key in ('onboarding_version')
    when 'onboarding_path_selected' then p_key in ('onboarding_version', 'selected_path')
    when 'onboarding_step_viewed' then p_key in ('onboarding_version', 'step')
    when 'onboarding_step_completed' then p_key in ('onboarding_version', 'step', 'duration_ms')
    when 'onboarding_resumed' then p_key in ('onboarding_version', 'step')
    when 'onboarding_dismissed' then p_key in ('onboarding_version', 'step')
    when 'sample_course_created' then p_key in ('sample_version')
    when 'onboarding_completed' then p_key in ('onboarding_version', 'completed_milestone_count')
    else false
  end;
$$;
