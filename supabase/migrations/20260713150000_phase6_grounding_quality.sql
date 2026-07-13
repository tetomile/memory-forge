-- Phase 6 P6-02: deterministic, owner-scoped Learning Object grounding.

create type public.learning_object_grounding_status as enum (
  'grounded',
  'weak_evidence',
  'ambiguous_answer',
  'page_mismatch',
  'missing_source',
  'duplicate_candidate',
  'answer_leak',
  'needs_human_review'
);

alter table public.learning_objects
  add column grounding_status public.learning_object_grounding_status not null default 'needs_human_review',
  add column grounding_flags text[] not null default '{}',
  add column grounding_checked_at timestamptz,
  add column grounding_version integer not null default 0 check (grounding_version >= 0),
  add constraint learning_objects_grounding_flags_allowed check (
    grounding_flags <@ array[
      'missing_source_document', 'missing_source_chunk', 'chunk_document_mismatch',
      'invalid_page_range', 'excerpt_mismatch', 'answer_not_supported',
      'ambiguous_accepted_answers', 'answer_leak', 'duplicate_candidate',
      'validation_failed', 'unapproved', 'user_edited_after_check'
    ]::text[]
  );

create index learning_objects_grounding_queue_idx
  on public.learning_objects(status, grounding_status)
  where status = 'approved' and grounding_status = 'grounded';
create index learning_objects_grounding_checked_idx
  on public.learning_objects(grounding_checked_at desc);

create or replace function public.normalize_grounding_text(value text)
returns text
language sql
immutable
strict
set search_path = ''
as $$
  select regexp_replace(lower(normalize(value, NFKC)), '[[:space:][:punct:][:cntrl:]]+', '', 'g');
$$;

create or replace function public.derive_learning_object_grounding_status(flags text[])
returns public.learning_object_grounding_status
language plpgsql
immutable
set search_path = ''
as $$
begin
  if flags && array['missing_source_document', 'missing_source_chunk']::text[] then
    return 'missing_source';
  end if;
  if flags && array['chunk_document_mismatch', 'invalid_page_range']::text[] then
    return 'page_mismatch';
  end if;
  if flags && array['answer_leak']::text[] then
    return 'answer_leak';
  end if;
  if flags && array['ambiguous_accepted_answers']::text[] then
    return 'ambiguous_answer';
  end if;
  if flags && array['duplicate_candidate']::text[] then
    return 'duplicate_candidate';
  end if;
  if flags && array['excerpt_mismatch', 'answer_not_supported']::text[] then
    return 'weak_evidence';
  end if;
  if flags && array['validation_failed', 'unapproved', 'user_edited_after_check']::text[] then
    return 'needs_human_review';
  end if;
  return 'grounded';
end;
$$;

-- Exact inclusion remains the primary proof. For Japanese and other text
-- without word boundaries, a deterministic 80% distinct-bigram overlap also
-- accepts minor orthographic differences without using opaque semantics.
create or replace function public.has_grounding_lexical_support(evidence text, candidate text)
returns boolean
language sql
immutable
strict
set search_path = ''
as $$
  with normalized as (
    select
      public.normalize_grounding_text(evidence) as normalized_evidence,
      public.normalize_grounding_text(candidate) as normalized_candidate
  ), grams as (
    select distinct substr(normalized_candidate, start_index, 2) as gram
    from normalized, generate_series(1, char_length(normalized_candidate) - 1) as positions(start_index)
  )
  select case
    when normalized_evidence = '' or normalized_candidate = '' then false
    when position(normalized_candidate in normalized_evidence) > 0 then true
    when char_length(normalized_candidate) < 3 then false
    else coalesce((
      select count(*) filter (where position(gram in normalized_evidence) > 0)::numeric
        / nullif(count(*), 0) >= 0.8
      from grams
    ), false)
  end
  from normalized;
$$;

