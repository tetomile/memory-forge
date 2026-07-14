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

## Phase 3 Knowledge flow

1. Completed page chunks are split into bounded segments and approximately 12,000-character batches without changing their physical page or chunk IDs.
2. One authenticated API request processes one batch through the replaceable `LearningContentProvider`.
3. OpenAI Structured Outputs are treated as `unknown`, parsed by Zod, then grounded against the actual batch chunks, page range, and exact excerpt.
4. Items, source joins, hierarchy, prerequisite/related joins, and batch status are persisted through the caller's RLS-protected Supabase client.
5. Completed batches are checkpoints. Retries only run pending/failed batches, and protected user-confirmed or user-edited batches are never replaced.
6. A separate detector records duplicate/contradiction candidates and marks unconfirmed items for review without selecting a winner.

No embedding/vector store is introduced in Phase 3. Detection uses normalized text, character n-gram similarity, evidence similarity, numbers, and polarity signals behind an exchangeable detector interface.

## Phase 4 Learning Object flow

1. Approved Knowledge Itemを根拠document、page、excerpt、chunk IDとともに交換可能な`LearningContentProvider`へ渡す。
2. Atomic Q&A/Cloze候補をZod、provenance、品質規則で検証し、generation item/checkpointとして保存する。
3. ユーザー編集済みまたは確認済みLearning ObjectをAI再生成で上書きせず、再生成は別candidateとして保存する。
4. Learning Objectとsource PDFのリンクは、認証済みRoute Handlerが短命signed URLを返す時だけ発行する。

## Phase 5 study flow

1. 認証済みユーザーがRLS下で自身の`approved` Learning Objectとreview stateだけを取得する。
2. queue scorerはFSRS dueを選択の基礎とし、期限超過、重要度、lapse、回答時間、利用可能時間を順序と件数にのみ使う。
3. 回答はサーバーで正規化・判定し、ユーザーがAgain/Hard/Good/Easyを選ぶ。判定はratingを強制しない。
4. `record_study_review` RPCがreview state、append-only log、session item、session集計を1 transactionで更新し、idempotency keyの再送を安全に処理する。
5. Dashboardとreview UIはRoute Handlerから実データを取得する。P6-01のcourse profileとP6-02のgrounding qualityは導入済みであり、通常キューは`approved && grounded`のみを対象にする。
6. P6-03のquality feedbackは問題詳細、確認一覧、回答表示後からcaller-scoped APIへ送る。mutation RPCが所有権を確認し、Learning Object由来の分析metadataだけを保存する。feedbackはGrounding、FSRS、AI本文を自動変更しない。
7. P6-04 daily prescriptionはcaller-scoped APIでprofile、review state/history、`approved && grounded` Learning Objectを読み、overdue→当日due→残余newを秒budget内で選ぶ。snapshotをowner-only RPCで保存し、処方限定sessionを既存の`create_study_session`で開始する。
8. FSRS state/log/dueは`record_study_review`だけが更新する。そのRPCでsession itemが完了した時に、処方itemと親処方の完了をtriggerで同期する。P6-04はfuture FSRSを変更せず、7日forecastのnew分は近似であることをUIに明示する。
9. P6-05 actionable dashboard is implemented. P6-06 records bounded first-party observations through `lib/product-events` and `/api/product-events`; it never becomes a second source of truth or a client-side Supabase write path.
# P6-05 dashboard aggregation

`SupabaseActionableDashboardRepository` is a server-only read model behind `/api/study/dashboard`. It authenticates before construction and makes compact owner-scoped reads for active courses, course profiles, Knowledge Items, Learning Object status/grounding/importance, review states, at most 500 recent logs, feedback counts, at most 12 sessions, and cached prescription indexes. The selected course alone loads the complete immutable P6-04 snapshot. The response is Zod-validated before reaching the client.

The browser has a single dashboard fetch and invokes existing prescription/session endpoints for mutations. It does not receive service keys, user IDs as authorization parameters, raw PDF/source text, prompts, answers, or learner answers. Chapter study only filters the existing approved-grounded candidate set before the established FSRS queue and session RPC; it is not a second scheduler.

## P6-06 product-event boundary

Route Handlers and server persistence modules call the typed best-effort tracking helper only after a core action succeeds. Browser interactions use the same-origin Product Event Route Handler. The helper validates Zod input, invokes the owner-checking RPC, and turns tracking failures into content-free internal diagnostics; upload, generation, approval, prescription, review/FSRS, and feedback outcomes are never rolled back. `product_events` is a first-party observation store, while review logs/states, sessions, prescriptions, feedback, and grounding remain domain sources of truth. Activation Status and retention/WVRR are caller-scoped RPC-backed read APIs for P6-07 reuse; the service-only aggregate is not exposed to Client Components.

## P6-07 onboarding boundary

`features/onboarding/progress.ts` is the only next-step derivation. `/api/onboarding` combines caller-scoped Activation RPC output with minimal document metadata and UX state; Dashboard consumes this API rather than calculating progress itself. `/api/onboarding/sample-course` verifies a fixed demo-PDF hash and creates ordinary owner-scoped records. It does not call an LLM, parse the demo live, or replace the real user-PDF pipeline.

## P6-P1-01 medical taxonomy boundary

Medical taxonomy is an additive domain module under `features/medical-taxonomy`. Definitions/version and pure backfill/filter/prescription rules are independent from UI and Supabase persistence. The authenticated API uses caller-scoped reads and fixed-search-path owner RPCs; the browser never supplies a user ID. Knowledge, problem detail, dashboard, Sample Course, and Daily Prescription consume this layer without changing provenance, grounding, review state, or FSRS scheduling.

## P6-P1-02 Question Router boundary

`features/question-router` contains only versioned schemas and deterministic routing/duplicate rules. `lib/supabase/question-router-server.ts` loads caller-owned source/profile/taxonomy/object/review metadata and persists a route decision; Route Handlers authenticate and recheck ownership before preview and generation. The browser chooses only a one-run Atomic/Cloze override. Generation remains in the existing learning pipeline/provider and Grounding RPC, while Product Events remain best-effort observations.

## P6-P1-03 Cause/Effect boundary

`features/cause-effect` owns the versioned direction/provenance schemas and pure causal-evidence rules. Router v2 may recommend Cause/Effect only after explicit single-relation evidence; otherwise it returns Atomic fallback with a typed reason. The existing provider interface receives a type/direction but remains replaceable. The learning pipeline performs Zod and deterministic source validation, then the existing repository writes an unapproved candidate. A new migration extends the same RLS-protected table and augments Grounding after the existing RPC; no client-supplied user ID, direct quality write, second scheduler, or new Product Event name is introduced. Study renders the relationship only after answer reveal and continues through the existing review RPC/FSRS adapter.

## P6-P1-04 Compare/Contrast boundary

`features/compare-contrast` owns the versioned mode/axis/point schema and pure source-evidence rules. Router v3 requires explicit paired subjects, shared axes, and a supported difference; taxonomy alone and generic automatic routing cannot select it. The replaceable provider receives only a forced type/mode plus the existing grounded source payload. Pipeline validation and the existing owner repository persist a separate unapproved candidate. Detail editing, Grounding invalidation/revalidation, vertical answer reveal, Feedback, Study, FSRS, Prescription, Dashboard, and metrics reuse established interfaces; no second scheduler, shared table, client user ID, service role, or new event name is introduced.
