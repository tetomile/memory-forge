-- Memory Forge initial PostgreSQL schema, ownership model, RLS, and private PDF storage.
-- Apply with the Supabase CLI or SQL editor as a single migration.

create extension if not exists pgcrypto;

create type public.learning_mode as enum (
  'general', 'medicine', 'language', 'law', 'history', 'science', 'custom'
);
create type public.course_level as enum ('beginner', 'intermediate', 'advanced');
create type public.study_focus as enum ('memory', 'understanding', 'practice');
create type public.record_status as enum ('draft', 'active', 'paused', 'archived', 'deleted');
create type public.pipeline_status as enum (
  'pending', 'processing', 'completed', 'failed', 'needs_review', 'cancelled'
);
create type public.ocr_status as enum ('not_required', 'required', 'pending', 'completed', 'failed');
create type public.knowledge_category as enum (
  'definition', 'cause', 'mechanism', 'feature', 'comparison', 'number', 'sequence', 'application', 'other'
);
create type public.importance_level as enum ('essential', 'important', 'standard', 'advanced');
create type public.learning_object_type as enum ('atomic_qa', 'cloze');
create type public.validation_status as enum ('pending', 'valid', 'invalid', 'needs_review');
create type public.fsrs_state as enum ('new', 'learning', 'review', 'relearning');
create type public.review_rating as enum ('again', 'hard', 'good', 'easy');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  timezone text not null default 'Asia/Tokyo',
  daily_study_minutes integer not null default 30 check (daily_study_minutes between 5 and 720),
  default_retention_target numeric(4,3) not null default 0.900 check (default_retention_target between 0.700 and 0.990),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  subject text not null default '' check (char_length(subject) <= 120),
  learning_mode public.learning_mode not null default 'general',
  exam_date date,
  level public.course_level not null default 'beginner',
  goal text not null default '' check (char_length(goal) <= 2000),
  focus public.study_focus not null default 'memory',
  desired_question_count integer check (desired_question_count between 1 and 5000),
  status public.record_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  filename text not null check (char_length(filename) between 1 and 255),
  storage_path text not null unique check (char_length(storage_path) between 1 and 1024),
  mime_type text not null check (mime_type = 'application/pdf'),
  file_size bigint not null check (file_size between 1 and 26214400),
  page_count integer check (page_count is null or page_count > 0),
  priority integer not null default 0 check (priority between -100 and 100),
  excluded_pages integer[] not null default '{}',
  extraction_status public.pipeline_status not null default 'pending',
  ocr_status public.ocr_status not null default 'pending',
  processing_error text,
  uploaded_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint excluded_pages_positive check (
    excluded_pages = '{}' or 0 < all(excluded_pages)
  )
);

create table public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  page_start integer not null check (page_start > 0),
  page_end integer not null check (page_end >= page_start),
  heading_path text[] not null default '{}',
  raw_content text not null check (char_length(raw_content) > 0),
  normalized_content text not null check (char_length(normalized_content) > 0),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);

create table public.knowledge_items (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  parent_id uuid references public.knowledge_items(id) on delete set null,
  title text not null check (char_length(title) between 1 and 300),
  description text not null default '',
  category public.knowledge_category not null default 'other',
  importance public.importance_level not null default 'standard',
  estimated_difficulty numeric(4,3) not null check (estimated_difficulty between 0 and 1),
  ai_confidence numeric(4,3) not null check (ai_confidence between 0 and 1),
  source_document_id uuid not null references public.documents(id) on delete restrict,
  source_page_start integer not null check (source_page_start > 0),
  source_page_end integer not null check (source_page_end >= source_page_start),
  source_excerpt text not null check (char_length(source_excerpt) > 0),
  status public.pipeline_status not null default 'pending',
  user_confirmed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint knowledge_parent_not_self check (parent_id is null or parent_id <> id)
);

