# Acceptance criteria

## Phase 0 — complete

- [x] 空のGit repository、runtime、既存機能、初期検証状態を調査した。
- [x] PRD、architecture、data model、AI、FSRS、security、受入条件、計画、decisionを保存した。
- [x] MVP全体と今回のPhase 0/1を分離した。

## Phase 1 — complete when checks pass

- [x] Next.js互換App Router、React、strict TypeScript、Tailwind UI基盤。
- [x] Supabase browser/server/session client、email/password登録・ログイン・callback。
- [x] 初期Postgres migration、RLS、private Storage bucket/policies。
- [x] 型安全な環境変数と`.env.example`。未設定でもセットアップ表示ができる。
- [x] landing、auth、dashboard、PDF upload skeleton、mobile navigation、loading/empty/setup状態。
- [x] Zod、PDF file validation、Vitestの基本unit test。
- [ ] 実Supabase projectでsignup/login/RLSをintegration検証（credentials未提供のため環境依存）。
- [x] `typecheck`, `lint`, `test`, `build`がすべて成功（最終依存更新後に再実測する）。

## MVP — not complete

MVPはPDFの保存・ページ抽出・根拠付き問題生成・ユーザー編集保護・FSRS更新・今日の復習・履歴・分析・cross-user RLS test・主要E2Eの全項目が成功した時だけ完成とする。Phase 0/1の完了をMVP完成と呼ばない。

## Phase 2 — PDF processing

- [x] 複数PDFをクライアントとサーバーで検証する。
- [x] private Storageへユーザー/course/document別pathで保存する。
- [x] documentsとextract_text processing jobを1 DB transactionで登録する。
- [x] テキスト埋め込みPDFをページ配列として抽出する。
- [x] 空ページを含め、実ページ番号をdocument_chunksへ保存する。
- [x] OCR必要PDFを検出し、通常chunkを公開せず`needs_review`にする。
- [x] progress、error、retry、Storage/関連データ削除をUI/APIへ接続する。
- [x] 実PDFとインメモリSupabase代替でupload→抽出完了をintegration testする。
- [ ] 実Supabase projectで2ユーザーのStorage/RLS integration testを行う（資格情報未提供）。

## Phase 3 — grounded Knowledge Items

- [x] document_chunksを物理ページ・chunk IDを保持した小batchへ分割する。
- [x] LLM Structured OutputsをZodで検証し、自由文章を直接保存しない。
- [x] source document、実page range、実excerpt、source chunk IDsを保存前に照合する。
- [x] 章・見出し・テーマ・概念とparentId、前提・関連joinを保存できる。
- [x] confidence、importance、estimated difficulty、categoryを保存する。
- [x] 低confidence、重複候補、矛盾候補を自動確定せず`needs_review`にする。
- [x] batch段階保存、失敗範囲retry、ユーザー確認・編集保護を実装する。
- [x] 一覧、章・テーマfilter、根拠表示、確認、非公開、論理削除を接続する。
- [x] fake ProviderとインメモリRepositoryで失敗batchだけのretryをintegration testする。
- [ ] 実OpenAI APIで生成品質・refusal・rate limitを検証する（API key未提供）。
- [ ] 実Supabase projectで2ユーザーのKnowledge Item RLS integration testを行う（資格情報未提供）。

## Phase 4 — grounded Learning Objects

- [x] 根拠付きAtomic Q&A/Clozeを交換可能Providerから構造化生成する。
- [x] Zod、実PDF provenance、品質規則で検証し、低品質候補を`needs_review`にする。
- [x] 一覧、編集履歴、承認、非公開、論理削除、再生成候補を接続する。
- [x] ユーザー編集・確認済みLearning ObjectをAI再処理で上書きしない。

## Phase 5 — FSRS review

- [x] `ts-fsrs`のAgain/Hard/Good/Easyと完全なCard stateを永続化する。
- [x] 自動回答判定とユーザー修正をratingから分離し、追記型review logへ保存する。
- [x] review state/log、study session/item、集計を冪等な1 RPC transactionで更新する。
- [x] 今日、新規、復習、教材別、5分、10分のqueueと中断・再開・結果をUI/APIへ接続する。
- [x] dashboardに今日のdue、期限超過、推定時間、7日forecastを実データで表示する。
- [x] Unit Test、インメモリIntegration Test、Migration/RLS security testが成功する。
- [x] `typecheck`, `lint`, `test`, `build`がNode 24.14.0ですべて成功する。
- [ ] 実Supabase projectで2ユーザーのreview RLS/RPC integration testを行う（資格情報未提供）。

