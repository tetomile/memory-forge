-- Phase 6 P1-03: versioned, grounded Cause/Effect Learning Objects.

alter type public.learning_object_type add value if not exists 'cause_effect';
alter type public.learning_object_regeneration_scope add value if not exists 'force_cause_effect';

alter table public.learning_objects
  add column schema_version text not null default 'learning-object-v1',
  add column cause_effect_direction text,
  add column cause text,
  add column effect text,
  add column generation_provenance jsonb not null default jsonb_build_object(
    'schemaVersion', 'generation-provenance-v1',
    'providerId', 'legacy',
    'modelId', 'legacy',
    'promptVersion', 'learning-object-v1',
    'routerVersion', null,
    'routeDecisionId', null
  ),
  add constraint learning_objects_schema_version_allowed check (
    schema_version in ('learning-object-v1', 'cause-effect-v1')
  ),
  add constraint learning_objects_cause_effect_shape check (
    (type::text = 'cause_effect'
      and schema_version = 'cause-effect-v1'
      and cause_effect_direction in ('cause_to_effect', 'effect_to_cause')
      and char_length(trim(cause)) between 1 and 1000
      and char_length(trim(effect)) between 1 and 1000
      and regexp_replace(lower(normalize(cause, NFKC)), '[[:space:][:punct:][:cntrl:]]+', '', 'g')
          <> regexp_replace(lower(normalize(effect, NFKC)), '[[:space:][:punct:][:cntrl:]]+', '', 'g'))
    or
    (type::text <> 'cause_effect'
      and schema_version = 'learning-object-v1'
      and cause_effect_direction is null and cause is null and effect is null)
  ),
  add constraint learning_objects_generation_provenance_shape check (
    jsonb_typeof(generation_provenance) = 'object'
    and generation_provenance->>'schemaVersion' = 'generation-provenance-v1'
    and char_length(coalesce(generation_provenance->>'providerId', '')) between 1 and 80
    and char_length(coalesce(generation_provenance->>'modelId', '')) between 1 and 120
    and char_length(coalesce(generation_provenance->>'promptVersion', '')) between 1 and 80
    and (generation_provenance->'routerVersion' = 'null'::jsonb
      or jsonb_typeof(generation_provenance->'routerVersion') = 'string')
    and (generation_provenance->'routeDecisionId' = 'null'::jsonb
      or jsonb_typeof(generation_provenance->'routeDecisionId') = 'string')
    and generation_provenance - array[
      'schemaVersion', 'providerId', 'modelId', 'promptVersion', 'routerVersion', 'routeDecisionId'
    ]::text[] = '{}'::jsonb
  );

alter table public.question_route_decisions
  drop constraint question_route_decisions_router_version_check,
  add column cause_effect_direction text check (
    cause_effect_direction is null or cause_effect_direction in ('cause_to_effect', 'effect_to_cause')
  ),
  add constraint question_route_decisions_router_version_check check (
    router_version in ('question-router-v1', 'question-router-v2')
  ),
  add constraint question_route_decisions_cause_effect_direction check (
    (selected_question_type::text = 'cause_effect' and cause_effect_direction is not null)
    or (selected_question_type::text <> 'cause_effect' and cause_effect_direction is null)
  );

alter table public.learning_objects drop constraint learning_objects_grounding_flags_allowed;
alter table public.learning_objects add constraint learning_objects_grounding_flags_allowed check (
  grounding_flags <@ array[
    'missing_source_document', 'missing_source_chunk', 'chunk_document_mismatch',
    'invalid_page_range', 'excerpt_mismatch', 'answer_not_supported',
    'ambiguous_accepted_answers', 'answer_leak', 'duplicate_candidate',
    'validation_failed', 'unapproved', 'user_edited_after_check',
    'missing_cause_support', 'missing_effect_support', 'missing_causal_support',
    'ambiguous_causal_direction', 'association_not_causation', 'multiple_causal_claims'
  ]::text[]
);

create or replace function public.derive_learning_object_grounding_status(flags text[])
returns public.learning_object_grounding_status
language plpgsql
immutable
set search_path = ''
as $$
begin
  if flags && array['missing_source_document', 'missing_source_chunk']::text[] then return 'missing_source'; end if;
  if flags && array['chunk_document_mismatch', 'invalid_page_range']::text[] then return 'page_mismatch'; end if;
  if flags && array['answer_leak']::text[] then return 'answer_leak'; end if;
  if flags && array['ambiguous_accepted_answers', 'ambiguous_causal_direction']::text[] then return 'ambiguous_answer'; end if;
  if flags && array['duplicate_candidate']::text[] then return 'duplicate_candidate'; end if;
  if flags && array[
    'excerpt_mismatch', 'answer_not_supported', 'missing_cause_support',
    'missing_effect_support', 'missing_causal_support', 'association_not_causation',
    'multiple_causal_claims'
  ]::text[] then return 'weak_evidence'; end if;
  if flags && array['validation_failed', 'unapproved', 'user_edited_after_check']::text[] then return 'needs_human_review'; end if;
  return 'grounded';
end;
$$;

create or replace function public.apply_cause_effect_grounding()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_evidence text := '';
  v_flags text[] := new.grounding_flags;
  v_causal_count integer := 0;
  v_association_only boolean := false;
  v_expected_answer text;
  v_normalized_excerpt text := '';
  v_cause_position integer := 0;
  v_effect_position integer := 0;
  v_relation_window text := '';
