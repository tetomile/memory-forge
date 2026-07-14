-- Phase 6 P1-02: owner-scoped, versioned Question-type Router decisions.

create table public.question_route_decisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  knowledge_item_id uuid not null references public.knowledge_items(id) on delete cascade,
  router_version text not null check (router_version = 'question-router-v1'),
  selected_question_type public.learning_object_type not null,
  alternative_question_types public.learning_object_type[] not null default '{}',
  routing_reason_codes text[] not null default '{}',
  taxonomy_version_snapshot text,
  used_taxonomy boolean not null,
  used_fallback boolean not null,
  requires_human_review boolean not null,
  generation_preference_snapshot public.generation_preference not null,
  exam_type_snapshot public.medical_exam_type not null,
  manual_override public.learning_object_type,
  duplicate_action text check (duplicate_action is null or duplicate_action in (
    'reuse_existing', 'skip_duplicate', 'generate_alternative', 'explicit_regeneration_required'
  )),
  existing_learning_object_id uuid references public.learning_objects(id) on delete set null,
  decision_status text not null check (decision_status in (
    'previewed', 'generation_started', 'generation_completed', 'generation_failed',
    'grounding_failed', 'duplicate_skipped'
  )),
  learning_object_ids uuid[] not null default '{}',
  error_category text check (error_category is null or error_category in (
    'validation', 'authorization', 'processing', 'storage', 'generation', 'timeout', 'grounding', 'unknown'
  )),
  routed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint question_route_decisions_reason_codes check (cardinality(routing_reason_codes) between 1 and 12),
  constraint question_route_decisions_types check (cardinality(alternative_question_types) <= 2)
);

create index question_route_decisions_owner_routed_idx
  on public.question_route_decisions(user_id, routed_at desc);
create index question_route_decisions_item_routed_idx
  on public.question_route_decisions(knowledge_item_id, routed_at desc);

create or replace function public.validate_question_route_decision()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_course_id uuid;
  v_valid_object_count integer;
begin
  select ki.course_id into v_course_id
  from public.knowledge_items ki
  join public.courses c on c.id = ki.course_id
  where ki.id = new.knowledge_item_id
    and c.id = new.course_id
    and c.user_id = new.user_id;
  if v_course_id is null then raise exception 'Question route ownership mismatch'; end if;
  if new.existing_learning_object_id is not null and not exists (
    select 1 from public.learning_objects lo
    where lo.id = new.existing_learning_object_id
      and lo.knowledge_item_id = new.knowledge_item_id
  ) then raise exception 'Existing Learning Object does not belong to the routed Knowledge Item'; end if;
  if cardinality(new.learning_object_ids) > 0 then
    select count(*) into v_valid_object_count
    from public.learning_objects lo
    where lo.id = any(new.learning_object_ids)
      and lo.knowledge_item_id = new.knowledge_item_id;
    if v_valid_object_count <> cardinality(new.learning_object_ids) then
      raise exception 'Generated Learning Objects do not belong to the routed Knowledge Item';
    end if;
  end if;
  return new;
end;
$$;

create trigger validate_question_route_decision_trigger
before insert or update on public.question_route_decisions
for each row execute function public.validate_question_route_decision();

create trigger question_route_decisions_set_updated_at
before update on public.question_route_decisions
for each row execute function public.set_updated_at();

alter table public.question_route_decisions enable row level security;

create policy question_route_decisions_select_own
on public.question_route_decisions for select to authenticated
using (
  user_id = (select auth.uid())
  and public.owns_course(course_id)
  and public.owns_knowledge_item(knowledge_item_id)
);

create policy question_route_decisions_insert_own
on public.question_route_decisions for insert to authenticated
with check (
  user_id = (select auth.uid())
  and public.owns_course(course_id)
  and public.owns_knowledge_item(knowledge_item_id)
);

create policy question_route_decisions_update_own
on public.question_route_decisions for update to authenticated
using (
  user_id = (select auth.uid())
  and public.owns_course(course_id)
  and public.owns_knowledge_item(knowledge_item_id)
)
with check (
  user_id = (select auth.uid())
  and public.owns_course(course_id)
  and public.owns_knowledge_item(knowledge_item_id)
);

grant select, insert, update on public.question_route_decisions to authenticated;
revoke all on function public.validate_question_route_decision() from public, anon, authenticated;

alter type public.product_event_name add value if not exists 'question_route_previewed';
alter type public.product_event_name add value if not exists 'question_route_overridden';
alter type public.product_event_name add value if not exists 'learning_object_generation_started';
alter type public.product_event_name add value if not exists 'learning_object_generation_completed';
alter type public.product_event_name add value if not exists 'learning_object_generation_failed';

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
    when 'question_route_previewed' then p_key in ('router_version', 'selected_question_type', 'reason_code', 'used_taxonomy', 'used_fallback', 'generation_count')
    when 'question_route_overridden' then p_key in ('router_version', 'selected_question_type', 'original_question_type', 'reason_code', 'used_taxonomy', 'used_fallback')
    when 'learning_object_generation_started' then p_key in ('router_version', 'selected_question_type', 'reason_code', 'used_taxonomy', 'used_fallback')
    when 'learning_object_generation_completed' then p_key in ('router_version', 'selected_question_type', 'reason_code', 'used_taxonomy', 'used_fallback', 'generation_count')
    when 'learning_object_generation_failed' then p_key in ('router_version', 'selected_question_type', 'reason_code', 'used_taxonomy', 'used_fallback', 'error_category')
    when 'medical_taxonomy_viewed' then p_key in ('taxonomy_version')
    when 'medical_taxonomy_assignment_added' then p_key in ('taxonomy_version', 'dimension', 'term_code', 'assignment_source', 'review_status')
    when 'medical_taxonomy_assignment_confirmed' then p_key in ('taxonomy_version', 'dimension', 'term_code', 'assignment_source', 'review_status')
    when 'medical_taxonomy_assignment_rejected' then p_key in ('taxonomy_version', 'dimension', 'term_code', 'assignment_source', 'review_status')
    when 'medical_taxonomy_filter_applied' then p_key in ('taxonomy_version', 'dimension', 'term_code', 'review_status', 'filter_count')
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
