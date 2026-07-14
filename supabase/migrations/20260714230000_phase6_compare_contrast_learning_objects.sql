-- Phase 6 P1-04: versioned, grounded Compare/Contrast Learning Objects.

alter type public.learning_object_type add value if not exists 'compare_contrast';
alter type public.learning_object_regeneration_scope add value if not exists 'force_compare_contrast';

alter table public.learning_objects drop constraint learning_objects_cause_effect_shape;
alter table public.learning_objects add constraint learning_objects_cause_effect_shape check (
  (type::text = 'cause_effect'
    and schema_version = 'cause-effect-v1'
    and cause_effect_direction in ('cause_to_effect', 'effect_to_cause')
    and char_length(trim(cause)) between 1 and 1000
    and char_length(trim(effect)) between 1 and 1000
    and regexp_replace(lower(normalize(cause, NFKC)), '[[:space:][:punct:][:cntrl:]]+', '', 'g')
        <> regexp_replace(lower(normalize(effect, NFKC)), '[[:space:][:punct:][:cntrl:]]+', '', 'g'))
  or
  (type::text <> 'cause_effect' and schema_version <> 'cause-effect-v1'
    and cause_effect_direction is null and cause is null and effect is null)
);

alter table public.learning_objects
  add column comparison_mode text,
  add column subject_a text,
  add column subject_b text,
  add column comparison_axes text[] not null default '{}',
  add column expected_similarities jsonb not null default '[]'::jsonb,
  add column expected_differences jsonb not null default '[]'::jsonb;

alter table public.learning_objects drop constraint learning_objects_schema_version_allowed;
alter table public.learning_objects add constraint learning_objects_schema_version_allowed check (
  schema_version in ('learning-object-v1', 'cause-effect-v1', 'compare-contrast-v1')
);
alter table public.learning_objects add constraint learning_objects_compare_contrast_shape check (
  (type::text = 'compare_contrast'
    and schema_version = 'compare-contrast-v1'
    and comparison_mode in ('similarities_and_differences', 'differences_only', 'choose_distinguishing_feature')
    and char_length(trim(subject_a)) between 1 and 300
    and char_length(trim(subject_b)) between 1 and 300
    and regexp_replace(lower(normalize(subject_a, NFKC)), '[[:space:][:punct:][:cntrl:]]+', '', 'g')
        <> regexp_replace(lower(normalize(subject_b, NFKC)), '[[:space:][:punct:][:cntrl:]]+', '', 'g')
    and cardinality(comparison_axes) between 2 and 4
    and comparison_axes <@ array[
      'mechanism', 'symptoms', 'diagnosis', 'tests', 'treatment',
      'complications', 'anatomy', 'physiology', 'adverse_effects', 'numeric_thresholds'
    ]::text[]
    and jsonb_typeof(expected_similarities) = 'array'
    and jsonb_typeof(expected_differences) = 'array'
    and jsonb_array_length(expected_differences) between 1 and 4
    and jsonb_array_length(expected_similarities) + jsonb_array_length(expected_differences) between 2 and 4
    and ((comparison_mode = 'similarities_and_differences' and jsonb_array_length(expected_similarities) >= 1)
      or (comparison_mode <> 'similarities_and_differences' and jsonb_array_length(expected_similarities) = 0)))
  or
  (type::text <> 'compare_contrast' and schema_version <> 'compare-contrast-v1'
    and comparison_mode is null and subject_a is null and subject_b is null
    and cardinality(comparison_axes) = 0
    and expected_similarities = '[]'::jsonb and expected_differences = '[]'::jsonb)
);

create or replace function public.validate_compare_contrast_shape()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_point jsonb;
begin
  if new.type::text <> 'compare_contrast' then return new; end if;
  if cardinality(new.comparison_axes) <> (select count(distinct axis) from unnest(new.comparison_axes) axis) then
    raise exception 'Comparison axes must be unique';
  end if;
  for v_point in select value from jsonb_array_elements(new.expected_similarities) loop
    if jsonb_typeof(v_point) <> 'object' or v_point - 'axis' - 'sharedFeature' <> '{}'::jsonb
       or jsonb_typeof(v_point->'axis') <> 'string' or jsonb_typeof(v_point->'sharedFeature') <> 'string'
       or not (v_point->>'axis' = any(new.comparison_axes))
       or char_length(trim(v_point->>'sharedFeature')) not between 1 and 500 then
      raise exception 'Invalid comparison similarity point';
    end if;
  end loop;
  for v_point in select value from jsonb_array_elements(new.expected_differences) loop
    if jsonb_typeof(v_point) <> 'object'
       or v_point - 'axis' - 'subjectAFeature' - 'subjectBFeature' <> '{}'::jsonb
       or jsonb_typeof(v_point->'axis') <> 'string'
       or jsonb_typeof(v_point->'subjectAFeature') <> 'string'
       or jsonb_typeof(v_point->'subjectBFeature') <> 'string'
       or not (v_point->>'axis' = any(new.comparison_axes))
       or char_length(trim(v_point->>'subjectAFeature')) not between 1 and 500
       or char_length(trim(v_point->>'subjectBFeature')) not between 1 and 500 then
      raise exception 'Invalid comparison difference point';
    end if;
  end loop;
  if exists (
    select 1 from unnest(new.comparison_axes) axis
    where not exists (select 1 from jsonb_array_elements(new.expected_similarities) point where point->>'axis' = axis)
      and not exists (select 1 from jsonb_array_elements(new.expected_differences) point where point->>'axis' = axis)
  ) then raise exception 'Every comparison axis must have a point'; end if;
  return new;