create table public.knowledge_item_prerequisites (
  knowledge_item_id uuid not null references public.knowledge_items(id) on delete cascade,
  prerequisite_id uuid not null references public.knowledge_items(id) on delete cascade,
  primary key (knowledge_item_id, prerequisite_id),
  constraint prerequisite_not_self check (knowledge_item_id <> prerequisite_id)
);

create table public.knowledge_item_relations (
  knowledge_item_id uuid not null references public.knowledge_items(id) on delete cascade,
  related_item_id uuid not null references public.knowledge_items(id) on delete cascade,
  primary key (knowledge_item_id, related_item_id),
  constraint related_not_self check (knowledge_item_id <> related_item_id)
);

create table public.knowledge_item_sources (
  knowledge_item_id uuid not null references public.knowledge_items(id) on delete cascade,
  document_chunk_id uuid not null references public.document_chunks(id) on delete cascade,
  primary key (knowledge_item_id, document_chunk_id)
);

create table public.learning_objects (
  id uuid primary key default gen_random_uuid(),
  knowledge_item_id uuid not null references public.knowledge_items(id) on delete cascade,
  type public.learning_object_type not null,
  prompt text not null check (char_length(prompt) > 0),
  answer text not null check (char_length(answer) > 0),
  accepted_answers text[] not null default '{}',
  explanation text not null default '',
  hint text,
  misconception text,
  importance public.importance_level not null default 'standard',
  estimated_difficulty numeric(4,3) not null check (estimated_difficulty between 0 and 1),
  ai_confidence numeric(4,3) not null check (ai_confidence between 0 and 1),
  validation_status public.validation_status not null default 'pending',
  source_document_id uuid not null references public.documents(id) on delete restrict,
  source_page_start integer not null check (source_page_start > 0),
  source_page_end integer not null check (source_page_end >= source_page_start),
  source_excerpt text not null check (char_length(source_excerpt) > 0),
  source_chunk_ids uuid[] not null default '{}',
  user_edited boolean not null default false,
  status public.record_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.review_states (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  learning_object_id uuid not null references public.learning_objects(id) on delete cascade,
  fsrs_state public.fsrs_state not null default 'new',
  due_at timestamptz not null default now(),
  stability numeric(12,6) not null default 0 check (stability >= 0),
  difficulty numeric(12,6) not null default 0 check (difficulty >= 0),
  retrievability numeric(12,9) not null default 0 check (retrievability between 0 and 1),
  last_reviewed_at timestamptz,
  scheduled_days integer not null default 0 check (scheduled_days >= 0),
  elapsed_days integer not null default 0 check (elapsed_days >= 0),
  reps integer not null default 0 check (reps >= 0),
  lapses integer not null default 0 check (lapses >= 0),
  review_count integer not null default 0 check (review_count >= 0),
  average_response_time_ms integer not null default 0 check (average_response_time_ms >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, learning_object_id)
);

create table public.review_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  learning_object_id uuid not null references public.learning_objects(id) on delete cascade,
  reviewed_at timestamptz not null default now(),
  rating public.review_rating not null,
  user_answer text not null default '',
  ai_judgement boolean,
  user_corrected_judgement boolean,
  response_time_ms integer not null check (response_time_ms >= 0),
  confidence_level smallint check (confidence_level between 1 and 5),
  hint_used boolean not null default false,
  scheduled_days integer not null check (scheduled_days >= 0),
  elapsed_days integer not null check (elapsed_days >= 0),
  previous_due_at timestamptz not null,
  next_due_at timestamptz not null,
  idempotency_key uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create table public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid references public.courses(id) on delete set null,
  session_type text not null default 'review' check (session_type in ('new', 'review', 'mixed')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  planned_minutes integer not null check (planned_minutes between 1 and 720),
  actual_minutes integer check (actual_minutes is null or actual_minutes >= 0),
  cards_reviewed integer not null default 0 check (cards_reviewed >= 0),
  cards_correct integer not null default 0 check (cards_correct >= 0),
  cards_forgotten integer not null default 0 check (cards_forgotten >= 0),
  created_at timestamptz not null default now(),
  constraint session_time_order check (ended_at is null or ended_at >= started_at),
  constraint session_counts_valid check (cards_correct + cards_forgotten <= cards_reviewed)
);

create table public.processing_jobs (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  job_type text not null check (job_type in (
    'extract_text', 'chunk_document', 'extract_knowledge', 'deduplicate',
    'build_knowledge_map', 'generate_learning_objects', 'validate_learning_objects'
  )),
  status public.pipeline_status not null default 'pending',
  current_step text not null default '',
  progress smallint not null default 0 check (progress between 0 and 100),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint job_time_order check (completed_at is null or started_at is null or completed_at >= started_at)
);

create index courses_user_status_idx on public.courses(user_id, status);
create index courses_user_exam_date_idx on public.courses(user_id, exam_date) where exam_date is not null;
create index documents_course_idx on public.documents(course_id);
create index documents_extraction_status_idx on public.documents(extraction_status);
create index document_chunks_document_pages_idx on public.document_chunks(document_id, page_start, page_end);
create index knowledge_items_course_status_idx on public.knowledge_items(course_id, status);
create index knowledge_items_source_idx on public.knowledge_items(source_document_id, source_page_start);
create index knowledge_items_parent_idx on public.knowledge_items(parent_id) where parent_id is not null;
create index knowledge_item_prerequisites_reverse_idx on public.knowledge_item_prerequisites(prerequisite_id);
create index knowledge_item_relations_reverse_idx on public.knowledge_item_relations(related_item_id);
create index knowledge_item_sources_chunk_idx on public.knowledge_item_sources(document_chunk_id);
create index learning_objects_knowledge_status_idx on public.learning_objects(knowledge_item_id, status);
create index learning_objects_source_idx on public.learning_objects(source_document_id, source_page_start);
create index review_states_due_idx on public.review_states(user_id, due_at);
create index review_logs_user_reviewed_idx on public.review_logs(user_id, reviewed_at desc);
create index review_logs_object_idx on public.review_logs(learning_object_id, reviewed_at desc);
create index study_sessions_user_started_idx on public.study_sessions(user_id, started_at desc);
create index processing_jobs_document_status_idx on public.processing_jobs(document_id, status, created_at);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();
create trigger courses_set_updated_at before update on public.courses
for each row execute function public.set_updated_at();
create trigger documents_set_updated_at before update on public.documents
for each row execute function public.set_updated_at();
create trigger knowledge_items_set_updated_at before update on public.knowledge_items
for each row execute function public.set_updated_at();
create trigger learning_objects_set_updated_at before update on public.learning_objects
for each row execute function public.set_updated_at();
create trigger review_states_set_updated_at before update on public.review_states
for each row execute function public.set_updated_at();
create trigger processing_jobs_set_updated_at before update on public.processing_jobs
for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, display_name, timezone)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 80),
    'Asia/Tokyo'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Fixed-search-path ownership helpers avoid recursive RLS joins in child policies.
