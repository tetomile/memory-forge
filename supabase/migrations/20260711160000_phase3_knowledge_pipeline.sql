-- Phase 3: grounded Knowledge Item extraction, batch checkpoints, hierarchy,
-- duplicate/contradiction candidates, user edit protection, and RLS.

alter type public.importance_level add value if not exists 'excluded';

create type public.knowledge_item_status as enum (
  'draft', 'needs_review', 'approved', 'hidden', 'deleted'
);

create type public.knowledge_hierarchy_level as enum (
  'chapter', 'heading', 'theme', 'concept'
);

create type public.knowledge_candidate_kind as enum ('duplicate', 'contradiction');
create type public.knowledge_candidate_review_status as enum ('pending', 'confirmed', 'rejected');

alter table public.processing_jobs
  drop constraint processing_jobs_current_step_check;

alter table public.processing_jobs
  add constraint processing_jobs_current_step_check check (
    current_step in (
      'queued', 'validating_file', 'extracting_pages', 'checking_ocr',
      'persisting_chunks', 'finalizing_document',
      'loading_chunks', 'extracting_knowledge', 'validating_output',
      'persisting_items', 'detecting_candidates', 'linking_hierarchy',
      'finalizing_knowledge'
    )
  );

create unique index processing_jobs_one_extract_knowledge_idx
  on public.processing_jobs(document_id)
  where job_type = 'extract_knowledge';

create table public.knowledge_extraction_batches (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.processing_jobs(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  document_id uuid not null references public.documents(id) on delete cascade,
  batch_index integer not null check (batch_index >= 0),
  input_hash text not null check (char_length(input_hash) between 8 and 128),
  chunk_ids uuid[] not null check (cardinality(chunk_ids) > 0),
  page_start integer not null check (page_start > 0),
  page_end integer not null check (page_end >= page_start),
  status public.pipeline_status not null default 'pending',
  attempt_count integer not null default 0 check (attempt_count >= 0),
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id, batch_index),
  unique (job_id, input_hash),
  constraint knowledge_batch_time_order check (
    completed_at is null or started_at is null or completed_at >= started_at
  )
);

drop index knowledge_items_course_status_idx;

alter table public.knowledge_items
  add column generation_batch_id uuid references public.knowledge_extraction_batches(id) on delete set null,
  add column provider_item_key text not null default '' check (char_length(provider_item_key) <= 64),
  add column hierarchy_level public.knowledge_hierarchy_level not null default 'concept',
  add column hierarchy_path text[] not null default '{}',
  add column normalized_title text not null default '',
  add column source_chunk_ids uuid[] not null default '{}',
  add column user_edited boolean not null default false,
  add column phase3_status public.knowledge_item_status not null default 'draft';

update public.knowledge_items
set phase3_status = case status
  when 'needs_review' then 'needs_review'::public.knowledge_item_status
  when 'completed' then 'approved'::public.knowledge_item_status
  else 'draft'::public.knowledge_item_status
end;

alter table public.knowledge_items drop column status;
alter table public.knowledge_items rename column phase3_status to status;

alter table public.knowledge_items
  add constraint knowledge_items_source_chunks_present check (
    generation_batch_id is null or cardinality(source_chunk_ids) > 0
  ),
  add constraint knowledge_items_provider_key_for_batch check (
    generation_batch_id is null or char_length(provider_item_key) > 0
  );

create unique index knowledge_items_batch_provider_key_idx
  on public.knowledge_items(generation_batch_id, provider_item_key)
  where generation_batch_id is not null;
create index knowledge_items_course_status_idx on public.knowledge_items(course_id, status);
create index knowledge_items_course_hierarchy_idx
  on public.knowledge_items(course_id, hierarchy_level, parent_id);
create index knowledge_items_normalized_title_idx
  on public.knowledge_items(course_id, normalized_title);

create table public.knowledge_item_candidate_links (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  item_a_id uuid not null references public.knowledge_items(id) on delete cascade,
  item_b_id uuid not null references public.knowledge_items(id) on delete cascade,
  kind public.knowledge_candidate_kind not null,
  similarity_score numeric(4,3) not null check (similarity_score between 0 and 1),
  rationale text not null check (char_length(rationale) between 1 and 1000),
  review_status public.knowledge_candidate_review_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (item_a_id, item_b_id, kind),
  constraint candidate_link_order check (item_a_id < item_b_id)
);