end;
$$;

create trigger validate_compare_contrast_shape_trigger
before insert or update of type, schema_version, comparison_mode, subject_a, subject_b,
  comparison_axes, expected_similarities, expected_differences
on public.learning_objects for each row execute function public.validate_compare_contrast_shape();

alter table public.question_route_decisions
  add column comparison_mode text check (
    comparison_mode is null or comparison_mode in ('similarities_and_differences', 'differences_only', 'choose_distinguishing_feature')
  ),
  add column comparison_subjects jsonb,
  add column comparison_axes text[] not null default '{}';
alter table public.question_route_decisions drop constraint question_route_decisions_router_version_check;
alter table public.question_route_decisions add constraint question_route_decisions_router_version_check check (
  router_version in ('question-router-v1', 'question-router-v2', 'question-router-v3')
);
alter table public.question_route_decisions drop constraint question_route_decisions_types;
alter table public.question_route_decisions add constraint question_route_decisions_types check (
  cardinality(alternative_question_types) <= 3
);
alter table public.question_route_decisions add constraint question_route_decisions_compare_contrast_shape check (
  (selected_question_type::text = 'compare_contrast'
    and comparison_mode is not null
    and jsonb_typeof(comparison_subjects) = 'object'
    and comparison_subjects - 'subjectA' - 'subjectB' = '{}'::jsonb
    and jsonb_typeof(comparison_subjects->'subjectA') = 'string'
    and jsonb_typeof(comparison_subjects->'subjectB') = 'string'
    and char_length(trim(comparison_subjects->>'subjectA')) between 1 and 300
    and char_length(trim(comparison_subjects->>'subjectB')) between 1 and 300
    and regexp_replace(lower(normalize(comparison_subjects->>'subjectA', NFKC)), '[[:space:][:punct:][:cntrl:]]+', '', 'g')
        <> regexp_replace(lower(normalize(comparison_subjects->>'subjectB', NFKC)), '[[:space:][:punct:][:cntrl:]]+', '', 'g')
    and cardinality(comparison_axes) between 2 and 4
    and comparison_axes <@ array[
      'mechanism', 'symptoms', 'diagnosis', 'tests', 'treatment',
      'complications', 'anatomy', 'physiology', 'adverse_effects', 'numeric_thresholds'
    ]::text[])
  or
  (selected_question_type::text <> 'compare_contrast'
    and comparison_mode is null and comparison_subjects is null and cardinality(comparison_axes) = 0)
);

create or replace function public.validate_compare_contrast_route_shape()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.selected_question_type::text = 'compare_contrast'
     and cardinality(new.comparison_axes) <>
       (select count(distinct axis) from unnest(new.comparison_axes) axis) then
    raise exception 'Comparison route axes must be unique';
  end if;
  return new;
end;
$$;

create trigger validate_compare_contrast_route_shape_trigger
before insert or update of selected_question_type, comparison_mode, comparison_subjects, comparison_axes
on public.question_route_decisions for each row execute function public.validate_compare_contrast_route_shape();

