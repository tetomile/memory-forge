-- Phase 6 P6-03: owner-scoped Learning Object quality feedback.
-- The feedback record intentionally stores only analysis-safe metadata. It never
-- duplicates PDF content, source excerpts, prompts, answers, or learner answers.

create type public.learning_object_feedback_type as enum (
  'good_question',
  'exam_important',
  'too_easy',
  'too_hard',
  'too_detailed',
  'exam_unimportant',
  'ambiguous',
  'weak_evidence',
  'wrong',
  'duplicate'
);

create type public.learning_object_feedback_source_context as enum (
  'review_screen',
  'learning_session',
  'answer_reveal',
  'question_detail',
  'question_list'
);

create table public.learning_object_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  learning_object_id uuid not null references public.learning_objects(id) on delete cascade,
  feedback_type public.learning_object_feedback_type not null,
  optional_comment text not null default '' check (char_length(optional_comment) <= 1000),
  source_context public.learning_object_feedback_source_context not null,
  study_session_id uuid references public.study_sessions(id) on delete set null,
  review_log_id uuid references public.review_logs(id) on delete set null,
  course_id uuid not null references public.courses(id) on delete cascade,
  learning_object_type public.learning_object_type not null,
  learning_object_status public.learning_object_status not null,
  grounding_status public.learning_object_grounding_status not null,
  user_edited boolean not null,
  generation_item_id uuid references public.learning_object_generation_items(id) on delete set null,
  course_study_profile_version integer check (course_study_profile_version is null or course_study_profile_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, learning_object_id, feedback_type)
);

create index learning_object_feedback_user_created_idx
  on public.learning_object_feedback(user_id, created_at desc);
create index learning_object_feedback_object_created_idx
  on public.learning_object_feedback(learning_object_id, created_at desc);
create index learning_object_feedback_metrics_idx
  on public.learning_object_feedback(feedback_type, learning_object_type, grounding_status, source_context);

create trigger set_learning_object_feedback_updated_at
before update on public.learning_object_feedback
for each row execute function public.set_updated_at();

alter table public.learning_object_feedback enable row level security;

create policy learning_object_feedback_select_own
on public.learning_object_feedback for select to authenticated
using (user_id = (select auth.uid()) and public.owns_learning_object(learning_object_id));

-- Mutations are executed through the owner-checking RPCs below so metadata is
-- derived from the Learning Object rather than supplied by the browser. The
-- policies remain explicit for defence in depth and future controlled grants.
create policy learning_object_feedback_insert_own
on public.learning_object_feedback for insert to authenticated
with check (user_id = (select auth.uid()) and public.owns_learning_object(learning_object_id));

create policy learning_object_feedback_update_own
on public.learning_object_feedback for update to authenticated
using (user_id = (select auth.uid()) and public.owns_learning_object(learning_object_id))
with check (user_id = (select auth.uid()) and public.owns_learning_object(learning_object_id));

create policy learning_object_feedback_delete_own
on public.learning_object_feedback for delete to authenticated
using (user_id = (select auth.uid()) and public.owns_learning_object(learning_object_id));

-- Only SELECT is exposed directly. SECURITY DEFINER RPCs below derive snapshots
-- and verify auth.uid(), Learning Object ownership, session, and review-log links.
revoke all on table public.learning_object_feedback from anon, authenticated;
grant select on table public.learning_object_feedback to authenticated;

