-- Phase 4: grounded Atomic Q&A/Cloze generation, independent validation,
-- per-Knowledge-Item checkpoints, duplicate candidates, edit history, and RLS.

create type public.learning_object_status as enum (
  'draft', 'needs_review', 'approved', 'hidden', 'deleted'
);
create type public.learning_object_validation_status as enum (
  'pending', 'valid', 'needs_review', 'rejected'
);
create type public.learning_object_regeneration_scope as enum (
  'full', 'knowledge_item', 'force_atomic_qa', 'force_cloze',
  'prompt_only', 'explanation_only'
);
create type public.learning_object_candidate_review_status as enum (
  'pending', 'confirmed', 'rejected'
);

alter table public.processing_jobs
  drop constraint processing_jobs_current_step_check;
alter table public.processing_jobs
  add constraint processing_jobs_current_step_check check (
    current_step in (
      'queued', 'validating_file', 'extracting_pages', 'checking_ocr',
      'persisting_chunks', 'finalizing_document',
      'loading_chunks', 'extracting_knowledge', 'validating_output',
      'persisting_items', 'detecting_candidates', 'linking_hierarchy',
      'finalizing_knowledge',
      'loading_knowledge_item', 'generating_learning_objects',
      'validating_learning_objects', 'persisting_learning_objects',
      'detecting_learning_object_duplicates', 'finalizing_learning_objects'
    )
  );
alter table public.processing_jobs
  add column total_items integer not null default 0 check (total_items >= 0),
  add column processed_items integer not null default 0 check (processed_items >= 0),
  add column failed_items integer not null default 0 check (failed_items >= 0),
  add constraint processing_jobs_item_counts check (
    processed_items <= total_items and failed_items <= total_items
  );

create unique index processing_jobs_one_generate_learning_objects_idx
  on public.processing_jobs(document_id)
  where job_type = 'generate_learning_objects';

create table public.learning_object_generation_items (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.processing_jobs(id) on delete cascade,
  knowledge_item_id uuid not null references public.knowledge_items(id) on delete cascade,
  input_hash text not null check (char_length(input_hash) between 8 and 128),
  status public.pipeline_status not null default 'pending',
  attempt_count integer not null default 0 check (attempt_count >= 0),
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id, knowledge_item_id),
  constraint learning_generation_item_time_order check (
    completed_at is null or started_at is null or completed_at >= started_at
  )
);

drop index learning_objects_knowledge_status_idx;

alter table public.learning_objects
  add column phase4_validation_status public.learning_object_validation_status not null default 'pending',
  add column phase4_status public.learning_object_status not null default 'draft',
  add column generation_item_id uuid references public.learning_object_generation_items(id) on delete set null,
  add column provider_item_key text not null default '' check (char_length(provider_item_key) <= 64),
  add column normalized_prompt text not null default '',
  add column normalized_answer text not null default '',
  add column validation_issues text[] not null default '{}',
  add column user_confirmed boolean not null default false,
  add column generated_at timestamptz not null default now(),
  add column regeneration_of_id uuid references public.learning_objects(id) on delete set null,
  add column regeneration_scope public.learning_object_regeneration_scope,
  add column is_regeneration_candidate boolean not null default false;

update public.learning_objects
set
  phase4_validation_status = case validation_status::text
    when 'valid' then 'valid'::public.learning_object_validation_status
    when 'needs_review' then 'needs_review'::public.learning_object_validation_status
    when 'invalid' then 'rejected'::public.learning_object_validation_status
    else 'pending'::public.learning_object_validation_status
  end,
  phase4_status = case status::text
    when 'active' then 'approved'::public.learning_object_status
    when 'paused' then 'hidden'::public.learning_object_status
    when 'archived' then 'hidden'::public.learning_object_status
    when 'deleted' then 'deleted'::public.learning_object_status
    else 'draft'::public.learning_object_status
  end,
  normalized_prompt = lower(regexp_replace(prompt, '[[:space:][:punct:]]+', '', 'g')),
  normalized_answer = lower(regexp_replace(answer, '[[:space:][:punct:]]+', '', 'g'));

alter table public.learning_objects drop column validation_status;
alter table public.learning_objects rename column phase4_validation_status to validation_status;
alter table public.learning_objects drop column status;
alter table public.learning_objects rename column phase4_status to status;

alter table public.learning_objects
  add constraint learning_objects_generation_provider_key check (
    generation_item_id is null or char_length(provider_item_key) > 0
  ),
  add constraint learning_objects_regeneration_shape check (
    (is_regeneration_candidate and regeneration_scope is not null)
    or (not is_regeneration_candidate and regeneration_scope is null and regeneration_of_id is null)
  ),
  add constraint learning_objects_not_own_regeneration check (
    regeneration_of_id is null or regeneration_of_id <> id
  );

create unique index learning_objects_generation_provider_key_idx
  on public.learning_objects(generation_item_id, provider_item_key)
  where generation_item_id is not null;
