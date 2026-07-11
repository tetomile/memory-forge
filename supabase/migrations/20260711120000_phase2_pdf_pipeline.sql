-- Phase 2: page-preserving PDF extraction, resumable jobs, transactional
-- document/job registration, stronger Storage paths, and cascade deletion.

alter table public.documents
  add column text_character_count integer not null default 0
    check (text_character_count >= 0),
  add column text_page_count integer not null default 0
    check (text_page_count >= 0);

-- Empty pages are real pages. They must be persisted so page numbering is never
-- compressed or shifted when a PDF contains cover/image-only/blank pages.
alter table public.document_chunks
  drop constraint if exists document_chunks_raw_content_check,
  drop constraint if exists document_chunks_normalized_content_check;

alter table public.document_chunks
  add constraint document_chunks_page_range_unique
  unique (document_id, page_start, page_end);

update public.processing_jobs
set current_step = 'queued'
where current_step = '';

alter table public.processing_jobs
  alter column current_step set default 'queued',
  add constraint processing_jobs_current_step_check check (
    current_step in (
      'queued', 'validating_file', 'extracting_pages', 'checking_ocr',
      'persisting_chunks', 'finalizing_document'
    )
  );

create unique index processing_jobs_one_extract_text_idx
  on public.processing_jobs(document_id)
  where job_type = 'extract_text';

alter table public.knowledge_items
  drop constraint knowledge_items_source_document_id_fkey,
  add constraint knowledge_items_source_document_id_fkey
    foreign key (source_document_id)
    references public.documents(id)
    on delete cascade;

alter table public.learning_objects
  drop constraint learning_objects_source_document_id_fkey,
  add constraint learning_objects_source_document_id_fkey
    foreign key (source_document_id)
    references public.documents(id)
    on delete cascade;

drop policy documents_insert_own on public.documents;
drop policy documents_update_own on public.documents;

create policy documents_insert_own on public.documents for insert to authenticated
with check (
  public.owns_course(course_id)
  and storage_path like (select auth.uid())::text || '/%'
);

create policy documents_update_own on public.documents for update to authenticated
using (public.owns_course(course_id))
with check (
  public.owns_course(course_id)
  and storage_path like (select auth.uid())::text || '/%'
);

create or replace function public.register_pdf_document(
  p_document_id uuid,
  p_course_id uuid,
  p_filename text,
  p_storage_path text,
  p_mime_type text,
  p_file_size bigint
)
returns table(document_id uuid, job_id uuid)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_expected_prefix text;
  v_job_id uuid := gen_random_uuid();
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  v_expected_prefix := v_user_id::text || '/' || p_course_id::text || '/' || p_document_id::text || '/';
  if left(p_storage_path, char_length(v_expected_prefix)) <> v_expected_prefix then
    raise exception 'Invalid storage path';
  end if;
  if p_mime_type <> 'application/pdf' or lower(p_filename) not like '%.pdf' then
    raise exception 'Only PDF files are accepted';
  end if;
  if p_file_size < 1 or p_file_size > 26214400 then
    raise exception 'Invalid PDF file size';
  end if;

  insert into public.documents (
    id, course_id, filename, storage_path, mime_type, file_size,
    extraction_status, ocr_status
  ) values (
    p_document_id, p_course_id, p_filename, p_storage_path, p_mime_type,
    p_file_size, 'pending', 'pending'
  );

  insert into public.processing_jobs (
    id, document_id, job_type, status, current_step, progress, attempt_count
  ) values (
    v_job_id, p_document_id, 'extract_text', 'pending', 'queued', 0, 0
  );

  return query select p_document_id, v_job_id;
end;
$$;

create or replace function public.start_pdf_processing_job(
  p_job_id uuid,
  p_step text
)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  if p_step not in (
    'queued', 'validating_file', 'extracting_pages', 'checking_ocr',
    'persisting_chunks', 'finalizing_document'
  ) then
    raise exception 'Invalid processing step';
  end if;

  update public.processing_jobs
  set
    status = 'processing',
    current_step = p_step,
    progress = 5,
    attempt_count = attempt_count + 1,
    error_message = null,
    started_at = now(),
    completed_at = null,
    updated_at = now()
  where id = p_job_id;

  if not found then
    raise exception 'Processing job not found';
  end if;
end;
$$;

revoke all on function public.register_pdf_document(uuid, uuid, text, text, text, bigint) from public;
revoke all on function public.register_pdf_document(uuid, uuid, text, text, text, bigint) from anon;
grant execute on function public.register_pdf_document(uuid, uuid, text, text, text, bigint) to authenticated;

revoke all on function public.start_pdf_processing_job(uuid, text) from public;
revoke all on function public.start_pdf_processing_job(uuid, text) from anon;
grant execute on function public.start_pdf_processing_job(uuid, text) to authenticated;

create or replace function public.owns_pdf_object_path(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_folders text[] := storage.foldername(object_name);
  v_course_id uuid;
  v_document_id uuid;
begin
  if array_length(v_folders, 1) <> 3 then
    return false;
  end if;
  if v_folders[1] <> auth.uid()::text then
    return false;
  end if;
  v_course_id := v_folders[2]::uuid;
  v_document_id := v_folders[3]::uuid;
  if v_document_id is null then
    return false;
  end if;
  return public.owns_course(v_course_id);
exception
  when invalid_text_representation then return false;
end;
$$;

revoke all on function public.owns_pdf_object_path(text) from public;
revoke all on function public.owns_pdf_object_path(text) from anon;
grant execute on function public.owns_pdf_object_path(text) to authenticated;

drop policy source_pdfs_select_own on storage.objects;
drop policy source_pdfs_insert_own on storage.objects;
drop policy source_pdfs_update_own on storage.objects;
drop policy source_pdfs_delete_own on storage.objects;

create policy source_pdfs_select_own on storage.objects for select to authenticated
using (
  bucket_id = 'source-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and owner_id = (select auth.uid())::text
);

create policy source_pdfs_insert_own on storage.objects for insert to authenticated
with check (
  bucket_id = 'source-pdfs'
  and public.owns_pdf_object_path(name)
  and lower(storage.extension(name)) = 'pdf'
);

create policy source_pdfs_update_own on storage.objects for update to authenticated
using (
  bucket_id = 'source-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and owner_id = (select auth.uid())::text
)
with check (
  bucket_id = 'source-pdfs'
  and public.owns_pdf_object_path(name)
  and lower(storage.extension(name)) = 'pdf'
);

create policy source_pdfs_delete_own on storage.objects for delete to authenticated
using (
  bucket_id = 'source-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and owner_id = (select auth.uid())::text
);

update storage.buckets
set
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = array['application/pdf']
where id = 'source-pdfs';