create or replace function public.toggle_learning_object_feedback(
  p_learning_object_id uuid,
  p_feedback_type public.learning_object_feedback_type,
  p_optional_comment text,
  p_source_context public.learning_object_feedback_source_context,
  p_study_session_id uuid default null,
  p_review_log_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_existing_id uuid;
  v_feedback public.learning_object_feedback%rowtype;
  v_course_id uuid;
  v_object_type public.learning_object_type;
  v_object_status public.learning_object_status;
  v_grounding_status public.learning_object_grounding_status;
  v_user_edited boolean;
  v_generation_item_id uuid;
  v_profile_version integer;
begin
  if v_user_id is null or not public.owns_learning_object(p_learning_object_id) then
    raise exception 'Learning Object not found';
  end if;
  if char_length(coalesce(p_optional_comment, '')) > 1000 then
    raise exception 'Feedback comment is too long';
  end if;

  if p_study_session_id is not null and not exists (
    select 1
    from public.study_sessions ss
    join public.study_session_items ssi on ssi.study_session_id = ss.id
    where ss.id = p_study_session_id
      and ss.user_id = v_user_id
      and ssi.user_id = v_user_id
      and ssi.learning_object_id = p_learning_object_id
  ) then
    raise exception 'Study session is unavailable';
  end if;
  if p_review_log_id is not null and not exists (
    select 1 from public.review_logs rl
    where rl.id = p_review_log_id
      and rl.user_id = v_user_id
      and rl.learning_object_id = p_learning_object_id
  ) then
    raise exception 'Review log is unavailable';
  end if;

  -- Serialize same-user/same-object/same-type toggles so a rapid double tap
  -- cannot create two records or leave a unique-constraint race at the UI.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text || p_learning_object_id::text || p_feedback_type::text, 0)
  );

  select id into v_existing_id
  from public.learning_object_feedback
  where user_id = v_user_id
    and learning_object_id = p_learning_object_id
    and feedback_type = p_feedback_type;
  if found then
    delete from public.learning_object_feedback where id = v_existing_id;
    return jsonb_build_object('active', false, 'feedbackId', v_existing_id);
  end if;

  select ki.course_id, lo.type, lo.status, lo.grounding_status, lo.user_edited, lo.generation_item_id
  into v_course_id, v_object_type, v_object_status, v_grounding_status, v_user_edited, v_generation_item_id
  from public.learning_objects lo
  join public.knowledge_items ki on ki.id = lo.knowledge_item_id
  where lo.id = p_learning_object_id;
  if not found then raise exception 'Learning Object not found'; end if;

  select csp.profile_version into v_profile_version
  from public.course_study_profiles csp
  where csp.course_id = v_course_id;

  insert into public.learning_object_feedback (
    user_id, learning_object_id, feedback_type, optional_comment, source_context,
    study_session_id, review_log_id, course_id, learning_object_type,
    learning_object_status, grounding_status, user_edited, generation_item_id,
    course_study_profile_version
  ) values (
    v_user_id, p_learning_object_id, p_feedback_type, btrim(coalesce(p_optional_comment, '')), p_source_context,
    p_study_session_id, p_review_log_id, v_course_id, v_object_type,
    v_object_status, v_grounding_status, v_user_edited, v_generation_item_id,
    v_profile_version
  ) returning * into v_feedback;

  return jsonb_build_object('active', true, 'feedback', to_jsonb(v_feedback));
end;
$$;

create or replace function public.update_learning_object_feedback_comment(
  p_feedback_id uuid,
  p_optional_comment text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_feedback public.learning_object_feedback%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if char_length(coalesce(p_optional_comment, '')) > 1000 then
    raise exception 'Feedback comment is too long';
  end if;
  update public.learning_object_feedback
  set optional_comment = btrim(coalesce(p_optional_comment, ''))
  where id = p_feedback_id
    and user_id = v_user_id
    and public.owns_learning_object(learning_object_id)
  returning * into v_feedback;
  if not found then raise exception 'Feedback not found'; end if;
  return to_jsonb(v_feedback);
end;
$$;

create or replace function public.delete_learning_object_feedback(p_feedback_id uuid)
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
  delete from public.learning_object_feedback
  where id = p_feedback_id
    and user_id = v_user_id
    and public.owns_learning_object(learning_object_id)
  returning id into v_deleted_id;
  if v_deleted_id is null then raise exception 'Feedback not found'; end if;
  return v_deleted_id;
end;
$$;

revoke all on function public.toggle_learning_object_feedback(uuid, public.learning_object_feedback_type, text, public.learning_object_feedback_source_context, uuid, uuid) from public;
revoke all on function public.update_learning_object_feedback_comment(uuid, text) from public;
revoke all on function public.delete_learning_object_feedback(uuid) from public;
revoke all on function public.toggle_learning_object_feedback(uuid, public.learning_object_feedback_type, text, public.learning_object_feedback_source_context, uuid, uuid) from anon;
revoke all on function public.update_learning_object_feedback_comment(uuid, text) from anon;
revoke all on function public.delete_learning_object_feedback(uuid) from anon;
grant execute on function public.toggle_learning_object_feedback(uuid, public.learning_object_feedback_type, text, public.learning_object_feedback_source_context, uuid, uuid) to authenticated;
grant execute on function public.update_learning_object_feedback_comment(uuid, text) to authenticated;
grant execute on function public.delete_learning_object_feedback(uuid) to authenticated;