create index knowledge_candidate_links_course_status_idx
  on public.knowledge_item_candidate_links(course_id, review_status, kind);
create index knowledge_candidate_links_item_b_idx
  on public.knowledge_item_candidate_links(item_b_id);

create trigger knowledge_extraction_batches_set_updated_at
before update on public.knowledge_extraction_batches
for each row execute function public.set_updated_at();

create trigger knowledge_item_candidate_links_set_updated_at
before update on public.knowledge_item_candidate_links
for each row execute function public.set_updated_at();

create or replace function public.validate_knowledge_batch_integrity()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_document_course_id uuid;
  v_job_document_id uuid;
  v_job_type text;
begin
  select course_id into v_document_course_id
  from public.documents where id = new.document_id;
  select document_id, job_type into v_job_document_id, v_job_type
  from public.processing_jobs where id = new.job_id;
  if v_document_course_id is null
    or v_document_course_id <> new.course_id
    or v_job_document_id <> new.document_id
    or v_job_type <> 'extract_knowledge' then
    raise exception 'Knowledge batch job/document/course provenance is invalid';
  end if;
  return new;
end;
$$;

create constraint trigger validate_knowledge_batch_integrity_trigger
after insert or update on public.knowledge_extraction_batches
deferrable initially deferred
for each row execute function public.validate_knowledge_batch_integrity();

create or replace function public.validate_knowledge_item_integrity()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_parent_course_id uuid;
  v_batch_course_id uuid;
  v_batch_document_id uuid;
  v_chunk_count integer;
  v_chunk_page_start integer;
  v_chunk_page_end integer;
  v_other_document_count integer;
begin
  if new.parent_id is not null then
    select course_id into v_parent_course_id
    from public.knowledge_items where id = new.parent_id;
    if v_parent_course_id is null or v_parent_course_id <> new.course_id then
      raise exception 'Knowledge Item parent must belong to the same course';
    end if;
  end if;

  if new.generation_batch_id is not null then
    select course_id, document_id into v_batch_course_id, v_batch_document_id
    from public.knowledge_extraction_batches where id = new.generation_batch_id;
    if v_batch_course_id is null
      or v_batch_course_id <> new.course_id
      or v_batch_document_id <> new.source_document_id then
      raise exception 'Knowledge Item batch provenance is invalid';
    end if;
  end if;

  select
    count(*), min(page_start), max(page_end),
    count(*) filter (where document_id <> new.source_document_id)
  into v_chunk_count, v_chunk_page_start, v_chunk_page_end, v_other_document_count
  from public.document_chunks
  where id = any(new.source_chunk_ids);

  if v_chunk_count <> cardinality(new.source_chunk_ids)
    or v_other_document_count > 0
    or v_chunk_page_start <> new.source_page_start
    or v_chunk_page_end <> new.source_page_end then
    raise exception 'Knowledge Item source chunks/pages do not match the source document';
  end if;
  return new;
end;
$$;

create constraint trigger validate_knowledge_item_integrity_trigger
after insert or update of parent_id, course_id, generation_batch_id,
  source_document_id, source_page_start, source_page_end, source_chunk_ids
on public.knowledge_items
deferrable initially deferred
for each row execute function public.validate_knowledge_item_integrity();

create or replace function public.validate_knowledge_candidate_link()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_item_a_course_id uuid;
  v_item_b_course_id uuid;
begin
  select course_id into v_item_a_course_id from public.knowledge_items where id = new.item_a_id;
  select course_id into v_item_b_course_id from public.knowledge_items where id = new.item_b_id;
  if v_item_a_course_id is null
    or v_item_b_course_id is null
    or v_item_a_course_id <> new.course_id
    or v_item_b_course_id <> new.course_id then
    raise exception 'Candidate items must belong to the same course';
  end if;
  return new;
end;
$$;

create constraint trigger validate_knowledge_candidate_link_trigger
after insert or update on public.knowledge_item_candidate_links
deferrable initially deferred
for each row execute function public.validate_knowledge_candidate_link();

