# Phase 5 verification record

## Scope and date

- Verification date: 2026-07-13 (Asia/Tokyo)
- Repository baseline: `c78f237 feat: add FSRS study sessions`
- Documentation baseline: `1bbbdf0 docs: add product roadmap v2 and phase 6 specification`
- Node.js used for local checks: `v24.14.0`
- Supabase CLI: `2.109.1` (project-local devDependency)
- Docker Desktop: `29.6.1` (client and daemon)
- Local Supabase configuration (`supabase/config.toml`): created with `npx supabase init`; no secrets are stored in the file
- Local Supabase credentials (`.env.local`, `.env`, and relevant process variables): absent; disposable Auth users were created only in the local stack

No secrets, passwords, tokens, or PDF contents are recorded in this document.

## Migrations in the fresh-reset manifest

The static manifest test verifies this ordered set:

1. `20260710150000_initial_schema.sql`
2. `20260711120000_phase2_pdf_pipeline.sql`
3. `20260711160000_phase3_knowledge_pipeline.sql`
4. `20260712120000_phase4_learning_objects.sql`
5. `20260712150000_phase5_fsrs_review.sql`

`npx supabase db reset` was run repeatedly against Docker Desktop. Each fresh reset applied all five migrations in this order without an error. The local configuration initialization did not modify any existing migration.

## Commands and local results

Executed with Node.js 24.14.0:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

Results:

- typecheck: passed
- lint: passed
- test: passed — 26 files, 91 tests
- build: passed

The local Supabase commands executed were:

```bash
npx supabase init
npx supabase start
npx supabase db reset
```

`realtime` and `vector` repeatedly failed their local Docker health checks. They are not required for the Phase 5 database, Auth, Storage, PDF, or FSRS verification; the DB, Auth, REST, Gateway, Storage, Studio, and supporting services were healthy for the checks below.

## Static migration, RLS, RPC, and Storage verification

The following static/in-memory checks passed locally:

- Migration order and Phase 5 schema/RLS manifest.
- Private `source-pdfs` bucket configuration and owner-prefixed Storage policies.
- Ownership checks in `create_study_session`, `record_study_review`, and `finish_study_session`.
- Security-invoker/RLS boundaries for PDF, Knowledge Item, and Learning Object job RPCs.
- Approved-only Learning Object selection in both the application repository and study-session RPC.
- In-memory cross-user rejection for study-session creation and review submission.
- PDF upload/extraction/OCR, Knowledge Item, Learning Object, and review-session integration suites.

RPC inventory reviewed:

- `register_pdf_document`
- `start_pdf_processing_job`
- `register_knowledge_job`
- `start_knowledge_job`
- `register_learning_object_job`
- `create_study_session`
- `record_study_review`
- `finish_study_session`

The source-PDF signed URL path is an authenticated Route Handler, not a database RPC. It first selects the Learning Object through RLS and then calls Storage `createSignedUrl` through the same caller-scoped client. A live cross-user signed-URL attempt remains unverified.

Direct mutation of `review_states`, `review_logs`, and `study_sessions` is intentionally not the positive-path test: Phase 5 removes those direct write policies. A learner updates state/log/session only through the authenticated review/session RPCs.

## Two-user RLS, RPC, and Storage result

Completed against two disposable local Supabase Auth users. Passwords, access tokens, local keys, and user identifiers were not recorded.

- Each user created a profile, course, private PDF object, document, page chunk, Knowledge Item, Learning Objects, processing job, review state, review log, and study sessions.
- Each user could read and update its own course and Learning Object, read its own document, review state, review log, and study sessions, and create a signed URL for its own PDF.
- Both A→B and B→A were tested for select, update, and delete across courses, documents, document chunks, Knowledge Items, Learning Objects, review states, review logs, study sessions, and processing jobs. All cross-user operations returned no mutable rows and the owner's data remained unchanged.
- Both directions were rejected for private Storage upload to the other user's prefix and for signed URL issuance for the other user's PDF.
- Both directions were rejected by `create_study_session`, `record_study_review`, `finish_study_session`, `start_pdf_processing_job`, `register_knowledge_job`, and `register_learning_object_job` when passed hostile foreign identifiers.

The verification used ordinary authenticated user clients only; no service-role key was provided to a client.

## Representative PDF result

| PDF | Result | Evidence |
|---|---|---|
| PDF | Result | Evidence |
|---|---|---|
| A: multi-page embedded text | Passed | A two-page PDF with headings/body was uploaded to private Storage, registered through `register_pdf_document`, extracted using `UnpdfTextExtractor`, and persisted as exactly two page-preserving chunks (pages 1 and 2). It then ran through the production Knowledge, Learning Object, approval, study-session, review-log, review-state, and FSRS paths. |
| B: lists/tables with cross-page content | Passed | A two-page PDF with lists and a cross-page table was uploaded, extracted, stored as pages 1 and 2, and then deleted. The deletion removed the document, cascading chunks, processing job, and private Storage object. |
| C: image-only scan-like PDF | Passed | An image-only PDF was uploaded and processed. It was marked `needs_review` with `ocr_status = required`; no text chunks were persisted and the job stored an OCR-required message. OCR itself was not invoked. |

For the PDF A Knowledge and Learning Object E2E, a clearly labelled deterministic fake `LearningContentProvider` was used because no external LLM credential was configured. The actual production pipelines, Zod validation, provenance checks, Supabase repositories, approval transitions, and FSRS repository were executed. This verifies the interface and persistence path, not an external provider's model quality.

## FSRS rating result

The Unit and in-memory Integration Tests verify `Again`, `Hard`, `Good`, and `Easy` from an existing review state. A real local-Supabase RPC verification additionally exercised all four ratings from independently bootstrapped review cards:

- a future `dueAt` replaces the previous due date
- stability and difficulty remain valid FSRS values
- `reps` and `reviewCount` increment
- `Again` increments lapses; other ratings preserve the lapse count
- previous/next due values, response time, rating, and state transition are represented in the review-log path
- user A's operations did not affect user B's data, and vice versa

The tests and live verification use `ts-fsrs` 5.4.1 with fuzzing disabled; no fixed interval or SM-2 substitute is used. In the real RPC run, `Again` incremented lapses from a review state; `Hard`, `Good`, and `Easy` retained the lapse count. Each rating saved a review log with prior/next due dates and a response time, updated `review_states`, and incremented `review_count`.

## Replay procedure

The [official Supabase local-development guide](https://supabase.com/docs/guides/local-development/cli/getting-started) requires a Docker-compatible container runtime. From this repository with Docker Desktop running and Node.js 24.14.0:

```bash
npx supabase start
npx supabase db reset
npx supabase status
npx supabase db reset
```

`supabase init` has already created `supabase/config.toml`. `supabase db reset` reapplies the ordered migrations and is the required repeatability check. Keep the local service bound to localhost and never copy the CLI's displayed local secret into source control.

Use only disposable local Auth users. Keep `.env.local` untracked and record only pass/fail outcomes in this document.

## Known issues and final judgement

- `realtime` and `vector` remain unhealthy in this Docker Desktop environment. They were not used by P6-00; vector search is intentionally out of scope and realtime is not a dependency of the verified flows.
- The representative-PDF Knowledge/ Learning Object path used a deterministic fake provider. External LLM credential, provider reliability, and model-quality behavior remain unverified.
- No Phase 6 product feature was implemented during this verification work.
- The Vinext build emits an informational route-classification notice; the build itself succeeds.

The final typecheck, lint, test, build, diff-check, and Git status gates succeeded. **P6-00 is complete.** P6-01 may begin after the verification changes are committed.