## Phase 6 — P6-00 / P6-01 / P6-02 / P6-03 / P6-04 complete

Phase 6のP0/P1/P2は[ROADMAP_V2.md](ROADMAP_V2.md)および[PHASE6_SPEC.md](PHASE6_SPEC.md)を正とする。P6-00のlocal Supabase検証は[PHASE5_VERIFICATION.md](PHASE5_VERIFICATION.md)に記録済み。

### P6-01 — Course study profile

- [x] 教材単位のversioned profileに、learning mode、指定6種のexam type、learner level、exam date、daily minutes、goal、generation preferenceを保存する。
- [x] Zodで入力、分数の5〜720境界、ユーザーtimezone基準の試験日境界を検証する。
- [x] owner-only RLS、course owner整合trigger、authenticated table privilegeを新規Migrationで適用する。
- [x] 3ステップonboardingと後編集設定画面で、onboarding completionを追跡する。
- [x] fresh Migration resetとlocal 2-user cross-tenant read/update/delete/owner-forgery検証を実施する。
- [x] Unit Testとin-memory lifecycle Integration Testを追加する。
- [x] P6-04のdaily prescriptionがprofileの`daily_study_minutes`とexam contextを実際のqueueへ使用する。P6-01の後続統合ゲートは完了。

### P6-02 — Grounding Quality v1

- [x] source document/chunk/document対応、ページ、抜粋、答え・許容解答、answer leak、duplicate、validation、approvalを決定論的に確認し、全quality flagと優先代表statusを保存する。
- [x] Unicode NFKC・全半角・大小文字・空白・改行・句読点の正規化と、意味類似に依存しない文字n-gram照合を実装する。
- [x] 生成、根拠/回答編集、status/validation/userEdited変更、duplicate link、手動操作後に旧結果を失効・再検証できる。
- [x] `approved && grounded`だけをapplication repositoryとstudy-session RPCの通常キューへ入れる。`weak_evidence`も自動出題しない。
- [x] 一覧、詳細、回答後でPDF名・ページ・抜粋・自然な品質表示・検証日時・signed URL導線を示し、詳細から再検証できる。
- [x] quality列の直接更新を拒否し、所有者検証済みRPCだけが結果を書き込む。local Supabaseでcross-user RLS/RPC/Storage signed URL拒否を実測する。
- [x] Fresh Migration、Unit Test、Integration Test、local cross-user verification scriptを追加する。

### P6-03 — Learning Object Quality Feedback

- [x] 10 feedback type、5 source context、任意コメント、同一user/object/typeの一意制約とtoggle解除を実装する。
- [x] owner-only RLSと、`auth.uid()`・Learning Object/session/review-log所有権を確認するmutation RPCを実装する。browserは分析snapshotを直接書き込めない。
- [x] 問題詳細、確認一覧、回答表示後で、FSRS ratingと分離した展開式・1タップ品質フィードバック、送信済み表示、コメント、解除、再試行を提供する。
- [x] Grounding関連feedbackを相関分析できるようにしつつ、reportだけではgrounding status、AI本文、ユーザー編集、学習キューを自動変更しない。
- [x] Unit Test、Integration Test、Migration test、fresh local Supabase reset、実2-user cross-tenant RLS/RPC検証を追加する。

### P6-04 — Daily Learning Prescription

- [x] `approved && grounded`だけを対象に、timezone日付境界でoverdue、当日due、残余newを決定論的に選ぶ。
- [x] daily minutesを時間budget、exam date/typeを新規導入数・既存category重み・plan statusへ使用し、FSRS scheduling列を直接変更しない。
- [x] reason code、日本語表示、deferred due、overloadの穏やかな選択肢、priority topic、近似であることを明示した7日forecastを保存・表示する。
- [x] profile/review/object入力fingerprintを持つsnapshot、profile version変更時の再生成、処方限定study session、rating後の完了同期を実装する。
- [x] owner-only RLS、認可済みRPC、foreign course/object/profile-version/user-id偽装拒否、fresh local Migration、実2-user検証、Unit/Integration/Migration testを追加する。