begin
  if new.type::text <> 'cause_effect' then return new; end if;
  select coalesce(string_agg(raw_content, E'\n' order by page_start, id), '') into v_evidence
  from public.document_chunks where id = any(new.source_chunk_ids);

  if new.cause is null or position(public.normalize_grounding_text(new.cause) in public.normalize_grounding_text(v_evidence)) = 0 then
    v_flags := array_append(v_flags, 'missing_cause_support');
  end if;
  if new.effect is null or position(public.normalize_grounding_text(new.effect) in public.normalize_grounding_text(v_evidence)) = 0 then
    v_flags := array_append(v_flags, 'missing_effect_support');
  end if;
  v_causal_count := regexp_count(lower(new.source_excerpt),
    'により|によって|が原因で|のため|ので|すると|すれば|結果として|引き起こ|生じさせ|つなが|起因する|によって生じる|の結果である|cause|lead(s)? to|result(s)? in|result(s)? from|produce|is caused by|is due to|increase|decrease', 1, 'i');
  v_association_only := new.source_excerpt ~* '(関連|相関|併存|associated with|correlat|linked with)';
  v_normalized_excerpt := public.normalize_grounding_text(new.source_excerpt);
  v_cause_position := position(public.normalize_grounding_text(new.cause) in v_normalized_excerpt);
  v_effect_position := position(public.normalize_grounding_text(new.effect) in v_normalized_excerpt);
  if v_cause_position > 0 and v_effect_position > 0 then
    v_relation_window := substring(v_normalized_excerpt from greatest(1, least(v_cause_position, v_effect_position) - 4)
      for abs(v_effect_position - v_cause_position) + char_length(public.normalize_grounding_text(new.cause))
        + char_length(public.normalize_grounding_text(new.effect)) + 8);
  end if;
  if v_causal_count = 0 and v_association_only then v_flags := array_append(v_flags, 'association_not_causation');
  elsif v_causal_count = 0 then v_flags := array_append(v_flags, 'missing_causal_support');
  elsif v_causal_count > 1 then v_flags := array_append(v_flags, 'multiple_causal_claims');
  end if;
  if v_cause_position = 0 or v_effect_position = 0 or v_relation_window !~* '(により|によって|が原因で|のため|ので|すると|すれば|結果として|引き起こ|生じさせ|つなが|起因する|によって生じる|の結果である|cause|leadsto|result(s)?in|result(s)?from|produce|iscausedby|isdueto|increase|decrease)' then
    v_flags := array_append(v_flags, 'missing_causal_support');
  end if;

  v_expected_answer := case new.cause_effect_direction
    when 'cause_to_effect' then new.effect
    when 'effect_to_cause' then new.cause
    else null
  end;
  if v_expected_answer is null
     or public.normalize_grounding_text(new.answer) <> public.normalize_grounding_text(v_expected_answer) then
    v_flags := array_append(v_flags, 'ambiguous_causal_direction');
  end if;
  select coalesce(array_agg(distinct flag order by flag), '{}') into v_flags from unnest(v_flags) flag;

  update public.learning_objects
  set grounding_flags = v_flags,
      grounding_status = public.derive_learning_object_grounding_status(v_flags)
  where id = new.id;
  return new;
end;
$$;

create trigger apply_cause_effect_grounding_trigger
after update of grounding_checked_at on public.learning_objects
for each row when (new.grounding_checked_at is not null)
execute function public.apply_cause_effect_grounding();

create or replace function public.invalidate_cause_effect_grounding()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (old.schema_version, old.cause_effect_direction, old.cause, old.effect, old.generation_provenance)
     is distinct from
     (new.schema_version, new.cause_effect_direction, new.cause, new.effect, new.generation_provenance) then
    new.grounding_status := 'needs_human_review';
    new.grounding_flags := array['user_edited_after_check'];
    new.grounding_checked_at := null;
  end if;
  return new;
end;
$$;

create trigger invalidate_cause_effect_grounding_trigger
before update of schema_version, cause_effect_direction, cause, effect, generation_provenance
on public.learning_objects for each row execute function public.invalidate_cause_effect_grounding();

-- Extend the existing audit trigger so Cause/Effect-only edits are revisioned too.
create or replace function public.capture_learning_object_revision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (old.prompt, old.answer, old.accepted_answers, old.explanation, old.hint,
      old.misconception, old.importance, old.type, old.schema_version,
      old.cause_effect_direction, old.cause, old.effect)
     is distinct from
     (new.prompt, new.answer, new.accepted_answers, new.explanation, new.hint,
      new.misconception, new.importance, new.type, new.schema_version,
      new.cause_effect_direction, new.cause, new.effect) then
    insert into public.learning_object_revisions (
      learning_object_id, changed_by, previous_data, change_reason
    ) values (
      old.id,
      auth.uid(),
      jsonb_build_object(
        'type', old.type, 'schemaVersion', old.schema_version,
        'causeEffectDirection', old.cause_effect_direction,
        'cause', old.cause, 'effect', old.effect,
        'prompt', old.prompt, 'answer', old.answer,
        'acceptedAnswers', old.accepted_answers, 'explanation', old.explanation,
        'hint', old.hint, 'misconception', old.misconception,
        'importance', old.importance, 'status', old.status,
        'validationStatus', old.validation_status, 'updatedAt', old.updated_at
      ),
      'user_edit'
    );
    new.user_edited := true;
    new.user_confirmed := false;
    new.status := 'needs_review';
    new.validation_status := 'needs_review';
  end if;
  return new;
end;
$$;

grant insert (schema_version, cause_effect_direction, cause, effect, generation_provenance)
  on public.learning_objects to authenticated;
grant update (schema_version, cause_effect_direction, cause, effect, generation_provenance)
  on public.learning_objects to authenticated;

revoke all on function public.apply_cause_effect_grounding() from public, anon, authenticated;
revoke all on function public.invalidate_cause_effect_grounding() from public, anon, authenticated;