create or replace function public.revalidate_learning_object_grounding(p_learning_object_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_object public.learning_objects%rowtype;
  v_page_count integer;
  v_document_exists boolean := false;
  v_chunk_count integer := 0;
  v_chunk_document_mismatch boolean := false;
  v_chunk_page_mismatch boolean := false;
  v_evidence text := '';
  v_normalized_evidence text := '';
  v_normalized_excerpt text := '';
  v_normalized_answer text := '';
  v_normalized_prompt text := '';
  v_accepted_answer text;
  v_supported_accepted_count integer := 0;
  v_unsupported_accepted_count integer := 0;
  v_answer_supported boolean := false;
  v_flags text[] := '{}';
  v_status public.learning_object_grounding_status;
  v_result public.learning_objects%rowtype;
begin
  if auth.uid() is null or not public.owns_learning_object(p_learning_object_id) then
    raise exception 'Learning Object not found';
  end if;

  select * into v_object from public.learning_objects where id = p_learning_object_id;
  if not found then raise exception 'Learning Object not found'; end if;

  select exists(select 1), max(page_count)
  into v_document_exists, v_page_count
  from public.documents
  where id = v_object.source_document_id;
  if not v_document_exists then
    v_flags := array_append(v_flags, 'missing_source_document');
  end if;

  select count(*),
         coalesce(bool_or(document_id <> v_object.source_document_id), false),
         coalesce(bool_or(page_start < v_object.source_page_start or page_end > v_object.source_page_end), false),
         coalesce(string_agg(raw_content, E'\n' order by page_start, id), '')
  into v_chunk_count, v_chunk_document_mismatch, v_chunk_page_mismatch, v_evidence
  from public.document_chunks
  where id = any(v_object.source_chunk_ids);

  if cardinality(v_object.source_chunk_ids) is null
     or cardinality(v_object.source_chunk_ids) = 0
     or v_chunk_count <> cardinality(v_object.source_chunk_ids) then
    v_flags := array_append(v_flags, 'missing_source_chunk');
  end if;
  if v_chunk_document_mismatch then
    v_flags := array_append(v_flags, 'chunk_document_mismatch');
  end if;
  if v_object.source_page_start <= 0
     or v_object.source_page_end < v_object.source_page_start
     or (v_page_count is not null and v_object.source_page_end > v_page_count)
     or v_chunk_page_mismatch then
    v_flags := array_append(v_flags, 'invalid_page_range');
  end if;

  v_normalized_evidence := coalesce(public.normalize_grounding_text(v_evidence), '');
  v_normalized_excerpt := coalesce(public.normalize_grounding_text(v_object.source_excerpt), '');
  if v_normalized_excerpt = '' or position(v_normalized_excerpt in v_normalized_evidence) = 0 then
    v_flags := array_append(v_flags, 'excerpt_mismatch');
  end if;

  v_normalized_answer := coalesce(public.normalize_grounding_text(v_object.answer), '');
  v_normalized_prompt := coalesce(public.normalize_grounding_text(replace(v_object.prompt, '{{blank}}', ' ')), '');
  v_answer_supported := public.has_grounding_lexical_support(v_evidence, v_object.answer);
  if v_normalized_answer <> '' and position(v_normalized_answer in v_normalized_prompt) > 0 then
    v_flags := array_append(v_flags, 'answer_leak');
  end if;

  foreach v_accepted_answer in array v_object.accepted_answers loop
    v_accepted_answer := coalesce(public.normalize_grounding_text(v_accepted_answer), '');
    if v_accepted_answer = '' then
      v_unsupported_accepted_count := v_unsupported_accepted_count + 1;
    elsif public.has_grounding_lexical_support(v_evidence, v_accepted_answer) then
      v_supported_accepted_count := v_supported_accepted_count + 1;
      if position(v_accepted_answer in v_normalized_prompt) > 0 then
        v_flags := array_append(v_flags, 'answer_leak');
      end if;
    else
      v_unsupported_accepted_count := v_unsupported_accepted_count + 1;
    end if;
  end loop;
  if not v_answer_supported and v_supported_accepted_count = 0 then
    v_flags := array_append(v_flags, 'answer_not_supported');
  end if;
  if v_unsupported_accepted_count > 0 then
    v_flags := array_append(v_flags, 'ambiguous_accepted_answers');
  end if;

  if exists (
    select 1 from public.learning_object_candidate_links
    where (object_a_id = v_object.id or object_b_id = v_object.id)
      and review_status <> 'rejected'
  ) then
    v_flags := array_append(v_flags, 'duplicate_candidate');
  end if;
  if v_object.validation_status <> 'valid' then
    v_flags := array_append(v_flags, 'validation_failed');
  end if;
  if v_object.status <> 'approved' then
    v_flags := array_append(v_flags, 'unapproved');
  end if;

  select array_agg(distinct flag order by flag) into v_flags
  from unnest(v_flags) as flag;
  v_flags := coalesce(v_flags, '{}');
  v_status := public.derive_learning_object_grounding_status(v_flags);

  update public.learning_objects
  set grounding_status = v_status,
      grounding_flags = v_flags,
      grounding_checked_at = now(),
      grounding_version = grounding_version + 1
  where id = v_object.id
  returning * into v_result;

  return jsonb_build_object(
    'objectId', v_result.id,
    'groundingStatus', v_result.grounding_status,
    'groundingFlags', v_result.grounding_flags,
    'groundingCheckedAt', v_result.grounding_checked_at,
    'groundingVersion', v_result.grounding_version
  );
end;
$$;

create or replace function public.invalidate_learning_object_grounding()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (old.prompt, old.answer, old.accepted_answers, old.source_document_id,
      old.source_page_start, old.source_page_end, old.source_excerpt, old.source_chunk_ids,
      old.user_edited, old.validation_status, old.status)
     is distinct from
     (new.prompt, new.answer, new.accepted_answers, new.source_document_id,
      new.source_page_start, new.source_page_end, new.source_excerpt, new.source_chunk_ids,
      new.user_edited, new.validation_status, new.status) then
    new.grounding_status := 'needs_human_review';
    new.grounding_flags := array['user_edited_after_check'];
    new.grounding_checked_at := null;
  end if;
  return new;
end;
$$;

create trigger invalidate_learning_object_grounding_trigger
before update on public.learning_objects
for each row execute function public.invalidate_learning_object_grounding();

-- A user may edit content and approve/hide/delete it, but cannot submit a
-- precomputed quality result. Only the deterministic RPC above writes fields.
revoke insert, update on table public.learning_objects from anon, authenticated;
grant select, delete on table public.learning_objects to authenticated;
grant insert (
  id, knowledge_item_id, type, prompt, answer, accepted_answers, explanation,
  hint, misconception, importance, estimated_difficulty, ai_confidence,
  validation_status, source_document_id, source_page_start, source_page_end,
  source_excerpt, source_chunk_ids, user_edited, status, generation_item_id,
  provider_item_key, normalized_prompt, normalized_answer, validation_issues,
  user_confirmed, generated_at, regeneration_of_id, regeneration_scope,
  is_regeneration_candidate
) on public.learning_objects to authenticated;
grant update (
  knowledge_item_id, type, prompt, answer, accepted_answers, explanation,
  hint, misconception, importance, estimated_difficulty, ai_confidence,
  validation_status, source_document_id, source_page_start, source_page_end,
  source_excerpt, source_chunk_ids, user_edited, status, generation_item_id,
  provider_item_key, normalized_prompt, normalized_answer, validation_issues,
  user_confirmed, generated_at, regeneration_of_id, regeneration_scope,
  is_regeneration_candidate
) on public.learning_objects to authenticated;

revoke all on function public.normalize_grounding_text(text) from public;
revoke all on function public.derive_learning_object_grounding_status(text[]) from public;
revoke all on function public.has_grounding_lexical_support(text, text) from public;
revoke all on function public.revalidate_learning_object_grounding(uuid) from public;
revoke all on function public.revalidate_learning_object_grounding(uuid) from anon;
grant execute on function public.revalidate_learning_object_grounding(uuid) to authenticated;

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
    and lo.grounding_status = 'grounded'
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