Historical P6-04 record: at that point P6-07 was unimplemented. P6-07 is now implemented and Phase 6 P0 is complete as recorded below.
# P6-05 Actionable Dashboard acceptance record

- [x] Primary Action prioritizes an active session, an existing prescription, plan creation, approval, and PDF upload without mock data.
- [x] Active-course selection is deterministic and retains all active courses.
- [x] Plan status, reason labels, completion, capacity delta, approximate seven-day forecast, chapter learning status, quality summary, and recent sessions use actual persisted data.
- [x] Navigation performs an existing action: start/resume study, prescription recalculation, profile settings, upload, approval, chapter study/list, Knowledge Item list, quality list, session result.
- [x] Loading, empty, error, partial-error/retry, responsive layout, keyboard focus, headings, alerts, and textual status are implemented without a new UI library.
- [x] No dashboard-specific table/RPC is needed; caller-scoped API plus existing RLS/RPC boundaries are retained and local two-user verification is documented.
- [x] P6-05 unit/integration tests and the manual procedure are present.

### P6-06 — Privacy-safe Product Events

- [x] first-party `product_events` stores typed name/version/source/route, owner-checked entity IDs, deterministic idempotency, and restricted properties.
- [x] unknown/nested/free-text/URL/PII/content/credential properties are rejected by Zod and DB validation; no external analytics, cookies, or fingerprinting are used.
- [x] direct client insert/update/delete is denied; own select is RLS-scoped; the tracking RPC derives `auth.uid()` and rejects foreign entity IDs.
- [x] Product Events are best-effort observations; PDF, generation, approval, prescription, session/FSRS, and feedback core successes do not depend on event persistence.
- [x] activation milestones, one-time activation, TTFV, timezone D1/D7, and WVRR use authoritative domain records and safe review snapshots.
- [x] raw-event retention is 180 days with a service-only purge function; user deletion cascades and deleted entities use `SET NULL` references.
- [x] fresh reset, local two-user RLS/RPC/privacy/idempotency/activation verification, Unit/Integration tests, typecheck, lint, test, and build are recorded in [P6_06_PRODUCT_EVENTS_VERIFICATION.md](P6_06_PRODUCT_EVENTS_VERIFICATION.md).
- [x] P6-07 provides an accessible two-path onboarding route, one Activation-derived next action, dismiss/resume, and a Dashboard resume card below the normal Primary Action.
- [x] Own PDF uses existing upload/process/approval/FSRS paths; the prepared demo is original, private per user, page-preserving, 13-item, approved and deterministically grounded.
- [x] Fresh migration plus local two-user RLS/RPC/Storage/idempotency/Activation/TTFV verification passed; browser runner is intentionally out of scope and has a manual procedure.
- [x] Phase 6 P0 is complete.

### P6-P1-01 — Medical Knowledge Taxonomy

- [x] `medical-v1` has exactly 63 active terms across five typed dimensions, with TypeScript/SQL seed consistency.
- [x] Registry is client-read-only; owner assignment mutation is RPC-only with active-term, medicine-course, role, and primary constraints.
- [x] Safe category backfill is medical-only, idempotent, and preserves user/confirmed/rejected decisions. Generic courses may remain unclassified.
- [x] All 13 Sample Course Knowledge Items persist five confirmed `sample_template` assignments.
- [x] Knowledge list/detail/problem confirmation display Japanese labels, source/status; users can confirm/reject/add/replace/add secondary/delete and filter with same-axis OR/cross-axis AND/unclassified.
- [x] Dashboard shows classification coverage without calling it mastery. Daily Prescription changes only medical new-item tie-breaking and preserves due/FSRS/generic behavior.
- [x] Product Events contain only version/dimension/code/source/status/filter count and fail independently from domain writes.
- [x] Fresh reset, local two-user RLS/RPC/inactive-term/primary/event tests, Unit/Integration/Migration tests, and quality gates are recorded in [P6_P1_01_MEDICAL_TAXONOMY_VERIFICATION.md](P6_P1_01_MEDICAL_TAXONOMY_VERIFICATION.md).