alter table public.learning_objects drop constraint learning_objects_grounding_flags_allowed;
alter table public.learning_objects add constraint learning_objects_grounding_flags_allowed check (
  grounding_flags <@ array[
    'missing_source_document', 'missing_source_chunk', 'chunk_document_mismatch',
    'invalid_page_range', 'excerpt_mismatch', 'answer_not_supported',
    'ambiguous_accepted_answers', 'answer_leak', 'duplicate_candidate',
    'validation_failed', 'unapproved', 'user_edited_after_check',
    'missing_cause_support', 'missing_effect_support', 'missing_causal_support',
    'ambiguous_causal_direction', 'association_not_causation', 'multiple_causal_claims',
    'missing_subject_a_support', 'missing_subject_b_support', 'missing_comparison_axis',
    'axis_not_shared', 'missing_similarity_support', 'missing_difference_support',
    'insufficient_distinguishing_feature', 'excessive_comparison_scope', 'comparison_answer_leak'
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
  if flags && array['answer_leak', 'comparison_answer_leak']::text[] then return 'answer_leak'; end if;
  if flags && array['ambiguous_accepted_answers', 'ambiguous_causal_direction', 'insufficient_distinguishing_feature']::text[] then return 'ambiguous_answer'; end if;
  if flags && array['duplicate_candidate']::text[] then return 'duplicate_candidate'; end if;
  if flags && array[
    'excerpt_mismatch', 'answer_not_supported', 'missing_cause_support',
    'missing_effect_support', 'missing_causal_support', 'association_not_causation',
    'multiple_causal_claims', 'missing_subject_a_support', 'missing_subject_b_support',
    'missing_comparison_axis', 'axis_not_shared', 'missing_similarity_support',
    'missing_difference_support', 'excessive_comparison_scope'
  ]::text[] then return 'weak_evidence'; end if;
  if flags && array['validation_failed', 'unapproved', 'user_edited_after_check']::text[] then return 'needs_human_review'; end if;
  return 'grounded';
end;
$$;

create or replace function public.comparison_axis_supported(evidence text, axis_name text)
returns boolean
language plpgsql
immutable
strict
set search_path = ''
as $$
begin
  return case axis_name
    when 'mechanism' then evidence ~* '(機序|作用機序|病態|mechanism|pathophysiology)'
    when 'symptoms' then evidence ~* '(症状|症候|所見|symptoms?|signs?)'
    when 'diagnosis' then evidence ~* '(診断|鑑別|diagnos|differential)'
    when 'tests' then evidence ~* '(検査|測定|画像|tests?|examin|imaging)'
    when 'treatment' then evidence ~* '(治療|管理|投与|treat|therapy|management)'
    when 'complications' then evidence ~* '(合併症|転帰|complications?|outcome)'
    when 'anatomy' then evidence ~* '(解剖|構造|部位|anatomy|structure)'
    when 'physiology' then evidence ~* '(生理|機能|physiology|function)'
    when 'adverse_effects' then evidence ~* '(副作用|有害事象|adverse effects?|toxicity)'
    when 'numeric_thresholds' then evidence ~* '(閾値|基準値|数値|以上|未満|threshold|cut-?off)'
    else false
  end;
end;
$$;

create or replace function public.apply_compare_contrast_grounding()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_evidence text := '';
  v_flags text[] := new.grounding_flags;
  v_axis text;
  v_point jsonb;
  v_feature_supported boolean;
begin
  if new.type::text <> 'compare_contrast' then return new; end if;
  select coalesce(string_agg(raw_content, E'\n' order by page_start, id), '') into v_evidence
  from public.document_chunks where id = any(new.source_chunk_ids);

  if not public.has_grounding_lexical_support(v_evidence, new.subject_a) then v_flags := array_append(v_flags, 'missing_subject_a_support'); end if;
  if not public.has_grounding_lexical_support(v_evidence, new.subject_b) then v_flags := array_append(v_flags, 'missing_subject_b_support'); end if;
  foreach v_axis in array new.comparison_axes loop
    if not public.comparison_axis_supported(v_evidence, v_axis) then v_flags := array_append(v_flags, 'missing_comparison_axis'); end if;
  end loop;
  for v_point in select value from jsonb_array_elements(new.expected_similarities) loop
    if not public.has_grounding_lexical_support(v_evidence, v_point->>'sharedFeature') then
      v_flags := array_append(v_flags, 'missing_similarity_support');
    end if;
  end loop;
  for v_point in select value from jsonb_array_elements(new.expected_differences) loop
    if not public.has_grounding_lexical_support(v_evidence, v_point->>'subjectAFeature')
       or not public.has_grounding_lexical_support(v_evidence, v_point->>'subjectBFeature') then
      v_flags := array_append(v_flags, 'missing_difference_support');
      v_flags := array_append(v_flags, 'axis_not_shared');
    end if;
  end loop;
  if new.source_excerpt !~* '(一方|対して|異な|違い|相違|より(高|低|多|少)|whereas|unlike|differs?|in contrast)' then
    v_flags := array_append(v_flags, 'missing_difference_support');
  end if;
  if new.comparison_mode = 'choose_distinguishing_feature' then
    select coalesce(bool_or(
      public.normalize_grounding_text(new.answer) = public.normalize_grounding_text(point->>'subjectAFeature')
      or public.normalize_grounding_text(new.answer) = public.normalize_grounding_text(point->>'subjectBFeature')
    ), false) into v_feature_supported
    from jsonb_array_elements(new.expected_differences) point;
    if not v_feature_supported then v_flags := array_append(v_flags, 'insufficient_distinguishing_feature'); end if;
  end if;
  if cardinality(new.comparison_axes) > 4
     or jsonb_array_length(new.expected_similarities) + jsonb_array_length(new.expected_differences) > 4 then
    v_flags := array_append(v_flags, 'excessive_comparison_scope');
  end if;
  if position(public.normalize_grounding_text(new.answer) in public.normalize_grounding_text(new.prompt)) > 0 then
    v_flags := array_append(v_flags, 'comparison_answer_leak');
  end if;
  select coalesce(array_agg(distinct flag order by flag), '{}') into v_flags from unnest(v_flags) flag;
  update public.learning_objects
  set grounding_flags = v_flags,
      grounding_status = public.derive_learning_object_grounding_status(v_flags)
  where id = new.id;
  return new;
end;
$$;

create trigger apply_compare_contrast_grounding_trigger
after update of grounding_checked_at on public.learning_objects
for each row when (new.grounding_checked_at is not null)
execute function public.apply_compare_contrast_grounding();

create or replace function public.invalidate_compare_contrast_grounding()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (old.comparison_mode, old.subject_a, old.subject_b, old.comparison_axes,
      old.expected_similarities, old.expected_differences)
     is distinct from
     (new.comparison_mode, new.subject_a, new.subject_b, new.comparison_axes,
      new.expected_similarities, new.expected_differences) then
    new.grounding_status := 'needs_human_review';
    new.grounding_flags := array['user_edited_after_check'];
    new.grounding_checked_at := null;
  end if;
  return new;
end;
$$;

create trigger invalidate_compare_contrast_grounding_trigger
before update of comparison_mode, subject_a, subject_b, comparison_axes,
  expected_similarities, expected_differences
on public.learning_objects for each row execute function public.invalidate_compare_contrast_grounding();

create or replace function public.capture_learning_object_revision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (old.prompt, old.answer, old.accepted_answers, old.explanation, old.hint,
      old.misconception, old.importance, old.type, old.schema_version,
      old.cause_effect_direction, old.cause, old.effect, old.comparison_mode,
      old.subject_a, old.subject_b, old.comparison_axes, old.expected_similarities,
      old.expected_differences)
     is distinct from
     (new.prompt, new.answer, new.accepted_answers, new.explanation, new.hint,
      new.misconception, new.importance, new.type, new.schema_version,
      new.cause_effect_direction, new.cause, new.effect, new.comparison_mode,
      new.subject_a, new.subject_b, new.comparison_axes, new.expected_similarities,
      new.expected_differences) then
    insert into public.learning_object_revisions (learning_object_id, changed_by, previous_data, change_reason)
    values (old.id, auth.uid(), jsonb_build_object(
      'type', old.type, 'schemaVersion', old.schema_version,
      'causeEffectDirection', old.cause_effect_direction, 'cause', old.cause, 'effect', old.effect,
      'comparisonMode', old.comparison_mode, 'subjectA', old.subject_a, 'subjectB', old.subject_b,
      'comparisonAxes', old.comparison_axes, 'expectedSimilarities', old.expected_similarities,
      'expectedDifferences', old.expected_differences, 'prompt', old.prompt, 'answer', old.answer,
      'acceptedAnswers', old.accepted_answers, 'explanation', old.explanation,
      'hint', old.hint, 'misconception', old.misconception, 'importance', old.importance,
      'status', old.status, 'validationStatus', old.validation_status, 'updatedAt', old.updated_at
    ), 'user_edit');
    new.user_edited := true;
    new.user_confirmed := false;
    new.status := 'needs_review';
    new.validation_status := 'needs_review';
  end if;
  return new;
end;
$$;

grant insert (comparison_mode, subject_a, subject_b, comparison_axes, expected_similarities, expected_differences)
  on public.learning_objects to authenticated;
grant update (comparison_mode, subject_a, subject_b, comparison_axes, expected_similarities, expected_differences)
  on public.learning_objects to authenticated;

revoke all on function public.validate_compare_contrast_shape() from public, anon, authenticated;
revoke all on function public.validate_compare_contrast_route_shape() from public, anon, authenticated;
revoke all on function public.comparison_axis_supported(text, text) from public, anon, authenticated;
revoke all on function public.apply_compare_contrast_grounding() from public, anon, authenticated;
revoke all on function public.invalidate_compare_contrast_grounding() from public, anon, authenticated;