create or replace function public.register_knowledge_job(p_document_id uuid)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_job_id uuid;
begin
  if auth.uid() is null or not public.owns_document(p_document_id) then
    raise exception 'Document not found';
  end if;
  if not exists (
    select 1 from public.documents
    where id = p_document_id and extraction_status = 'completed'
  ) then
    raise exception 'PDF text extraction must be completed first';
  end if;

  select id into v_job_id
  from public.processing_jobs
  where document_id = p_document_id and job_type = 'extract_knowledge';

  if v_job_id is null then
    v_job_id := gen_random_uuid();
    insert into public.processing_jobs (
      id, document_id, job_type, status, current_step, progress, attempt_count
    ) values (
      v_job_id, p_document_id, 'extract_knowledge', 'pending', 'loading_chunks', 0, 0
    );
  else
    update public.processing_jobs
    set
      status = case when status = 'completed' then status else 'pending'::public.pipeline_status end,
      error_message = case when status = 'completed' then error_message else null end,
      completed_at = case when status = 'completed' then completed_at else null end
    where id = v_job_id;
  end if;
  return v_job_id;
end;
$$;

create or replace function public.start_knowledge_job(p_job_id uuid, p_step text)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  if p_step not in (
    'loading_chunks', 'extracting_knowledge', 'validating_output',
    'persisting_items', 'detecting_candidates', 'linking_hierarchy',
    'finalizing_knowledge'
  ) then
    raise exception 'Invalid knowledge processing step';
  end if;
  update public.processing_jobs
  set
    status = 'processing',
    current_step = p_step,
    progress = case when progress = 0 then 5 else progress end,
    attempt_count = attempt_count + 1,
    error_message = null,
    started_at = now(),
    completed_at = null
  where id = p_job_id and job_type = 'extract_knowledge';
  if not found then raise exception 'Knowledge job not found'; end if;
end;
$$;

revoke all on function public.register_knowledge_job(uuid) from public;
revoke all on function public.register_knowledge_job(uuid) from anon;
grant execute on function public.register_knowledge_job(uuid) to authenticated;
revoke all on function public.start_knowledge_job(uuid, text) from public;
revoke all on function public.start_knowledge_job(uuid, text) from anon;
grant execute on function public.start_knowledge_job(uuid, text) to authenticated;

alter table public.knowledge_extraction_batches enable row level security;
alter table public.knowledge_item_candidate_links enable row level security;

create policy knowledge_batches_select_own
on public.knowledge_extraction_batches for select to authenticated
using (public.owns_document(document_id) and public.owns_course(course_id));
create policy knowledge_batches_insert_own
on public.knowledge_extraction_batches for insert to authenticated
with check (public.owns_document(document_id) and public.owns_course(course_id));
create policy knowledge_batches_update_own
on public.knowledge_extraction_batches for update to authenticated
using (public.owns_document(document_id) and public.owns_course(course_id))
with check (public.owns_document(document_id) and public.owns_course(course_id));
create policy knowledge_batches_delete_own
on public.knowledge_extraction_batches for delete to authenticated
using (public.owns_document(document_id) and public.owns_course(course_id));

create policy knowledge_candidates_select_own
on public.knowledge_item_candidate_links for select to authenticated
using (
  public.owns_course(course_id)
  and public.owns_knowledge_item(item_a_id)
  and public.owns_knowledge_item(item_b_id)
);
create policy knowledge_candidates_insert_own
on public.knowledge_item_candidate_links for insert to authenticated
with check (
  public.owns_course(course_id)
  and public.owns_knowledge_item(item_a_id)
  and public.owns_knowledge_item(item_b_id)
);
create policy knowledge_candidates_update_own
on public.knowledge_item_candidate_links for update to authenticated
using (
  public.owns_course(course_id)
  and public.owns_knowledge_item(item_a_id)
  and public.owns_knowledge_item(item_b_id)
)
with check (
  public.owns_course(course_id)
  and public.owns_knowledge_item(item_a_id)
  and public.owns_knowledge_item(item_b_id)
);
create policy knowledge_candidates_delete_own
on public.knowledge_item_candidate_links for delete to authenticated
using (
  public.owns_course(course_id)
  and public.owns_knowledge_item(item_a_id)
  and public.owns_knowledge_item(item_b_id)
);

grant select, insert, update, delete on public.knowledge_extraction_batches to authenticated;
grant select, insert, update, delete on public.knowledge_item_candidate_links to authenticated;