create index learning_objects_knowledge_status_idx
  on public.learning_objects(knowledge_item_id, status, validation_status);
create index learning_objects_filter_idx
  on public.learning_objects(type, importance, status, validation_status, created_at desc);
create index learning_objects_normalized_prompt_idx
  on public.learning_objects(knowledge_item_id, normalized_prompt);
create index learning_objects_regeneration_idx
  on public.learning_objects(regeneration_of_id)
  where regeneration_of_id is not null;

create table public.learning_object_candidate_links (
  id uuid primary key default gen_random_uuid(),
  object_a_id uuid not null references public.learning_objects(id) on delete cascade,
  object_b_id uuid not null references public.learning_objects(id) on delete cascade,
  similarity_score numeric(4,3) not null check (similarity_score between 0 and 1),
  rationale text not null check (char_length(rationale) between 1 and 1000),
  review_status public.learning_object_candidate_review_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (object_a_id, object_b_id),
  constraint learning_object_candidate_order check (object_a_id < object_b_id)
);

create table public.learning_object_revisions (
  id uuid primary key default gen_random_uuid(),
  learning_object_id uuid not null references public.learning_objects(id) on delete cascade,
  changed_by uuid references auth.users(id) on delete set null,
  previous_data jsonb not null check (jsonb_typeof(previous_data) = 'object'),
  change_reason text not null default 'user_edit' check (char_length(change_reason) between 1 and 100),
  created_at timestamptz not null default now()
);
create index learning_object_revisions_object_created_idx
  on public.learning_object_revisions(learning_object_id, created_at desc);

create trigger learning_object_generation_items_set_updated_at
before update on public.learning_object_generation_items
for each row execute function public.set_updated_at();
create trigger learning_object_candidate_links_set_updated_at
before update on public.learning_object_candidate_links
for each row execute function public.set_updated_at();

create or replace function public.validate_learning_generation_item_integrity()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_job_document_id uuid;
  v_job_type text;
  v_knowledge_document_id uuid;
begin
  select document_id, job_type into v_job_document_id, v_job_type
  from public.processing_jobs where id = new.job_id;
  select source_document_id into v_knowledge_document_id
  from public.knowledge_items where id = new.knowledge_item_id;
  if v_job_type <> 'generate_learning_objects'
    or v_job_document_id is null
    or v_job_document_id <> v_knowledge_document_id then
    raise exception 'Learning generation job and Knowledge Item provenance are invalid';
  end if;
  return new;
end;
$$;

create constraint trigger validate_learning_generation_item_integrity_trigger
after insert or update on public.learning_object_generation_items
deferrable initially deferred
for each row execute function public.validate_learning_generation_item_integrity();

create or replace function public.validate_learning_object_integrity()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_source_document_id uuid;
  v_page_start integer;
  v_page_end integer;
  v_source_excerpt text;
  v_source_chunk_ids uuid[];
  v_generation_knowledge_item_id uuid;
begin
  select source_document_id, source_page_start, source_page_end, source_excerpt, source_chunk_ids
  into v_source_document_id, v_page_start, v_page_end, v_source_excerpt, v_source_chunk_ids
  from public.knowledge_items where id = new.knowledge_item_id;
  if v_source_document_id is null
    or new.source_document_id <> v_source_document_id
    or new.source_page_start <> v_page_start
    or new.source_page_end <> v_page_end
    or regexp_replace(lower(new.source_excerpt), '[[:space:][:punct:]]+', '', 'g')
       <> regexp_replace(lower(v_source_excerpt), '[[:space:][:punct:]]+', '', 'g')
    or cardinality(new.source_chunk_ids) <> cardinality(v_source_chunk_ids)
    or not (new.source_chunk_ids <@ v_source_chunk_ids and v_source_chunk_ids <@ new.source_chunk_ids) then
    raise exception 'Learning Object provenance must exactly match its Knowledge Item';
  end if;
  if new.generation_item_id is not null then
    select knowledge_item_id into v_generation_knowledge_item_id
    from public.learning_object_generation_items where id = new.generation_item_id;
    if v_generation_knowledge_item_id is null or v_generation_knowledge_item_id <> new.knowledge_item_id then
      raise exception 'Learning Object generation checkpoint is invalid';
    end if;
  end if;
  if new.regeneration_of_id is not null and not exists (
    select 1 from public.learning_objects
    where id = new.regeneration_of_id and knowledge_item_id = new.knowledge_item_id
  ) then
    raise exception 'Regeneration source must belong to the same Knowledge Item';
  end if;
  return new;
end;
$$;

create constraint trigger validate_learning_object_integrity_trigger
after insert or update of knowledge_item_id, generation_item_id, source_document_id,
  source_page_start, source_page_end, source_excerpt, source_chunk_ids, regeneration_of_id
on public.learning_objects
deferrable initially deferred
for each row execute function public.validate_learning_object_integrity();

create or replace function public.validate_learning_object_candidate_link()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_course_a uuid;
  v_course_b uuid;
