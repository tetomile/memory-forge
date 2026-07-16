-- Persist only the minimum safe link from a completed immediate repair to one
-- Daily Prescription item. The link supports aggregate measurement without
-- copying PDF content, prompts, answers, excerpts, or user responses.

alter table public.study_prescription_items
  add column recall_repair_id uuid unique references public.recall_repairs(id) on delete set null,
  add column recall_repair_target_date date,
  add column recall_repair_not_before_at timestamptz,
  add column recall_repair_policy text;

alter table public.study_prescription_items
  drop constraint study_prescription_items_queue_shape,
  add constraint study_prescription_items_queue_shape check (
    (queue_type = 'new_learning' and is_new)
    or (queue_type in ('overdue_review', 'due_review', 'recall_repair_follow_up') and not is_new)
  ),
  add constraint study_prescription_items_recall_repair_shape check (
    (recall_repair_id is null and recall_repair_target_date is null and recall_repair_not_before_at is null and recall_repair_policy is null)
    or (
      recall_repair_id is not null
      and recall_repair_policy in (
        'exam_0_2_hours', 'exam_0_2_next_day', 'exam_3_7_next_day',
        'exam_3_7_day_3', 'exam_8_plus_next_day', 'exam_8_plus_day_7', 'fsrs_due'
      )
      and (
        (recall_repair_policy = 'fsrs_due' and recall_repair_target_date is null and recall_repair_not_before_at is null)
        or (recall_repair_policy <> 'fsrs_due' and recall_repair_target_date is not null)
      )
    )
  );

create index study_prescription_items_recall_repair_idx
  on public.study_prescription_items(recall_repair_id)
  where recall_repair_id is not null;

-- Same signature as P6-04. This replacement only permits the new, bounded
-- queue/reason values; it preserves all original owner and content checks.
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
       or v_item.queue_type not in ('overdue_review', 'due_review', 'new_learning', 'recall_repair_follow_up')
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
        'carryover_from_previous_plan', 'recall_repair_follow_up'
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

create or replace function public.attach_own_adaptive_recall_repair_follow_ups(
  p_prescription_id uuid,
  p_follow_ups jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_course_id uuid;
  v_follow_up record;
  v_item_id uuid;
  v_existing_prescription_id uuid;
  v_existing_learning_object_id uuid;
  v_prescription_date date;
  v_count integer := 0;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p_follow_ups) <> 'array' or jsonb_array_length(p_follow_ups) > 3 then
    raise exception 'Recall repair follow-up payload is invalid';
  end if;
  select course_id, prescription_date into v_course_id, v_prescription_date
  from public.study_prescriptions
  where id = p_prescription_id and user_id = v_user_id and public.owns_course(course_id)
  for update;
  if not found then raise exception 'Prescription not found'; end if;

  for v_follow_up in
    select * from jsonb_to_recordset(p_follow_ups) as item(
      repair_id uuid,
      learning_object_id uuid,
      target_date date,
      not_before_at timestamptz,
      policy text
    )
  loop
    v_count := v_count + 1;
    if v_follow_up.repair_id is null or v_follow_up.learning_object_id is null
       or v_follow_up.policy not in (
         'exam_0_2_hours', 'exam_0_2_next_day', 'exam_3_7_next_day',
         'exam_3_7_day_3', 'exam_8_plus_next_day', 'exam_8_plus_day_7', 'fsrs_due'
       )
       or (v_follow_up.policy = 'fsrs_due' and (v_follow_up.target_date is not null or v_follow_up.not_before_at is not null))
       or (v_follow_up.policy <> 'fsrs_due' and (v_follow_up.target_date is null or v_follow_up.target_date > v_prescription_date)) then
      raise exception 'Recall repair follow-up is invalid';
    end if;
    if not exists (
      select 1
      from public.recall_repairs rr
      join public.learning_objects lo on lo.id = rr.repair_learning_object_id
      join public.knowledge_items ki on ki.id = lo.knowledge_item_id
      where rr.id = v_follow_up.repair_id
        and rr.user_id = v_user_id
        and rr.status = 'completed'
        and rr.repair_learning_object_id = v_follow_up.learning_object_id
        and ki.course_id = v_course_id
        and public.owns_learning_object(lo.id)
    ) then
      raise exception 'Recall repair follow-up is unavailable';
    end if;
    select prescription_id, learning_object_id
    into v_existing_prescription_id, v_existing_learning_object_id
    from public.study_prescription_items
    where recall_repair_id = v_follow_up.repair_id;
    if found then
      if v_existing_prescription_id = p_prescription_id and v_existing_learning_object_id = v_follow_up.learning_object_id then
        continue;
      end if;
      raise exception 'Recall repair follow-up is already scheduled';
    end if;
    select id into v_item_id
    from public.study_prescription_items
    where prescription_id = p_prescription_id
      and learning_object_id = v_follow_up.learning_object_id
      and recall_repair_id is null
    for update;
    if not found then raise exception 'Prescription item is unavailable for recall repair'; end if;
    update public.study_prescription_items
    set recall_repair_id = v_follow_up.repair_id,
        recall_repair_target_date = v_follow_up.target_date,
        recall_repair_not_before_at = v_follow_up.not_before_at,
        recall_repair_policy = v_follow_up.policy
    where id = v_item_id;
  end loop;
  if v_count <> jsonb_array_length(p_follow_ups) then raise exception 'Recall repair follow-up count is invalid'; end if;
  return jsonb_build_object('attachedCount', v_count);
end;
$$;

revoke all on function public.attach_own_adaptive_recall_repair_follow_ups(uuid, jsonb) from public, anon;
grant execute on function public.attach_own_adaptive_recall_repair_follow_ups(uuid, jsonb) to authenticated;
