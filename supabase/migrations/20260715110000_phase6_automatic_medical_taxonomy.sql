-- Phase 6 P1 follow-up: deterministic per-Knowledge Item medical labels.
-- Learning Objects inherit labels through their required knowledge_item_id; labels
-- are intentionally not copied to avoid divergent provenance or user edits.

create or replace function public.persist_own_automatic_medical_taxonomy(
  p_knowledge_item_id uuid,
  p_assignments jsonb,
  p_mark_needs_review boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_entry jsonb;
  v_dimension public.medical_taxonomy_dimension;
  v_code text;
  v_role public.medical_taxonomy_assignment_role;
  v_confidence numeric;
  v_term_id uuid;
  v_inserted integer := 0;
  v_seen_primary_dimensions text[] := '{}';
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p_assignments) <> 'array' then raise exception 'Automatic taxonomy assignments must be an array'; end if;
  if not public.owns_knowledge_item(p_knowledge_item_id) then raise exception 'Knowledge Item not found'; end if;
  if not exists (
    select 1 from public.knowledge_items ki
    join public.courses c on c.id = ki.course_id
    where ki.id = p_knowledge_item_id and c.user_id = v_user_id
      and c.learning_mode = 'medicine' and c.sample_version is null
      and not ki.user_confirmed and not ki.user_edited
  ) then raise exception 'Automatic medical taxonomy is not available for this Knowledge Item'; end if;

  for v_entry in select value from jsonb_array_elements(p_assignments) loop
    if jsonb_typeof(v_entry) <> 'object'
      or v_entry - array['dimension', 'code', 'assignmentRole', 'confidence']::text[] <> '{}'::jsonb
      or jsonb_typeof(v_entry->'dimension') <> 'string'
      or jsonb_typeof(v_entry->'code') <> 'string'
      or jsonb_typeof(v_entry->'assignmentRole') <> 'string'
      or jsonb_typeof(v_entry->'confidence') <> 'number' then
      raise exception 'Automatic taxonomy assignment is invalid';
    end if;

    begin
      v_dimension := (v_entry->>'dimension')::public.medical_taxonomy_dimension;
      v_role := (v_entry->>'assignmentRole')::public.medical_taxonomy_assignment_role;
      v_confidence := (v_entry->>'confidence')::numeric;
    exception when invalid_text_representation then
      raise exception 'Automatic taxonomy assignment contains an unknown enum value';
    end;
    v_code := v_entry->>'code';
    if v_dimension not in ('discipline', 'organ_system')
      or v_confidence < 0.750 or v_confidence > 1 then
      raise exception 'Automatic taxonomy assignment is outside the allowed rule range';
    end if;
    if v_role = 'primary' then
      if v_dimension::text = any(v_seen_primary_dimensions) then
        raise exception 'Only one automatic primary assignment is allowed per dimension';
      end if;
      v_seen_primary_dimensions := array_append(v_seen_primary_dimensions, v_dimension::text);
    end if;

    -- A user decision, including an explicit rejection, always wins. Existing
    -- automatic or deterministic records are also left untouched for stable
    -- retry/reprocessing behavior.
    if exists (
      select 1 from public.knowledge_item_taxonomy_assignments a
      where a.knowledge_item_id = p_knowledge_item_id and a.dimension = v_dimension
        and a.assignment_source = 'user'
    ) then continue; end if;
    if v_role = 'primary' and exists (
      select 1 from public.knowledge_item_taxonomy_assignments a
      where a.knowledge_item_id = p_knowledge_item_id and a.dimension = v_dimension
        and a.assignment_role = 'primary' and a.review_status <> 'rejected'
    ) then continue; end if;

    select mt.id into v_term_id from public.medical_taxonomy_terms mt
    where mt.taxonomy_version = 'medical-v1' and mt.dimension = v_dimension
      and mt.code = v_code and mt.is_active;
    if v_term_id is null then raise exception 'Active taxonomy term not found'; end if;

    insert into public.knowledge_item_taxonomy_assignments (
      user_id, knowledge_item_id, taxonomy_term_id, dimension, assignment_role,
      assignment_source, review_status, confidence, classifier_version
    ) values (
      v_user_id, p_knowledge_item_id, v_term_id, v_dimension, v_role,
      'generation', 'suggested', v_confidence, 'rule:medical-auto-v1'
    ) on conflict (knowledge_item_id, taxonomy_term_id) do nothing;
    if found then v_inserted := v_inserted + 1; end if;
  end loop;

  if p_mark_needs_review then
    update public.knowledge_items set status = 'needs_review'
    where id = p_knowledge_item_id and user_confirmed = false and user_edited = false
      and status in ('draft', 'needs_review');
  end if;

  return pg_catalog.jsonb_build_object(
    'classifierVersion', 'rule:medical-auto-v1',
    'insertedCount', v_inserted,
    'needsReview', p_mark_needs_review
  );
end;
$$;

revoke all on function public.persist_own_automatic_medical_taxonomy(uuid, jsonb, boolean) from public, anon;
grant execute on function public.persist_own_automatic_medical_taxonomy(uuid, jsonb, boolean) to authenticated;
