# Architecture

## Runtime boundaries

- Next.js App Router/Vinext provides the UI and Route Handlers.
- Supabase Auth is the identity provider. Authorization is always rechecked by PostgreSQL RLS and Storage policies.
- Supabase PostgreSQL is the system of record; `source-pdfs` is a private Storage bucket.
- Browser code uses only the publishable key. The service-role key is neither required nor bundled into the client.

## Phase 2 PDF flow

1. The browser validates each selected file and creates one course.
2. Each PDF is uploaded to `{user_id}/{course_id}/{document_id}/{safe_filename}` in the private bucket.
3. `register_pdf_document` atomically inserts the `documents` row and its `extract_text` job.
4. An authenticated Route Handler downloads the same user's object, repeats MIME/extension/size/header validation, and parses the PDF with the `PdfTextExtractor` adapter.
5. Every physical page becomes one `document_chunks` row with identical `page_start` and `page_end`. Blank pages are deliberately retained.
6. Text density classifies scan/image-heavy documents as `needs_review`; Phase 2 does not run OCR.
7. Job progress is persisted in `processing_jobs` and polled by the upload and materials screens.

The processing API uses the caller's authenticated Supabase client. It does not bypass RLS with a service role. PDF bytes and extracted text are never written to application logs and are never interpreted as system instructions.

## Failure and retry model

`processing_jobs.current_step` records the last attempted stage. A retry increments `attempt_count` and resumes safely. If page chunks were already persisted and only finalization failed, the pipeline verifies the saved page count and completes without parsing the PDF again. Earlier failures restart extraction and replace that document's chunks transactionally at the repository boundary.

Deletion removes the Storage object first, then deletes the owned `documents` row. Foreign keys cascade to chunks and processing jobs. A partial delete is reported explicitly instead of being shown as successful.

## Testability

The parser, repository, and object storage are interfaces. Integration tests use a real generated PDF and the real `unpdf` parser with in-memory adapters, so upload-to-page-persistence, OCR classification, and retry are testable without Supabase credentials. A configured Supabase project is still required for two-user RLS/Storage integration validation.