begin
  select ki.course_id into v_course_a
  from public.learning_objects lo join public.knowledge_items ki on ki.id = lo.knowledge_item_id
  where lo.id = new.object_a_id;
  select ki.course_id into v_course_b
  from public.learning_objects lo join public.knowledge_items ki on ki.id = lo.knowledge_item_id
  where lo.id = new.object_b_id;
  if v_course_a is null or v_course_b is null or v_course_a <> v_course_b then
    raise exception 'Duplicate candidate objects must belong to the same course';
  end if;
  return new;
end;
$$;

create constraint trigger validate_learning_object_candidate_link_trigger
after insert or update on public.learning_object_candidate_links
deferrable initially deferred
for each row execute function public.validate_learning_object_candidate_link();

create or replace function public.capture_learning_object_revision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (old.prompt, old.answer, old.accepted_answers, old.explanation, old.hint,
      old.misconception, old.importance, old.type)
     is distinct from
     (new.prompt, new.answer, new.accepted_answers, new.explanation, new.hint,
      new.misconception, new.importance, new.type) then
    insert into public.learning_object_revisions (
      learning_object_id, changed_by, previous_data, change_reason
    ) values (
      old.id,
      auth.uid(),
      jsonb_build_object(
        'type', old.type, 'prompt', old.prompt, 'answer', old.answer,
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

create trigger capture_learning_object_revision_trigger
before update on public.learning_objects
for each row execute function public.capture_learning_object_revision();

create or replace function public.register_learning_object_job(p_knowledge_item_id uuid)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_document_id uuid;
  v_job_id uuid;
begin
  if auth.uid() is null or not public.owns_knowledge_item(p_knowledge_item_id) then
    raise exception 'Knowledge Item not found';
  end if;
  select source_document_id into v_document_id
  from public.knowledge_items
  where id = p_knowledge_item_id and status = 'approved';
  if v_document_id is null then raise exception 'Knowledge Item must be approved'; end if;

  select id into v_job_id from public.processing_jobs
  where document_id = v_document_id and job_type = 'generate_learning_objects';
  if v_job_id is null then
    v_job_id := gen_random_uuid();
    insert into public.processing_jobs (
      id, document_id, job_type, status, current_step, progress
    ) values (
      v_job_id, v_document_id, 'generate_learning_objects', 'pending', 'loading_knowledge_item', 0
    );
  elsif not exists (
    select 1 from public.learning_object_generation_items
    where job_id = v_job_id and knowledge_item_id = p_knowledge_item_id
      and status in ('completed', 'needs_review')
  ) then
    update public.processing_jobs
    set status = 'pending', current_step = 'loading_knowledge_item',
        progress = 0, error_message = null, completed_at = null
    where id = v_job_id;
  end if;
  return v_job_id;
end;
$$;

revoke all on function public.register_learning_object_job(uuid) from public;
revoke all on function public.register_learning_object_job(uuid) from anon;
grant execute on function public.register_learning_object_job(uuid) to authenticated;

alter table public.learning_object_generation_items enable row level security;
alter table public.learning_object_candidate_links enable row level security;
alter table public.learning_object_revisions enable row level security;

create policy learning_generation_items_select_own
on public.learning_object_generation_items for select to authenticated
using (public.owns_knowledge_item(knowledge_item_id));
create policy learning_generation_items_insert_own
on public.learning_object_generation_items for insert to authenticated
with check (public.owns_knowledge_item(knowledge_item_id));
create policy learning_generation_items_update_own
on public.learning_object_generation_items for update to authenticated
using (public.owns_knowledge_item(knowledge_item_id))
with check (public.owns_knowledge_item(knowledge_item_id));
create policy learning_generation_items_delete_own
on public.learning_object_generation_items for delete to authenticated
using (public.owns_knowledge_item(knowledge_item_id));

create policy learning_object_candidates_select_own
on public.learning_object_candidate_links for select to authenticated
using (public.owns_learning_object(object_a_id) and public.owns_learning_object(object_b_id));
create policy learning_object_candidates_insert_own
on public.learning_object_candidate_links for insert to authenticated
with check (public.owns_learning_object(object_a_id) and public.owns_learning_object(object_b_id));
create policy learning_object_candidates_update_own
on public.learning_object_candidate_links for update to authenticated
using (public.owns_learning_object(object_a_id) and public.owns_learning_object(object_b_id))
with check (public.owns_learning_object(object_a_id) and public.owns_learning_object(object_b_id));
create policy learning_object_candidates_delete_own
on public.learning_object_candidate_links for delete to authenticated
using (public.owns_learning_object(object_a_id) and public.owns_learning_object(object_b_id));

create policy learning_object_revisions_select_own
on public.learning_object_revisions for select to authenticated
using (public.owns_learning_object(learning_object_id));

grant select, insert, update, delete on public.learning_object_generation_items to authenticated;
grant select, insert, update, delete on public.learning_object_candidate_links to authenticated;
grant select on public.learning_object_revisions to authenticated;