### P6-P1-02 — Question-type Router

- [x] `question-router-v1` deterministically returns implemented type, alternatives, ordered reason codes, taxonomy/fallback/review flags, and profile snapshots.
- [x] Confirmed taxonomy outranks safe deterministic backfill; rejected and unsafe suggested assignments do not steer generation; legacy and generic fallbacks remain available.
- [x] Only Atomic Q&A and Cloze are generated. Future formats safely fall back with `unsupported_future_type`.
- [x] Duplicate control protects approved, edited, confirmed, and reviewed objects; explicit regeneration creates a separate unapproved candidate.
- [x] Route snapshot precedes generation and distinguishes generation, Grounding, and duplicate outcomes. Existing provider, Zod, provenance, Grounding, and approval flow are retained.
- [x] UI shows recommendation, Japanese reasons, taxonomy/fallback/duplicate state, one-run override, generation, and explicit regeneration.
- [x] Owner-only RLS, cross-user route/object/RPC/Storage denial, content-free events, event isolation, Unit/Integration tests, and quality gates are recorded in [P6_P1_02_QUESTION_ROUTER_VERIFICATION.md](P6_P1_02_QUESTION_ROUTER_VERIFICATION.md).

### P6-P1-03 — Cause/Effect Learning Objects

- [x] `cause_effect` has a versioned Zod schema with direction, cause, effect, accepted answers, explanation, exact PDF document/chunk/page/excerpt provenance, and bounded generation provenance.
- [x] `question-router-v2` selects Cause/Effect only for appropriate confirmed/safe taxonomy plus one explicit causal relation; missing, ambiguous, association-only, and multiple evidence falls back to Atomic with typed reasons.
- [x] Provider output is structured and Zod-validated; deterministic quality rejects unsupported cause/effect, wrong direction/answer, unsupported variants, answer leak, and multiple claims.
- [x] Dedicated Grounding flags map to weak/ambiguous states; only owner `approved && grounded` objects enter Study, Prescription, and FSRS.
- [x] Knowledge UI supports recommendation, manual Atomic/Cloze/Cause-Effect, direction, reasons, duplicate protection, generation, and explicit regeneration. List/detail and answer reveal display direction, cause/effect, explanation, PDF/pages/excerpt.
- [x] Existing Feedback, four-rating FSRS, due scheduling, Prescription completion, Dashboard/type metrics, Sample Course, Generic, Atomic, and Cloze paths remain compatible; no new Product Event name is introduced.
- [x] Fresh Migration, both directions, 2-user RLS/RPC/Storage/source-mixing denial, event isolation, Unit/Integration tests, and quality gates are recorded in [P6_P1_03_CAUSE_EFFECT_VERIFICATION.md](P6_P1_03_CAUSE_EFFECT_VERIFICATION.md).

### P6-P1-04 — Compare/Contrast Learning Objects

- [x] `compare_contrast` has a versioned Zod/schema contract for three modes, two distinct subjects, two to four allowed shared axes, structured similarities/differences, accepted answers, explanation, PDF provenance, and bounded generation provenance.
- [x] Router v3 requires explicit paired source evidence and a supported difference; subject/axis/difference insufficiency and generic automatic routing fall back to Atomic with typed reasons. Manual mode selection uses the same evidence boundary.
- [x] Provider output, provenance, source support, axis coverage, distinguishing feature, scope, and answer leak are validated before an unapproved candidate is saved. Protected objects are not overwritten.
- [x] Dedicated Grounding and revision invalidation require `approved && grounded`; list/detail/edit, source/pages/excerpt, vertical mobile answer reveal, Feedback, Study, four-rating FSRS, Prescription, Dashboard, and type metrics are connected.
- [x] Fresh 16-Migration reset, all three modes, real two-user RLS/RPC/Storage, edit/revalidation, event isolation, Atomic/Cloze/Cause-Effect/Generic/Sample regressions, Unit/Integration tests, and quality gates are recorded in [P6_P1_04_COMPARE_CONTRAST_VERIFICATION.md](P6_P1_04_COMPARE_CONTRAST_VERIFICATION.md).