create or replace function public.owns_course(target_course_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.courses
    where id = target_course_id and user_id = (select auth.uid())
  );
$$;

create or replace function public.owns_document(target_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.documents d
    join public.courses c on c.id = d.course_id
    where d.id = target_document_id and c.user_id = (select auth.uid())
  );
$$;

create or replace function public.owns_knowledge_item(target_knowledge_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.knowledge_items ki
    join public.courses c on c.id = ki.course_id
    where ki.id = target_knowledge_item_id and c.user_id = (select auth.uid())
  );
$$;

create or replace function public.owns_learning_object(target_learning_object_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.learning_objects lo
    join public.knowledge_items ki on ki.id = lo.knowledge_item_id
    join public.courses c on c.id = ki.course_id
    where lo.id = target_learning_object_id and c.user_id = (select auth.uid())
  );
$$;

revoke all on function public.owns_course(uuid) from public;
revoke all on function public.owns_document(uuid) from public;
revoke all on function public.owns_knowledge_item(uuid) from public;
revoke all on function public.owns_learning_object(uuid) from public;
grant execute on function public.owns_course(uuid) to authenticated;
grant execute on function public.owns_document(uuid) to authenticated;
grant execute on function public.owns_knowledge_item(uuid) to authenticated;
grant execute on function public.owns_learning_object(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.courses enable row level security;
alter table public.documents enable row level security;
alter table public.document_chunks enable row level security;
alter table public.knowledge_items enable row level security;
alter table public.knowledge_item_prerequisites enable row level security;
alter table public.knowledge_item_relations enable row level security;
alter table public.knowledge_item_sources enable row level security;
alter table public.learning_objects enable row level security;
alter table public.review_states enable row level security;
alter table public.review_logs enable row level security;
alter table public.study_sessions enable row level security;
alter table public.processing_jobs enable row level security;

create policy profiles_select_own on public.profiles for select to authenticated
using (id = (select auth.uid()));
create policy profiles_insert_own on public.profiles for insert to authenticated
with check (id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy profiles_delete_own on public.profiles for delete to authenticated
using (id = (select auth.uid()));

create policy courses_select_own on public.courses for select to authenticated
using (user_id = (select auth.uid()));
create policy courses_insert_own on public.courses for insert to authenticated
with check (user_id = (select auth.uid()));
create policy courses_update_own on public.courses for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy courses_delete_own on public.courses for delete to authenticated
using (user_id = (select auth.uid()));

create policy documents_select_own on public.documents for select to authenticated
using (public.owns_course(course_id));
create policy documents_insert_own on public.documents for insert to authenticated
with check (public.owns_course(course_id));
create policy documents_update_own on public.documents for update to authenticated
using (public.owns_course(course_id)) with check (public.owns_course(course_id));
create policy documents_delete_own on public.documents for delete to authenticated
using (public.owns_course(course_id));

create policy document_chunks_select_own on public.document_chunks for select to authenticated
using (public.owns_document(document_id));
create policy document_chunks_insert_own on public.document_chunks for insert to authenticated
with check (public.owns_document(document_id));
create policy document_chunks_update_own on public.document_chunks for update to authenticated
using (public.owns_document(document_id)) with check (public.owns_document(document_id));
create policy document_chunks_delete_own on public.document_chunks for delete to authenticated
using (public.owns_document(document_id));

create policy knowledge_items_select_own on public.knowledge_items for select to authenticated
using (public.owns_course(course_id));
create policy knowledge_items_insert_own on public.knowledge_items for insert to authenticated
with check (public.owns_course(course_id) and public.owns_document(source_document_id));
create policy knowledge_items_update_own on public.knowledge_items for update to authenticated
using (public.owns_course(course_id))
with check (public.owns_course(course_id) and public.owns_document(source_document_id));
create policy knowledge_items_delete_own on public.knowledge_items for delete to authenticated
using (public.owns_course(course_id));

create policy knowledge_item_prerequisites_select_own on public.knowledge_item_prerequisites for select to authenticated
using (public.owns_knowledge_item(knowledge_item_id));
create policy knowledge_item_prerequisites_insert_own on public.knowledge_item_prerequisites for insert to authenticated
with check (public.owns_knowledge_item(knowledge_item_id) and public.owns_knowledge_item(prerequisite_id));
create policy knowledge_item_prerequisites_delete_own on public.knowledge_item_prerequisites for delete to authenticated
using (public.owns_knowledge_item(knowledge_item_id) and public.owns_knowledge_item(prerequisite_id));

create policy knowledge_item_relations_select_own on public.knowledge_item_relations for select to authenticated
using (public.owns_knowledge_item(knowledge_item_id));
create policy knowledge_item_relations_insert_own on public.knowledge_item_relations for insert to authenticated
with check (public.owns_knowledge_item(knowledge_item_id) and public.owns_knowledge_item(related_item_id));
create policy knowledge_item_relations_delete_own on public.knowledge_item_relations for delete to authenticated
using (public.owns_knowledge_item(knowledge_item_id) and public.owns_knowledge_item(related_item_id));

create policy knowledge_item_sources_select_own on public.knowledge_item_sources for select to authenticated
using (public.owns_knowledge_item(knowledge_item_id));
create policy knowledge_item_sources_insert_own on public.knowledge_item_sources for insert to authenticated
with check (
  public.owns_knowledge_item(knowledge_item_id)
  and exists (
    select 1 from public.document_chunks dc
    where dc.id = document_chunk_id and public.owns_document(dc.document_id)
  )
);
create policy knowledge_item_sources_delete_own on public.knowledge_item_sources for delete to authenticated
using (public.owns_knowledge_item(knowledge_item_id));

create policy learning_objects_select_own on public.learning_objects for select to authenticated
using (public.owns_knowledge_item(knowledge_item_id));
create policy learning_objects_insert_own on public.learning_objects for insert to authenticated
with check (public.owns_knowledge_item(knowledge_item_id) and public.owns_document(source_document_id));
create policy learning_objects_update_own on public.learning_objects for update to authenticated
using (public.owns_knowledge_item(knowledge_item_id))
with check (public.owns_knowledge_item(knowledge_item_id) and public.owns_document(source_document_id));
create policy learning_objects_delete_own on public.learning_objects for delete to authenticated
using (public.owns_knowledge_item(knowledge_item_id));

create policy review_states_select_own on public.review_states for select to authenticated
using (user_id = (select auth.uid()) and public.owns_learning_object(learning_object_id));
create policy review_states_insert_own on public.review_states for insert to authenticated
with check (user_id = (select auth.uid()) and public.owns_learning_object(learning_object_id));
create policy review_states_update_own on public.review_states for update to authenticated
using (user_id = (select auth.uid()) and public.owns_learning_object(learning_object_id))
with check (user_id = (select auth.uid()) and public.owns_learning_object(learning_object_id));
create policy review_states_delete_own on public.review_states for delete to authenticated
using (user_id = (select auth.uid()) and public.owns_learning_object(learning_object_id));

create policy review_logs_select_own on public.review_logs for select to authenticated
using (user_id = (select auth.uid()) and public.owns_learning_object(learning_object_id));
create policy review_logs_insert_own on public.review_logs for insert to authenticated
with check (user_id = (select auth.uid()) and public.owns_learning_object(learning_object_id));
-- Review logs are append-only: no update or delete policy is granted to authenticated users.

create policy study_sessions_select_own on public.study_sessions for select to authenticated
using (user_id = (select auth.uid()));
create policy study_sessions_insert_own on public.study_sessions for insert to authenticated
with check (
  user_id = (select auth.uid())
  and (course_id is null or public.owns_course(course_id))
);
create policy study_sessions_update_own on public.study_sessions for update to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and (course_id is null or public.owns_course(course_id))
);
create policy study_sessions_delete_own on public.study_sessions for delete to authenticated
using (user_id = (select auth.uid()));

create policy processing_jobs_select_own on public.processing_jobs for select to authenticated
using (public.owns_document(document_id));
create policy processing_jobs_insert_own on public.processing_jobs for insert to authenticated
with check (public.owns_document(document_id));
create policy processing_jobs_update_own on public.processing_jobs for update to authenticated
using (public.owns_document(document_id)) with check (public.owns_document(document_id));
create policy processing_jobs_delete_own on public.processing_jobs for delete to authenticated
using (public.owns_document(document_id));

revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- Private Supabase Storage bucket. Objects are isolated by the first path segment.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('source-pdfs', 'source-pdfs', false, 26214400, array['application/pdf'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy source_pdfs_select_own on storage.objects for select to authenticated
using (
  bucket_id = 'source-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy source_pdfs_insert_own on storage.objects for insert to authenticated
with check (
  bucket_id = 'source-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and lower(storage.extension(name)) = 'pdf'
);
create policy source_pdfs_update_own on storage.objects for update to authenticated
using (
  bucket_id = 'source-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'source-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and lower(storage.extension(name)) = 'pdf'
);
create policy source_pdfs_delete_own on storage.objects for delete to authenticated
using (
  bucket_id = 'source-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
